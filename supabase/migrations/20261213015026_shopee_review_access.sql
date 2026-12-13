begin;

create table public.mv_shopee_review_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  source_connection_id uuid not null references public.mv_connections(id) on delete cascade,
  check (user_id = '428e481c-27a8-48d9-b680-758bd6eb7abf'::uuid)
);

create table public.mv_shopee_review_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  operation text not null,
  used integer not null check (used > 0),
  primary key (user_id, day, operation)
);

alter table public.mv_shopee_review_access enable row level security;
alter table public.mv_shopee_review_usage enable row level security;
revoke all on public.mv_shopee_review_access, public.mv_shopee_review_usage from public, anon, authenticated;
grant select, insert, delete on public.mv_shopee_review_access to service_role;

-- The review account persists its own offers and links. A disconnected row keeps it out of sync jobs.
create function public.mv_shopee_review_context(p_user_id uuid)
returns table (review_connection_id uuid, source_connection_id uuid, source_user_id uuid)
language sql stable security definer set search_path = '' as $$
  select review.id, source.id, source.user_id
  from public.mv_shopee_review_access access
  join public.mv_connections review on review.user_id = access.user_id
    and review.platform_id = 'shopee' and review.status = 'disconnected'
  join public.mv_connections source on source.id = access.source_connection_id
    and source.user_id <> access.user_id and source.platform_id = 'shopee' and source.status = 'connected'
  join public.mv_connection_secrets secret on secret.connection_id = source.id
  where access.user_id = p_user_id;
$$;

create function public.mv_shopee_review_consume(p_user_id uuid, p_operation text)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  maximum integer := case p_operation when 'browse' then 160 when 'offers' then 60 when 'link' then 10 end;
begin
  if maximum is null or not exists (select 1 from public.mv_shopee_review_context(p_user_id)) then
    return false;
  end if;

  insert into public.mv_shopee_review_usage as usage (user_id, day, operation, used)
  values (p_user_id, (statement_timestamp() at time zone 'America/Sao_Paulo')::date, p_operation, 1)
  on conflict (user_id, day, operation) do update set used = usage.used + 1 where usage.used < maximum;
  return found;
end;
$$;

-- Join only official feed metadata, against the reviewer's saved product identities.
create function public.mv_shopee_review_card_content(p_owner uuid, p_ids text[])
returns table (external_id text, images integer, additional boolean, description boolean, technical boolean, original_price numeric, promotional_price numeric)
language sql stable security definer set search_path = '' as $$
  select p.external_id,
    (count(distinct media.value->>'url') +
      case when p.image_url is not null and not coalesce(bool_or(media.value->>'url' = regexp_replace(split_part(p.image_url,'?',1),'_tn$','')),false) then 1 else 0 end)::integer,
    count(distinct media.value->>'url') filter (where media.value->>'url' is distinct from regexp_replace(split_part(p.image_url,'?',1),'_tn$','')) > 0,
    bool_or(f.content ? 'description'), bool_or(f.content ? 'attributes'),
    (array_agg((f.content->>'originalPrice')::numeric order by f.feed_day desc,f.updated_at desc,f.reference_id)
      filter (where f.content ? 'originalPrice' and f.content ? 'promotionalPrice'))[1],
    (array_agg((f.content->>'promotionalPrice')::numeric order by f.feed_day desc,f.updated_at desc,f.reference_id)
      filter (where f.content ? 'originalPrice' and f.content ? 'promotionalPrice'))[1]
  from public.mv_shopee_review_context(p_owner) access
  join public.mv_products p on p.connection_id = access.review_connection_id
    and p.user_id = p_owner and p.platform_id = 'shopee' and p.external_id = any(p_ids)
  join public.mv_shopee_feed_items f on f.connection_id = access.source_connection_id
    and f.shop_id = p.shop_id and f.item_id = p.item_id
  left join lateral jsonb_array_elements(coalesce(f.content->'photos','[]'::jsonb)) media on true
  group by p.external_id,p.image_url;
$$;

revoke all on function public.mv_shopee_review_context(uuid), public.mv_shopee_review_consume(uuid,text),
  public.mv_shopee_review_card_content(uuid,text[]) from public, anon, authenticated;
grant execute on function public.mv_shopee_review_context(uuid), public.mv_shopee_review_consume(uuid,text),
  public.mv_shopee_review_card_content(uuid,text[]) to service_role;

-- Older Automate endpoints still accept account sessions. Deny new pairing and queue rows
-- for this account at the database boundary, including service-role calls.
do $$
begin
  if to_regclass('public.mv_story_automate_devices') is not null then
    alter table public.mv_story_automate_devices add constraint mv_review_no_automate_pairing
      check (user_id <> '428e481c-27a8-48d9-b680-758bd6eb7abf'::uuid) not valid;
  end if;
  if to_regclass('public.mv_story_automate_jobs') is not null then
    alter table public.mv_story_automate_jobs add constraint mv_review_no_automate_queue
      check (user_id <> '428e481c-27a8-48d9-b680-758bd6eb7abf'::uuid) not valid;
  end if;
end;
$$;

commit;
