begin;

create index mv_shopee_feed_search_terms on public.mv_shopee_feed_items using gin (
  to_tsvector('portuguese'::regconfig, coalesce(content->>'title','') || ' ' || left(coalesce(content->>'description',''),800))
);

create function public.mv_shopee_discover(
  p_owner uuid, p_connection uuid, p_term text, p_photos boolean, p_description boolean,
  p_technical boolean, p_sort text, p_offset integer, p_limit integer
) returns table (shop_id text, item_id text)
language sql stable set search_path = '' as $$
  with authorized as (
    select id from public.mv_connections where id = p_connection and user_id = p_owner
      and platform_id = 'shopee' and status = 'connected'
  ), matching as (
    select i.shop_id, i.item_id from public.mv_shopee_feed_items i join authorized a on i.connection_id=a.id
    where p_term = '' or to_tsvector('portuguese'::regconfig, coalesce(i.content->>'title','') || ' ' ||
      left(coalesce(i.content->>'description',''),800)) @@ plainto_tsquery('portuguese'::regconfig, p_term)
    union
    select p.shop_id, p.item_id from public.mv_products p join authorized a on p.connection_id=a.id
    where p_term <> '' and p.user_id=p_owner and p.platform_id='shopee'
      and to_tsvector('portuguese'::regconfig,p.title) @@ plainto_tsquery('portuguese'::regconfig,p_term)
  ), grouped as (
    select i.shop_id, i.item_id, count(distinct media.value->>'url') as photos,
      bool_or(i.content ? 'description') as description, bool_or(i.content ? 'attributes') as technical,
      min((i.content->>'promotionalPrice')::numeric) as feed_price
    from matching m join public.mv_shopee_feed_items i
      on i.connection_id = p_connection and i.shop_id=m.shop_id and i.item_id=m.item_id
    left join lateral jsonb_array_elements(coalesce(i.content->'photos','[]'::jsonb)) media on true
    group by i.shop_id,i.item_id
  )
  select g.shop_id,g.item_id from grouped g
  where (not p_photos or g.photos >= 2) and (not p_description or g.description)
    and (not p_technical or g.technical)
  order by
    case when p_sort='price' then g.feed_price end asc nulls last,
    case when p_sort='content' then g.photos end desc nulls last,
    case when p_sort='content' then g.description::int+g.technical::int end desc nulls last,
    g.shop_id,g.item_id
  offset greatest(p_offset,0) limit least(greatest(p_limit,1),16);
$$;

create function public.mv_shopee_card_content(p_owner uuid, p_connection uuid, p_ids text[])
returns table (external_id text, images integer, additional boolean, description boolean, technical boolean, original_price numeric, promotional_price numeric)
language sql stable set search_path = '' as $$
  select p.external_id,
    (count(distinct media.value->>'url') +
      case when p.image_url is not null and not coalesce(bool_or(media.value->>'url' = regexp_replace(split_part(p.image_url,'?',1),'_tn$','')),false) then 1 else 0 end)::integer,
    count(distinct media.value->>'url') filter (where media.value->>'url' is distinct from regexp_replace(split_part(p.image_url,'?',1),'_tn$','')) > 0,
    bool_or(f.content ? 'description'), bool_or(f.content ? 'attributes'),
    (array_agg((f.content->>'originalPrice')::numeric order by f.feed_day desc,f.updated_at desc,f.reference_id)
      filter (where f.content ? 'originalPrice' and f.content ? 'promotionalPrice'))[1],
    (array_agg((f.content->>'promotionalPrice')::numeric order by f.feed_day desc,f.updated_at desc,f.reference_id)
      filter (where f.content ? 'originalPrice' and f.content ? 'promotionalPrice'))[1]
  from public.mv_products p
  join public.mv_connections c on c.id=p.connection_id and c.user_id=p_owner and c.status='connected'
  join public.mv_shopee_feed_items f on f.connection_id=p.connection_id and f.shop_id=p.shop_id and f.item_id=p.item_id
  left join lateral jsonb_array_elements(coalesce(f.content->'photos','[]'::jsonb)) media on true
  where p.user_id=p_owner and p.connection_id=p_connection and p.platform_id='shopee' and p.external_id=any(p_ids)
  group by p.external_id,p.image_url;
$$;

revoke all on function public.mv_shopee_discover(uuid,uuid,text,boolean,boolean,boolean,text,integer,integer),
  public.mv_shopee_card_content(uuid,uuid,text[]) from public, anon, authenticated;
grant execute on function public.mv_shopee_discover(uuid,uuid,text,boolean,boolean,boolean,text,integer,integer),
  public.mv_shopee_card_content(uuid,uuid,text[]) to service_role;

commit;
