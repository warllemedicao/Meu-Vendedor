-- Isolated Supabase handoff: story scenes to an authorized physical Android Automate.
create table if not exists public.mv_story_automate_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index if not exists mv_story_automate_devices_owner_idx on public.mv_story_automate_devices (user_id, created_at desc);
create table if not exists public.mv_story_automate_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.mv_story_automate_devices(id) on delete cascade,
  project_id uuid not null references public.mv_story_projects(id) on delete cascade,
  scene_number int not null check (scene_number between 1 and 12),
  prompt text not null check (char_length(prompt) between 1 and 900),
  image_paths jsonb not null check (jsonb_typeof(image_paths)='array' and jsonb_array_length(image_paths) between 1 and 3),
  status text not null default 'queued' check (status in ('queued','claimed','downloaded','failed','cancelled')),
  error_code text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists mv_story_automate_jobs_device_queue_idx on public.mv_story_automate_jobs (device_id,status,created_at);
create index if not exists mv_story_automate_jobs_owner_idx on public.mv_story_automate_jobs (user_id,created_at desc);
create unique index if not exists mv_story_automate_jobs_active_scene_once
on public.mv_story_automate_jobs (user_id,project_id,scene_number)
where status in ('queued','claimed');
alter table public.mv_story_automate_devices enable row level security;
alter table public.mv_story_automate_jobs enable row level security;
revoke all on public.mv_story_automate_devices from anon,authenticated;
revoke all on public.mv_story_automate_jobs from anon,authenticated;
comment on table public.mv_story_automate_devices is 'Only SHA-256 hashes of temporary standalone Automate device secrets are stored.';
comment on table public.mv_story_automate_jobs is 'Supabase handoff queue to physical Android; no Flow or video generation side effects.';