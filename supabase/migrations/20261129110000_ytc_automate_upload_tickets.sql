-- Android upload tickets: isolated from optional YouTube Create jobs schema during test bootstrap.
-- The Edge Function validates job ownership and existence before accepting an upload.
create table if not exists public.mv_ytc_upload_tickets (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null,
 user_id uuid not null references auth.users(id) on delete cascade,
 token_hash text not null unique,
 expires_at timestamptz not null,
 consumed_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists mv_ytc_upload_tickets_job_idx on public.mv_ytc_upload_tickets(job_id);
create index if not exists mv_ytc_upload_tickets_expiry_idx on public.mv_ytc_upload_tickets(expires_at);
alter table public.mv_ytc_upload_tickets enable row level security;
revoke all on public.mv_ytc_upload_tickets from anon, authenticated;
