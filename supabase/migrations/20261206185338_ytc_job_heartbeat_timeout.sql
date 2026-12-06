alter table public.mv_ytc_imports add column if not exists last_heartbeat_at timestamptz;
select cron.schedule('mv-ytc-expire-abandoned','* * * * *',$job$
update public.mv_ytc_imports j set status='failed'
where j.video_path is null and nullif(j.prompt,'') is not null
and not exists(select 1 from public.mv_ytc_upload_tickets t where t.job_id=j.id)
and ((j.status='awaiting_upload' and j.created_at < now()-interval '5 minutes')
or (j.status='processing' and ((j.last_heartbeat_at is not null and j.last_heartbeat_at < now()-interval '5 minutes') or (j.last_heartbeat_at is null and j.created_at < now()-interval '45 minutes'))))
$job$);
