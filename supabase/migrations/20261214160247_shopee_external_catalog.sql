begin;

-- Defense in depth for stale function bundles and any previously authorized callers.
-- The retired table and read APIs remain inspectable, but can never accept another feed row.
alter table public.mv_shopee_feed_items
  add constraint mv_shopee_complementary_catalog_is_external check (false) not valid;

revoke insert, update on public.mv_shopee_feed_items from service_role;
revoke execute on function public.mv_apply_shopee_feed_page(uuid, text, int, int, boolean, text, jsonb) from service_role;

create function public.mv_shopee_database_bytes() returns bigint
language sql stable security invoker set search_path = ''
as $$ select pg_catalog.pg_database_size(pg_catalog.current_database()); $$;
revoke all on function public.mv_shopee_database_bytes() from public, anon, authenticated;
grant execute on function public.mv_shopee_database_bytes() to service_role;

-- App cards still need persistent IDs for links and favorites. Remove only
-- expired, unselected offers in bounded batches and preserve all references.
create function public.mv_shopee_trim_offer_cache() returns integer
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  candidates uuid[];
  removed integer;
begin
  select array_agg(expired.id) into candidates from (
    select p.id
    from public.mv_products p
    where p.platform_id='shopee' and p.synced_at < now() - interval '7 days'
      and not exists (select 1 from public.mv_generated_links l where l.product_id=p.id)
      and not exists (select 1 from public.mv_shopee_favorites f where f.product_id=p.id)
      and not exists (select 1 from public.mv_video_projects v where v.source_product_id=p.id)
    order by p.synced_at, p.id
    limit 500 for update of p skip locked
  ) expired;
  if candidates is null then return 0; end if;

  -- Recheck after locking with a fresh snapshot in case a reference committed
  -- between the initial read and the row lock.
  delete from public.mv_products p
    where p.id=any(candidates)
      and not exists (select 1 from public.mv_generated_links l where l.product_id=p.id)
      and not exists (select 1 from public.mv_shopee_favorites f where f.product_id=p.id)
      and not exists (select 1 from public.mv_video_projects v where v.source_product_id=p.id);
  get diagnostics removed=row_count;
  return removed;
end;
$$;
revoke all on function public.mv_shopee_trim_offer_cache() from public, anon, authenticated;
grant execute on function public.mv_shopee_trim_offer_cache() to service_role;

-- Old cursor metadata stays available for recovery. The new worker always reads Turso cursors;
-- a connection without external state starts from the latest official FULL.
commit;
