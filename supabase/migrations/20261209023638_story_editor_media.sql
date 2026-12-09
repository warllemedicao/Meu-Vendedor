create table public.mv_story_editor_media (
  id uuid primary key,
  project_id uuid not null references public.mv_story_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null check (source in ('manual', 'scene', 'render')),
  source_path text,
  name text not null check (char_length(name) between 1 and 180),
  mime text not null,
  bytes bigint not null check (bytes between 1 and 1000000000),
  drive_id text not null,
  upload_cipher text,
  created_at timestamptz not null default now(),
  ready_at timestamptz
);
create index mv_story_editor_media_project_idx on public.mv_story_editor_media(user_id, project_id, created_at);
create unique index mv_story_editor_media_scene_idx on public.mv_story_editor_media(user_id, project_id, source_path)
  where source = 'scene';
alter table public.mv_story_editor_media enable row level security;
revoke all on public.mv_story_editor_media from public, anon, authenticated;
grant select, insert, update, delete on public.mv_story_editor_media to service_role;

create table public.mv_story_editor_jobs (
  id uuid primary key,
  project_id uuid not null references public.mv_story_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null,
  media_ids uuid[] not null,
  status text not null check (status in ('queued','rendering','uploading','done','failed')),
  progress real not null default 0 check (progress between 0 and 1),
  drive_id text,
  created_at timestamptz not null default now()
);
create index mv_story_editor_jobs_project_idx on public.mv_story_editor_jobs(user_id, project_id, created_at desc);
create unique index mv_story_editor_jobs_active_idx on public.mv_story_editor_jobs(user_id, project_id)
  where status in ('queued','rendering','uploading');
alter table public.mv_story_editor_jobs enable row level security;
revoke all on public.mv_story_editor_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.mv_story_editor_jobs to service_role;
