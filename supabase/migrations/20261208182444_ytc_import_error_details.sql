alter table public.mv_ytc_imports
  add column if not exists error_code text,
  add column if not exists error_message text;
