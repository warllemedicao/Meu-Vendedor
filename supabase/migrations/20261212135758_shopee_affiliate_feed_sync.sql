begin;

create extension if not exists pg_net;

create table public.mv_shopee_feed_sync (
  connection_id uuid primary key references public.mv_connections(id) on delete cascade,
  next_probe timestamptz not null default '-infinity',
  next_run timestamptz not null default '-infinity',
  last_run timestamptz not null default '-infinity',
  lease uuid unique,
  lease_until timestamptz,
  started_at timestamptz,
  failures int not null default 0,
  last_error text
);

create table public.mv_shopee_feed_cursors (
  connection_id uuid not null references public.mv_shopee_feed_sync(connection_id) on delete cascade,
  datafeed_id text not null,
  reference_id text not null,
  mode text not null check (mode in ('FULL','DELTA')),
  feed_day date not null,
  next_offset integer not null default 0 check (next_offset >= 0),
  last_page_hash text,
  page_hashes text[] not null default array[]::text[],
  completed_at timestamptz,
  primary key (connection_id, datafeed_id)
);

create index mv_shopee_feed_pending on public.mv_shopee_feed_cursors
  (connection_id, reference_id, feed_day, mode) where completed_at is null;

create table public.mv_shopee_feed_items (
  connection_id uuid not null,
  reference_id text not null,
  shop_id text not null check (shop_id ~ '^[0-9]{1,20}$'),
  item_id text not null check (item_id ~ '^[0-9]{1,20}$'),
  datafeed_id text not null,
  feed_day date not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (connection_id, shop_id, item_id, reference_id),
  foreign key (connection_id, datafeed_id)
    references public.mv_shopee_feed_cursors(connection_id, datafeed_id) on delete cascade
);

create index mv_shopee_feed_membership on public.mv_shopee_feed_items (connection_id, reference_id, feed_day);
create index mv_shopee_feed_provenance on public.mv_shopee_feed_items (connection_id, datafeed_id);

alter table public.mv_shopee_feed_sync enable row level security;
alter table public.mv_shopee_feed_cursors enable row level security;
alter table public.mv_shopee_feed_items enable row level security;
revoke all on public.mv_shopee_feed_sync, public.mv_shopee_feed_cursors, public.mv_shopee_feed_items from public, anon, authenticated;
grant select, insert, update, delete on public.mv_shopee_feed_sync, public.mv_shopee_feed_cursors, public.mv_shopee_feed_items to service_role;

create function public.mv_dispatch_shopee_feed_sync(p_endpoint text)
returns boolean language plpgsql set search_path = '' as $fn$
declare
  dispatch_token uuid := gen_random_uuid();
  queued uuid;
begin
  if not pg_try_advisory_xact_lock(984624427) then return false; end if;
  if exists (select 1 from public.mv_shopee_feed_sync where lease_until > now()) then return false; end if;

  insert into public.mv_shopee_feed_sync (connection_id)
  select c.id from public.mv_connections c join public.mv_connection_secrets s on s.connection_id = c.id
  where c.platform_id = 'shopee' and c.status = 'connected'
  on conflict do nothing;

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

create function public.mv_apply_shopee_feed_page(
  p_lease uuid, p_id text, p_offset int, p_next int, p_done boolean, p_hash text, p_rows jsonb
) returns boolean language plpgsql set search_path = '' as $fn$
declare
  feed public.mv_shopee_feed_cursors%rowtype;
  owner_connection uuid;
  entry record;
begin
  select connection_id into owner_connection from public.mv_shopee_feed_sync
  where lease = p_lease and started_at is not null and lease_until > now() for update;
  if owner_connection is null or p_next <= p_offset or jsonb_array_length(p_rows) > 500 then return false; end if;
  select * into feed from public.mv_shopee_feed_cursors
    where connection_id = owner_connection and datafeed_id = p_id for update;
  if not found or feed.completed_at is not null or feed.next_offset <> p_offset
    or p_hash = any(feed.page_hashes) then return false; end if;

  for entry in select * from jsonb_to_recordset(p_rows) as r(shop_id text, item_id text, operation text, content jsonb) loop
    if entry.operation = 'DELETE' then
      delete from public.mv_shopee_feed_items
        where connection_id = owner_connection and reference_id = feed.reference_id
        and shop_id = entry.shop_id and item_id = entry.item_id and feed_day <= feed.feed_day;
    else
      insert into public.mv_shopee_feed_items as i
        (connection_id, reference_id, shop_id, item_id, datafeed_id, feed_day, content)
      values (owner_connection, feed.reference_id, entry.shop_id, entry.item_id, p_id, feed.feed_day, entry.content)
      on conflict (connection_id, shop_id, item_id, reference_id) do update set
        datafeed_id = excluded.datafeed_id, feed_day = excluded.feed_day, updated_at = now(),
        content = case when entry.operation = 'UPDATE' then i.content || excluded.content else excluded.content end
      where i.feed_day <= excluded.feed_day;
    end if;
  end loop;
  if p_done and feed.mode = 'FULL' then
    delete from public.mv_shopee_feed_items where connection_id = owner_connection
      and reference_id = feed.reference_id and feed_day < feed.feed_day;
  end if;
  update public.mv_shopee_feed_cursors
    set next_offset = p_next, completed_at = case when p_done then now() end, last_page_hash = p_hash, page_hashes = array_append(page_hashes, p_hash)
  where connection_id = owner_connection and datafeed_id = p_id;
  return true;
end
$fn$;

revoke all on function public.mv_dispatch_shopee_feed_sync(text),
  public.mv_apply_shopee_feed_page(uuid, text, int, int, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.mv_apply_shopee_feed_page(uuid, text, int, int, boolean, text, jsonb) to service_role;

create function public.mv_reset_shopee_feed_sync() returns trigger
language plpgsql set search_path = '' as $fn$
begin
  if exists (select 1 from public.mv_connections where id = old.connection_id and platform_id = 'shopee') then
    delete from public.mv_shopee_feed_sync where connection_id = old.connection_id;
  end if;
  return null;
end
$fn$;

revoke all on function public.mv_reset_shopee_feed_sync() from public, anon, authenticated;
create trigger mv_reset_shopee_feed_after_secret_change
after update of encrypted_value on public.mv_connection_secrets
for each row when (old.encrypted_value is distinct from new.encrypted_value)
execute function public.mv_reset_shopee_feed_sync();
create trigger mv_reset_shopee_feed_after_secret_delete
after delete on public.mv_connection_secrets for each row execute function public.mv_reset_shopee_feed_sync();

select cron.schedule('mv-shopee-affiliate-feed', '* * * * *',
  $$select public.mv_dispatch_shopee_feed_sync('https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/product-gallery')$$);

commit;
