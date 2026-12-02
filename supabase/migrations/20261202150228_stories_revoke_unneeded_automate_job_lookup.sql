-- Restore least privilege after the earlier optional lookup is no longer needed.
DO $revoke_lookup$
BEGIN
  IF to_regclass('public.mv_story_automate_jobs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Story Automate jobs owner lookup" ON public.mv_story_automate_jobs;
    REVOKE SELECT (user_id, project_id) ON TABLE public.mv_story_automate_jobs FROM authenticated;
  END IF;
END
$revoke_lookup$;
