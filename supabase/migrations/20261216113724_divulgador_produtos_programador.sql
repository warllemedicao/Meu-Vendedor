-- Programador semanal do divulgador. Apenas o worker/autenticação servidor
-- pode ler e escrever; cada data local origina no máximo um lote.
create table public.mv_auto_product_schedules (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  rules jsonb not null default '[]'::jsonb check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 7),
  updated_at timestamptz not null default now()
);
create table public.mv_auto_product_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  scheduled_at timestamptz not null,
  target smallint not null check (target between 1 and 20),
  status text not null default 'active' check (status in ('active','completed','failed','cancelled')),
  created_at timestamptz not null default now(),
  unique(user_id, local_date)
);
alter table public.mv_auto_product_jobs
  add column schedule_batch_id uuid references public.mv_auto_product_batches(id) on delete set null,
  add column schedule_sequence smallint check(schedule_sequence between 1 and 20);
create unique index mv_auto_product_job_batch_sequence
  on public.mv_auto_product_jobs(schedule_batch_id,schedule_sequence) where schedule_batch_id is not null;
create index mv_auto_product_batches_active on public.mv_auto_product_batches(user_id,local_date) where status='active';

alter table public.mv_auto_product_schedules enable row level security;
alter table public.mv_auto_product_batches enable row level security;
revoke all on public.mv_auto_product_schedules, public.mv_auto_product_batches from public, anon, authenticated;
grant select, insert, update on public.mv_auto_product_schedules, public.mv_auto_product_batches to service_role;

create function public.mv_auto_product_schedule_save(p_user_id uuid, p_enabled boolean, p_rules jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare rule jsonb; seen integer[] := '{}'; d integer; n integer;
begin
  if p_user_id is null or p_enabled is null or p_rules is null or jsonb_typeof(p_rules) <> 'array'
     or jsonb_array_length(p_rules)>7 or (p_enabled and jsonb_array_length(p_rules)=0) then
    raise exception 'invalid_schedule';
  end if;
  for rule in select value from jsonb_array_elements(p_rules) loop
    if jsonb_typeof(rule) <> 'object' or jsonb_typeof(rule->'day') is distinct from 'number'
       or jsonb_typeof(rule->'count') is distinct from 'number' or jsonb_typeof(rule->'time') is distinct from 'string'
       or coalesce(rule->>'day','') !~ '^[0-6]$'
       or coalesce(rule->>'count','') !~ '^([1-9]|1[0-9]|20)$'
       or coalesce(rule->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'invalid_schedule';
    end if;
    d := (rule->>'day')::int; n := (rule->>'count')::int;
    if d = any(seen) or n not between 1 and 20 then raise exception 'invalid_schedule'; end if;
    seen := array_append(seen,d);
  end loop;
  insert into public.mv_auto_product_schedules(user_id,enabled,rules,updated_at)
    values(p_user_id,p_enabled,p_rules,now())
    on conflict(user_id) do update set enabled=excluded.enabled, rules=excluded.rules, updated_at=excluded.updated_at;
  if not p_enabled then
    update public.mv_auto_product_batches set status='cancelled' where user_id=p_user_id and status='active';
  end if;
end;
$$;
revoke execute on function public.mv_auto_product_schedule_save(uuid,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.mv_auto_product_schedule_save(uuid,boolean,jsonb) to service_role;

create function public.mv_auto_product_schedule_tick(p_user_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  cfg public.mv_auto_product_schedules%rowtype;
  batch public.mv_auto_product_batches%rowtype;
  local_now timestamp := now() at time zone 'America/Sao_Paulo';
  planned timestamptz;
  rule jsonb;
  done_count integer;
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
    if exists(select 1 from public.mv_auto_product_jobs where schedule_batch_id=batch.id and phase='failed') then
      update public.mv_auto_product_batches set status='failed' where id=batch.id;
      -- Don't silently start another batch on the same tick after a failure.
      return null;
    end if;
    select count(*) into done_count from public.mv_auto_product_jobs
      where schedule_batch_id=batch.id and phase='completed';
    if done_count >= batch.target then
      update public.mv_auto_product_batches set status='completed' where id=batch.id;
      continue;
    end if;
    -- The existing unique active-owner index also protects against manual enqueue races.
    -- needs_review is intentionally not terminal here: review must be resolved first.
    if exists(select 1 from public.mv_auto_product_jobs where user_id=p_user_id and phase not in ('completed','failed')) then
      return null;
    end if;
    insert into public.mv_auto_product_jobs(user_id,request_id,schedule_batch_id,schedule_sequence)
      values(p_user_id,gen_random_uuid(),batch.id,done_count+1)
      on conflict do nothing returning id into next_job;
    return next_job;
  end loop;
  return null;
end;
$$;
revoke execute on function public.mv_auto_product_schedule_tick(uuid) from public,anon,authenticated;
grant execute on function public.mv_auto_product_schedule_tick(uuid) to service_role;
