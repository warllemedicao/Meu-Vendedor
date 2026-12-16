create table public.mv_auto_product_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  unique(user_id,request_id),
  platform text not null default 'shopee' check (platform = 'shopee'),
  external_id text check (external_id is null or external_id ~ '^[0-9]{1,20}:[0-9]{1,20}$'),
  phase text not null default 'selecting' check (phase in (
    'selecting','linking','analyzing','starting','ready_to_send','sending','monitoring',
    'downloading','finalizing','completed','failed','needs_review')),
  version bigint not null default 0 check (version >= 0),
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object'),
  next_run_at timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((lease_id is null) = (lease_until is null))
);
-- One job per user: a needs_review job blocks a new generation until reconciled.
create unique index mv_auto_product_jobs_active_owner
  on public.mv_auto_product_jobs(user_id)
  where phase not in ('completed','failed');
-- Identity is stable across catalog pages/feed memberships and product UUID changes.
create unique index mv_auto_product_jobs_no_repeat
  on public.mv_auto_product_jobs(user_id,platform,external_id)
  where external_id is not null;
create index mv_auto_product_jobs_due
  on public.mv_auto_product_jobs(next_run_at,created_at)
  where phase not in ('completed','failed','needs_review');

alter table public.mv_auto_product_jobs enable row level security;
revoke all on public.mv_auto_product_jobs from public, anon, authenticated;
-- Status/MP4 are served by the authenticated Edge Function, not direct REST.
-- Only the server needs full row state; keep reference paths/prompts private.
grant select, insert, update, delete on public.mv_auto_product_jobs to service_role;
create policy mv_auto_products_read_own on public.mv_auto_product_jobs
  for select to authenticated using ((select auth.uid()) = user_id);

-- Single atomic claim. The worker must use the returned lease + version in all writes.
-- A lease expiring is not authorization to repeat a previously requested generation.
create function public.mv_auto_product_claim(p_lease_id uuid)
returns setof public.mv_auto_product_jobs
language sql security invoker set search_path = ''
as $$
  update public.mv_auto_product_jobs j
  set lease_id = p_lease_id, lease_until = now() + interval '240 seconds',
      updated_at = now(), version = j.version + 1
  where j.id = (
    select due.id from public.mv_auto_product_jobs due
    where due.phase not in ('completed','failed','needs_review')
      and due.next_run_at <= now()
      and (due.lease_until is null or due.lease_until < now())
    order by due.next_run_at, due.created_at
    for update skip locked limit 1
  ) and p_lease_id is not null
  returning j.*;
$$;
revoke execute on function public.mv_auto_product_claim(uuid) from public, anon, authenticated;
grant execute on function public.mv_auto_product_claim(uuid) to service_role;

-- Reliable history for new manual Flow results; older local-only drafts cannot
-- be reconstructed as proof of completed video.
create table public.mv_auto_product_manual_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'shopee' check (platform = 'shopee'),
  external_id text not null check (external_id ~ '^[0-9]{1,20}:[0-9]{1,20}$'),
  completed_at timestamptz not null default now(),
  primary key(user_id,platform,external_id)
);
alter table public.mv_auto_product_manual_history enable row level security;
revoke all on public.mv_auto_product_manual_history from public, anon, authenticated;
grant select, insert, update on public.mv_auto_product_manual_history to service_role;
