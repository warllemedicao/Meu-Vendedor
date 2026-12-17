-- Only YouTube Create may store clips beyond scene 12.
set local lock_timeout = '3s';
create function public.mv_guard_youtube_extended_scene() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.scene_number > 12 and not exists (
    select 1 from public.mv_story_projects p
    where p.id=new.project_id and p.user_id=new.user_id
      and p.narrative_plan->>'productionPlatform'='youtube-create'
      and jsonb_typeof(p.scenes)='array'
      and jsonb_array_length(p.scenes)>=new.scene_number
  ) then
    raise exception 'Extended clips require an existing YouTube Create scene' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.mv_guard_youtube_extended_scene() from public, anon, authenticated;
create trigger mv_story_clips_guard_extended_scene
before insert or update of scene_number, project_id, user_id on public.mv_story_clips
for each row execute function public.mv_guard_youtube_extended_scene();
alter table public.mv_story_clips
  drop constraint mv_story_clips_scene_number_check,
  add constraint mv_story_clips_scene_number_check check (scene_number between 1 and 60);
