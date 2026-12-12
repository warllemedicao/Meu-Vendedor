begin;

create or replace function public.mv_apply_shopee_feed_page(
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

  -- Distinct identities are independent. Duplicate keys retain provider order below.
  if (select count(distinct (r.shop_id,r.item_id)) from
    jsonb_to_recordset(p_rows) as r(shop_id text,item_id text)) = jsonb_array_length(p_rows) then
    delete from public.mv_shopee_feed_items i
    using jsonb_to_recordset(p_rows) as r(shop_id text,item_id text,operation text)
    where r.operation = 'DELETE' and i.connection_id = owner_connection
      and i.reference_id = feed.reference_id and i.shop_id = r.shop_id and i.item_id = r.item_id
      and i.feed_day <= feed.feed_day;

    insert into public.mv_shopee_feed_items as i
      (connection_id,reference_id,shop_id,item_id,datafeed_id,feed_day,content)
    select owner_connection,feed.reference_id,r.shop_id,r.item_id,p_id,feed.feed_day,
      case when r.operation = 'UPDATE' and previous.feed_day <= feed.feed_day
        then previous.content || r.content else r.content end
    from jsonb_to_recordset(p_rows) as r(shop_id text,item_id text,operation text,content jsonb)
    left join public.mv_shopee_feed_items previous
      on r.operation = 'UPDATE' and previous.connection_id = owner_connection
      and previous.reference_id = feed.reference_id and previous.shop_id = r.shop_id and previous.item_id = r.item_id
    where r.operation is distinct from 'DELETE'
    on conflict (connection_id,shop_id,item_id,reference_id) do update set
      datafeed_id=excluded.datafeed_id,feed_day=excluded.feed_day,updated_at=now(),content=excluded.content
    where i.feed_day <= excluded.feed_day;
  else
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
  end if;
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
