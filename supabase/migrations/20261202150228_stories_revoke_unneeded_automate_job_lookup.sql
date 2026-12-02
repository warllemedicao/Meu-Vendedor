-- The script library no longer probes Automate jobs before owner-confirmed deletion.
-- Revoke the temporary lookup privilege introduced for that obsolete guard.
drop policy if exists "Story Automate jobs owner lookup"
  on public.mv_story_automate_jobs;
revoke select (user_id, project_id)
  on table public.mv_story_automate_jobs from authenticated;
