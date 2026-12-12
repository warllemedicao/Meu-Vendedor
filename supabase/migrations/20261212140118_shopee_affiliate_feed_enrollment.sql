begin;

-- Remove somente o cache derivado do disparo inicial. O catálogo do usuário permanece.
delete from public.mv_shopee_feed_sync;

create or replace function public.mv_dispatch_shopee_feed_sync(p_endpoint text)
returns boolean language plpgsql set search_path = '' as $fn$
declare
  dispatch_token uuid := gen_random_uuid();
  queued uuid;
begin
  if not pg_try_advisory_xact_lock(984624427) then return false; end if;
  if exists (select 1 from public.mv_shopee_feed_sync where lease_until > now()) then return false; end if;

  update public.mv_shopee_feed_sync set lease = dispatch_token, lease_until = now() + interval '2 minutes',
    last_run = now(), started_at = null
  where connection_id = (
    select f.connection_id from public.mv_shopee_feed_sync f join public.mv_connections c on c.id = f.connection_id
    join public.mv_connection_secrets s on s.connection_id = c.id
    where c.platform_id = 'shopee' and c.status = 'connected'
      and f.next_run <= now()
    order by f.last_run, f.connection_id limit 1
  ) returning connection_id into queued;
  if queued is null then return false; end if;

  perform net.http_post(url := p_endpoint, body := jsonb_build_object('feedSyncLease', dispatch_token),
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 55000);
  return true;
end
$fn$;

select cron.alter_job(jobid, active := true)
from cron.job where jobname = 'mv-shopee-affiliate-feed';

commit;
