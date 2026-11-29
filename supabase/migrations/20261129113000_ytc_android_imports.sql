create table if not exists public.mv_ytc_imports (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'awaiting_upload' check (status in ('awaiting_upload','completed','failed')),
 prompt text,
 images jsonb not null default '[]'::jsonb check (jsonb_typeof(images)='array' and jsonb_array_length(images)<=3),
 video_path text,
 video_size bigint,
 created_at timestamptz not null default now(),
 completed_at timestamptz
);
create index if not exists mv_ytc_imports_user_created on public.mv_ytc_imports(user_id,created_at desc);
alter table public.mv_ytc_imports enable row level security;
create policy "ytc_imports_read_own" on public.mv_ytc_imports for select to authenticated using (user_id=(select auth.uid()));
grant select on public.mv_ytc_imports to authenticated;
grant all on public.mv_ytc_imports to service_role;