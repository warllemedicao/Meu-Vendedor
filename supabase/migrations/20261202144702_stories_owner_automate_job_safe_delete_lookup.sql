-- Historic temporary lookup privilege, safe to replay on minimal local schemas.
-- In production the table exists; local PGlite tests may omit this optional module.
DO $safe_lookup$
BEGIN
  IF to_regclass('public.mv_story_automate_jobs') IS NOT NULL THEN
    GRANT SELECT (user_id, project_id) ON TABLE public.mv_story_automate_jobs TO authenticated;
    CREATE POLICY "Story Automate jobs owner lookup"
      ON public.mv_story_automate_jobs
      FOR SELECT TO authenticated
      USING (user_id = (select auth.uid()));
  END IF;
END
$safe_lookup$;
