begin;

create table public.mv_shopee_catalog_progress (
  connection_id uuid primary key references public.mv_connections(id) on delete cascade,
  next_page integer not null check (next_page > 1),
  page_size integer not null check (page_size between 1 and 50),
  page_signature text not null check (page_signature ~ '^[0-9a-f]{64}$')
);
alter table public.mv_shopee_catalog_progress enable row level security;
alter table public.mv_shopee_catalog_progress force row level security;
revoke all on public.mv_shopee_catalog_progress from public, anon, authenticated;
grant select, insert, update, delete on public.mv_shopee_catalog_progress to service_role;

create function public.mv_save_shopee_catalog_batch(
  p_user_id uuid, p_lock_id uuid, p_products jsonb, p_credentials text,
  p_next_page integer, p_page_size integer, p_page_signature text, p_started_at timestamptz
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  cid uuid;
begin
  perform 1 from public.mv_connector_locks
    where user_id = p_user_id and lock_id = p_lock_id and locked_until > now()
    for update;
  if not found then raise exception 'connector_lock_expired'; end if;
  if jsonb_typeof(p_products) is distinct from 'array' or jsonb_array_length(p_products) > 250 then
    raise exception 'invalid_products';
  end if;

  if p_credentials is not null then
    insert into public.mv_connections(user_id, platform_id, status, sync_scope)
    values (p_user_id, 'shopee', 'connected', 'Catálogo de afiliados atualizado em lotes')
    on conflict (user_id, platform_id) do update set status = 'connected'
    returning id into cid;
    insert into public.mv_connection_secrets(connection_id, encrypted_value)
    values (cid, p_credentials)
    on conflict (connection_id) do update set encrypted_value = excluded.encrypted_value;
  else
    select id into strict cid from public.mv_connections where user_id = p_user_id and platform_id = 'shopee';
  end if;

  insert into public.mv_products(
    connection_id, user_id, platform_id, external_id, shop_id, item_id, title, shop_name, image_url, product_url,
    price_min, price_max, commission_rate, commission_estimate, sales, rating, discount_percent, offer_ends_at
  )
  select cid, p_user_id, 'shopee', p.external_id, p.shop_id, p.item_id, p.title, p.shop_name, p.image_url, p.product_url,
    p.price_min, p.price_max, p.commission_rate, p.commission_estimate, p.sales, p.rating, p.discount_percent, p.offer_ends_at
  from jsonb_to_recordset(p_products) as p(
    external_id text, shop_id text, item_id text, title text, shop_name text, image_url text, product_url text,
    price_min numeric, price_max numeric, commission_rate numeric, commission_estimate numeric,
    sales bigint, rating numeric, discount_percent integer, offer_ends_at timestamptz
  )
  on conflict (connection_id, external_id) do update set
    title = excluded.title, shop_name = excluded.shop_name, image_url = excluded.image_url, product_url = excluded.product_url,
    price_min = excluded.price_min, price_max = excluded.price_max, commission_rate = excluded.commission_rate,
    commission_estimate = excluded.commission_estimate, sales = excluded.sales, rating = excluded.rating,
    discount_percent = excluded.discount_percent, offer_ends_at = excluded.offer_ends_at, synced_at = now(), in_latest_sync = true;

  if p_next_page is null then
    delete from public.mv_shopee_catalog_progress where connection_id = cid;
  else
    insert into public.mv_shopee_catalog_progress(connection_id, next_page, page_size, page_signature)
    values (cid, p_next_page, p_page_size, p_page_signature)
    on conflict (connection_id) do update set next_page = excluded.next_page, page_size = excluded.page_size,
      page_signature = excluded.page_signature;
  end if;
  update public.mv_connections set status = 'connected', last_sync_at = now(), last_error_code = null,
    sync_scope = 'Catálogo de afiliados atualizado em lotes'
    where id = cid and user_id = p_user_id;
  insert into public.mv_sync_runs(connection_id, user_id, status, products_count, started_at)
  values (cid, p_user_id, 'success', jsonb_array_length(p_products), p_started_at);
  return cid;
end;
$$;

revoke all on function public.mv_save_shopee_catalog_batch(uuid, uuid, jsonb, text, integer, integer, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.mv_save_shopee_catalog_batch(uuid, uuid, jsonb, text, integer, integer, text, timestamptz)
  to service_role;
commit;
