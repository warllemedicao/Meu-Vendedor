create table public.mv_editor_drive_oauth (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes',
  browser_hash text
);
create index mv_editor_drive_oauth_user_idx on public.mv_editor_drive_oauth(user_id, expires_at);

create table public.mv_editor_drive_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  encrypted_tokens text not null
);

alter table public.mv_editor_drive_oauth enable row level security;
alter table public.mv_editor_drive_connections enable row level security;
revoke all on public.mv_editor_drive_oauth, public.mv_editor_drive_connections from public, anon, authenticated;
grant select, insert, update, delete on public.mv_editor_drive_oauth, public.mv_editor_drive_connections to service_role;
