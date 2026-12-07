-- Only YouTube Create prompts may exceed the legacy 12-scene boundary.
-- Video/robot tables remain unchanged: production executors will be upgraded separately.
alter table public.mv_story_prompts drop constraint mv_story_prompts_scene_number_check;
alter table public.mv_story_prompts add constraint mv_story_prompts_scene_number_check
check (scene_number between 1 and 12 or (platform='youtube-create' and scene_number between 13 and 60));
