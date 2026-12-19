-- Products Flow only: bounded recovery with unique sequential attempts.
create or replace function public.mv_auto_product_schedule_tick(p_user_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  cfg public.mv_auto_product_schedules%rowtype;
  batch public.mv_auto_product_batches%rowtype;
  local_now timestamp := now() at time zone 'America/Sao_Paulo';
  planned timestamptz;
  rule jsonb;
  done_count integer;
  attempt_count integer;
  last_attempt integer;
  last_success integer;
  latest_failure text;
  next_job uuid;
begin
  -- Serializes cron overlap, enabling/pausing and the daily snapshot.
  select * into cfg from public.mv_auto_product_schedules where user_id=p_user_id for update;
  if not found or not cfg.enabled then return null; end if;
  select value into rule from jsonb_array_elements(cfg.rules)
    where (value->>'day')::integer=extract(dow from local_now)::integer;
  if found then
    planned := (local_now::date+(rule->>'time')::time) at time zone 'America/Sao_Paulo';
    -- No catch-up for dates before activation, and no previous-day backlog
    -- from an outage. An already created daily batch may finish after midnight.
    if planned <= now() and planned >= cfg.updated_at then
      insert into public.mv_auto_product_batches(user_id,local_date,scheduled_at,target)
       values(p_user_id,local_now::date,planned,(rule->>'count')::smallint)
       on conflict(user_id,local_date) do nothing;
    end if;
  end if;
  -- Finish or halt previous batches before opening another one.
  for batch in select * from public.mv_auto_product_batches
    where user_id=p_user_id and status='active' order by local_date for update loop
    select count(*) filter (where phase='completed'), count(*),
           coalesce(max(schedule_sequence), 0),
           coalesce(max(schedule_sequence) filter (where phase='completed'), 0)
      into done_count, attempt_count, last_attempt, last_success
      from public.mv_auto_product_jobs where schedule_batch_id=batch.id;
    if done_count >= batch.target then
      update public.mv_auto_product_batches set status='completed' where id=batch.id;
      continue;
    end if;
    -- The existing unique active-owner index also protects against manual enqueue races.
    -- needs_review is intentionally not terminal here: review must be resolved first.
    if exists(select 1 from public.mv_auto_product_jobs where user_id=p_user_id and phase not in ('completed','failed')) then
      return null;
    end if;
    -- Never generate the same job again. After the existing worker confirms
    -- recovery/release, allow a different product to replace a failed one.
    -- Limit cost: at most two additional attempts, never more than 20 total,
    -- and stop after two consecutive failures or confirmed global blockers.
    select state->>'failure' into latest_failure
      from public.mv_auto_product_jobs
      where schedule_batch_id=batch.id and schedule_sequence=last_attempt and phase='failed';
    if last_attempt >= least(20, batch.target + 2)
       or attempt_count >= least(20, batch.target + 2)
       or (last_attempt - last_success >= 2)
       or coalesce(latest_failure,'') in ('flow_login_required','flow_editor_not_ready',
          'flow_credits_exhausted','no_eligible_product','shopee_not_connected','owner_not_authorized') then
      update public.mv_auto_product_batches set status='failed' where id=batch.id;
      return null;
    end if;
    insert into public.mv_auto_product_jobs(user_id,request_id,schedule_batch_id,schedule_sequence)
      values(p_user_id,gen_random_uuid(),batch.id,last_attempt+1)
      on conflict do nothing returning id into next_job;
    return next_job;
  end loop;
  return null;
end;
$$;
revoke execute on function public.mv_auto_product_schedule_tick(uuid) from public,anon,authenticated;
grant execute on function public.mv_auto_product_schedule_tick(uuid) to service_role;

