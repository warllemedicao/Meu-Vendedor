-- Permit authenticated owners to check for their own Automate jobs before deleting a story.
-- Only the two ownership/link columns are readable; all operational fields remain private.
grant select (user_id, project_id) on table public.mv_story_automate_jobs to authenticated;

create policy "Story Automate jobs owner lookup"
  on public.mv_story_automate_jobs
  for select to authenticated
  using (user_id = (select auth.uid()));
