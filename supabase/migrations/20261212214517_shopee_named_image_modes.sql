begin;

create function public.mv_shopee_discover_named_images(
  p_owner uuid, p_connection uuid, p_term text, p_single boolean, p_description boolean,
  p_technical boolean, p_sort text, p_offset integer, p_limit integer
) returns table (shop_id text, item_id text)
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  if p_term='' or not exists (
    select 1 from public.mv_connections c where c.id=p_connection and c.user_id=p_owner
      and c.platform_id='shopee' and c.status='connected'
  ) then return; end if;

  return query
  with feed_matches as materialized (
    select i.connection_id,i.shop_id,i.item_id from public.mv_shopee_feed_items i
    where to_tsvector('portuguese'::regconfig,coalesce(i.content->>'title','') || ' ' ||
      left(coalesce(i.content->>'description',''),800)) @@ plainto_tsquery('portuguese'::regconfig,p_term)
  ), matching as materialized (
    select m.shop_id,m.item_id from feed_matches m where m.connection_id=p_connection
    union
    select p.shop_id,p.item_id from public.mv_products p
    where p.connection_id=p_connection and p.user_id=p_owner and p.platform_id='shopee'
      and to_tsvector('portuguese'::regconfig,p.title) @@ plainto_tsquery('portuguese'::regconfig,p_term)
  )
  select m.shop_id,m.item_id from matching m
  left join public.mv_products p on p.connection_id=p_connection and p.external_id=m.shop_id||':'||m.item_id
  cross join lateral (
    select count(distinct media.value->>'url') + case when p.image_url is not null and not coalesce(
      bool_or(media.value->>'url'=regexp_replace(split_part(p.image_url,'?',1),'_tn$','')),false) then 1 else 0 end as photos,
      coalesce(bool_or(i.content ? 'description'),false) as description,
      coalesce(bool_or(i.content ? 'attributes'),false) as technical,min((i.content->>'promotionalPrice')::numeric) as feed_price
    from public.mv_shopee_feed_items i
    left join lateral jsonb_array_elements(coalesce(i.content->'photos','[]'::jsonb)) media on true
    where i.connection_id=p_connection and i.shop_id=m.shop_id and i.item_id=m.item_id
  ) g
  where (case when p_single then g.photos=1 else g.photos>=2 end)
    and (not p_description or g.description) and (not p_technical or g.technical)
  order by case when p_sort='price' then g.feed_price end asc nulls last,
    case when p_sort='content' then g.photos end desc nulls last,
    case when p_sort='content' then g.description::int+g.technical::int end desc nulls last,
    m.shop_id,m.item_id
  offset greatest(p_offset,0) limit least(greatest(p_limit,1),16);
end
$$;

revoke all on function public.mv_shopee_discover_named_images(uuid,uuid,text,boolean,boolean,boolean,text,integer,integer) from public, anon, authenticated;
grant execute on function public.mv_shopee_discover_named_images(uuid,uuid,text,boolean,boolean,boolean,text,integer,integer) to service_role;

commit;
