-- Isolated server-owned job ledger for one Google Flow video at a time.
-- Only the authenticated owner may read its own progress. All mutations run
-- inside the JWT-validated hist-flow-browser Edge Function with service role.
create table if not exists public.mv_story_flow_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.mv_story_projects(id) on delete cascade,
  scene_number integer not null check (scene_number between 1 and 12),
  run_id text,
  status text not null default 'starting' check (status in
    ('starting','running','downloading','saving','closing_failed','completed','failed')),
  error_code text,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint mv_story_flow_jobs_run_id_format check
    (run_id is null or run_id ~ '^[0-9a-f]{32}$')
);
create unique index if not exists mv_story_flow_single_active_user
 on public.mv_story_flow_jobs(user_id)
 where status in ('starting','running','downloading','saving','closing_failed');
create index if not exists mv_story_flow_jobs_owner_updated
 on public.mv_story_flow_jobs(user_id,started_at desc);
alter table public.mv_story_flow_jobs enable row level security;
drop policy if exists "Flow jobs owner read" on public.mv_story_flow_jobs;
create policy "Flow jobs owner read" on public.mv_story_flow_jobs
 for select to authenticated
 using (user_id = (select auth.uid()));
revoke all on public.mv_story_flow_jobs from anon, authenticated;
grant select on public.mv_story_flow_jobs to authenticated;
comment on table public.mv_story_flow_jobs is 'Isolated Histórias Flow scene jobs; only authenticated Edge Function changes state.';
