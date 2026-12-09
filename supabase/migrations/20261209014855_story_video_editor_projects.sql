create table public.mv_story_video_edits (
  project_id uuid primary key references public.mv_story_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  edit jsonb not null check (jsonb_typeof(edit) = 'object' and octet_length(edit::text) <= 262144)
);

alter table public.mv_story_video_edits enable row level security;
revoke all on public.mv_story_video_edits from anon, authenticated;
grant select, insert, update on public.mv_story_video_edits to authenticated;

create policy "Owners manage their own story montage" on public.mv_story_video_edits
  for all to authenticated
  using (
    user_id = (select auth.uid()) and exists (
      select 1 from public.mv_story_projects project
      where project.id = mv_story_video_edits.project_id and project.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid()) and exists (
      select 1 from public.mv_story_projects project
      where project.id = mv_story_video_edits.project_id and project.user_id = (select auth.uid())
    )
  );
