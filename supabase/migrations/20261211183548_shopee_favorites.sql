create table public.mv_shopee_favorites (
user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
product_id uuid not null,
connection_id uuid not null,
created_at timestamptz not null default now(),
primary key(user_id,product_id),
foreign key(product_id,user_id,connection_id) references public.mv_products(id,user_id,connection_id) on delete cascade
);
alter table public.mv_shopee_favorites enable row level security;
alter table public.mv_shopee_favorites force row level security;
revoke all on public.mv_shopee_favorites from public,anon,authenticated;
grant select,insert,delete on public.mv_shopee_favorites to authenticated;
grant all on public.mv_shopee_favorites to service_role;
create policy shopee_favorites_read on public.mv_shopee_favorites for select to authenticated using ((select auth.uid())=user_id);
create policy shopee_favorites_insert on public.mv_shopee_favorites for insert to authenticated with check ((select auth.uid())=user_id and exists (select 1 from public.mv_products p where p.id=product_id and p.user_id=mv_shopee_favorites.user_id and p.connection_id=mv_shopee_favorites.connection_id and p.platform_id='shopee'));
create policy shopee_favorites_delete on public.mv_shopee_favorites for delete to authenticated using ((select auth.uid())=user_id);
