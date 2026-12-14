import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
export async function createVideoDatabase({ before } = {}){
 const db=new PGlite();
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon,service_role;grant execute on function auth.uid() to authenticated,anon,service_role;create table storage.buckets(id text primary key,name text not null,public boolean not null,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null,name text not null);alter table storage.objects enable row level security;create function storage.foldername(name text) returns text[] language sql immutable as $$select coalesce((string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1],array[]::text[])$$;grant usage on schema storage to authenticated,service_role;grant select,insert,update,delete on storage.objects to authenticated,service_role;`);
  await db.exec(`create schema cron;
      create table cron.job(jobid serial primary key, jobname text not null, schedule text not null, command text not null, active boolean not null default true);
      create function cron.alter_job(job_id bigint, active boolean) returns void language sql as
        $$update cron.job set active=$2 where jobid=$1$$;
      create function cron.unschedule(integer) returns boolean language plpgsql as
        $$begin delete from cron.job where jobid=$1; return found; end$$;
      create function cron.schedule(text,text,text) returns bigint language plpgsql as
        $$declare created bigint; begin insert into cron.job(jobname,schedule,command) values($1,$2,$3) returning jobid into created; return created; end$$;`);
  await db.exec(`create schema net;
    create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer)
    returns bigint language sql as $$select 1::bigint$$;`);
  const directory=new URL('../../supabase/migrations/',import.meta.url);
  // PGlite does not bundle pg_cron; its dedicated test stubs that extension.
  for(const file of (await readdir(directory)).filter(name=>name.endsWith('.sql')&&(!before || name<before)&&name!=='20261112180100_publication_scheduler_cron.sql').sort()) await db.exec((await readFile(new URL(file,directory),'utf8')).replace(/^create extension if not exists pg_net;$/m,''));
  return db;
 }catch(error){await db.close();throw error;}
}
