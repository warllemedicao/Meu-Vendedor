begin;

-- Read the saved feed in identity order using its existing primary key.
-- Category IDs can occur at any level in the feed's official category path.
create or replace function public.mv_shopee_discover_category(
  p_owner uuid, p_connection uuid, p_term text, p_category_ids text[],
  p_single boolean, p_description boolean, p_technical boolean,
  p_after_shop text, p_after_item text, p_offset integer, p_limit integer
) returns table (shop_id text, item_id text)
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  -- Match the existing photo-count index, including when exactly one photo is requested.
  -- Use ordered uniqueness so LIMIT can stop the scan after the first distinct matches.
  return query
  select distinct on (i.shop_id,i.item_id) i.shop_id,i.item_id
  from public.mv_shopee_feed_items i
  where i.connection_id=p_connection and exists (
    select 1 from public.mv_connections c
    where c.id=p_connection and c.user_id=p_owner and c.platform_id='shopee' and c.status='connected'
  )
    and (p_after_shop is null or (i.shop_id,i.item_id) > (p_after_shop,p_after_item))
    and (cardinality(p_category_ids)=0 or
      jsonb_path_query_array(i.content,'$.categories[*].id') ?| p_category_ids)
    and (p_term='' or to_tsvector('portuguese'::regconfig,coalesce(i.content->>'title','') || ' ' ||
      left(coalesce(i.content->>'description',''),800)) @@ plainto_tsquery('portuguese'::regconfig,p_term))
    and case when p_single then coalesce(jsonb_array_length(i.content->'photos'),0)=1
             else coalesce(jsonb_array_length(i.content->'photos'),0)>=2 end
    and (not p_description or i.content ? 'description')
    and (not p_technical or i.content ? 'attributes')
  order by i.shop_id,i.item_id
  offset greatest(p_offset,0) limit least(greatest(p_limit,1),13);
end;
$$;

commit;
