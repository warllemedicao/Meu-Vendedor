-- Add optional artistic/vocal profile; keep legacy voice, descriptions and private images.
alter table public.mv_story_characters add column if not exists profile jsonb not null default '{}'::jsonb;
alter table public.mv_story_characters add constraint mv_story_characters_profile_object_check check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 8192);
