begin;

create index mv_shopee_feed_discovery_order on public.mv_shopee_feed_items
  (connection_id, (coalesce(jsonb_array_length(content->'photos'),0)) desc, shop_id, item_id, reference_id);

create or replace function public.mv_shopee_discover(
  p_owner uuid, p_connection uuid, p_term text, p_photos boolean, p_description boolean,
  p_technical boolean, p_sort text, p_offset integer, p_limit integer
) returns table (shop_id text, item_id text)
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  if not exists (
    select 1 from public.mv_connections c where c.id=p_connection and c.user_id=p_owner
      and c.platform_id='shopee' and c.status='connected'
  ) then return; end if;

  if p_term='' then
    return query
    select i.shop_id,i.item_id
    from public.mv_shopee_feed_items i
    where i.connection_id=p_connection
      and (not p_photos or coalesce(jsonb_array_length(i.content->'photos'),0)>=2)
      and (not p_description or i.content ? 'description' or exists (
        select 1 from public.mv_shopee_feed_items d where d.connection_id=i.connection_id and d.shop_id=i.shop_id
          and d.item_id=i.item_id and d.content ? 'description'))
      and (not p_technical or i.content ? 'attributes' or exists (
        select 1 from public.mv_shopee_feed_items a where a.connection_id=i.connection_id and a.shop_id=i.shop_id
          and a.item_id=i.item_id and a.content ? 'attributes'))
      and not exists (
        select 1 from public.mv_shopee_feed_items prior where prior.connection_id=i.connection_id
          and prior.shop_id=i.shop_id and prior.item_id=i.item_id
          and (coalesce(jsonb_array_length(prior.content->'photos'),0)>coalesce(jsonb_array_length(i.content->'photos'),0)
            or (coalesce(jsonb_array_length(prior.content->'photos'),0)=coalesce(jsonb_array_length(i.content->'photos'),0)
              and prior.reference_id<i.reference_id))
      )
    order by coalesce(jsonb_array_length(i.content->'photos'),0) desc,i.shop_id,i.item_id,i.reference_id
    offset greatest(p_offset,0) limit least(greatest(p_limit,1),16);
    return;
  end if;

  return query
  with matching as materialized (
    select i.shop_id,i.item_id from public.mv_shopee_feed_items i
    where i.connection_id=p_connection and to_tsvector('portuguese'::regconfig,coalesce(i.content->>'title','') || ' ' ||
      left(coalesce(i.content->>'description',''),800)) @@ plainto_tsquery('portuguese'::regconfig,p_term)
    union
    select p.shop_id,p.item_id from public.mv_products p
    where p.connection_id=p_connection and p.user_id=p_owner and p.platform_id='shopee'
      and to_tsvector('portuguese'::regconfig,p.title) @@ plainto_tsquery('portuguese'::regconfig,p_term)
  )
  select m.shop_id,m.item_id from matching m
  cross join lateral (
    select count(distinct media.value->>'url') as photos, bool_or(i.content ? 'description') as description,
      bool_or(i.content ? 'attributes') as technical,min((i.content->>'promotionalPrice')::numeric) as feed_price
    from public.mv_shopee_feed_items i
    left join lateral jsonb_array_elements(coalesce(i.content->'photos','[]'::jsonb)) media on true
    where i.connection_id=p_connection and i.shop_id=m.shop_id and i.item_id=m.item_id
    having count(*)>0
  ) g
  where (not p_photos or g.photos>=2) and (not p_description or g.description)
    and (not p_technical or g.technical)
  order by case when p_sort='price' then g.feed_price end asc nulls last,
    case when p_sort='content' then g.photos end desc nulls last,
    case when p_sort='content' then g.description::int+g.technical::int end desc nulls last,
    m.shop_id,m.item_id
  offset greatest(p_offset,0) limit least(greatest(p_limit,1),16);
end
$$;

commit;
