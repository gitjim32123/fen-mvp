-- FEN Supabase deployment preflight.
-- READ ONLY: SELECT statements only. Save and review all output before apply.

select current_database() as database_name, current_user as database_role;

-- Required core columns and the new photo metadata contract. Any present=false
-- core row is a STOP condition. Missing job_photos rows are expected pre-migration.
with required(table_name, column_name) as (
  values
    ('profiles', 'id'),
    ('profiles', 'completed_jobs_count'),
    ('profiles', 'updated_at'),
    ('jobs', 'id'),
    ('jobs', 'poster_id'),
    ('jobs', 'status'),
    ('jobs', 'accepted_worker_id'),
    ('jobs', 'preferred_start_at'),
    ('jobs', 'agreed_start_at'),
    ('jobs', 'cancel_reason'),
    ('jobs', 'deleted_at'),
    ('jobs', 'commitment_window_starts_at'),
    ('jobs', 'commitment_travel_minutes_max'),
    ('jobs', 'commitment_worker_outcode'),
    ('jobs', 'commitment_job_outcode'),
    ('jobs', 'commitment_transport_mode'),
    ('jobs', 'commitment_calculated_at'),
    ('jobs', 'commitment_agreed_at'),
    ('jobs', 'commitment_estimate_version'),
    ('jobs', 'updated_at'),
    ('applications', 'job_id'),
    ('applications', 'worker_id'),
    ('applications', 'status'),
    ('job_photos', 'id'),
    ('job_photos', 'job_id'),
    ('job_photos', 'uploader_id'),
    ('job_photos', 'storage_path'),
    ('job_photos', 'display_order'),
    ('job_photos', 'content_type'),
    ('job_photos', 'created_at')
)
select
  r.table_name,
  r.column_name,
  c.column_name is not null as present,
  c.data_type,
  c.is_nullable,
  c.column_default
from required r
left join information_schema.columns c
  on c.table_schema = 'public'
 and c.table_name = r.table_name
 and c.column_name = r.column_name
order by r.table_name, r.column_name;

-- STOP if any active worker/job pair has more than one row.
select job_id, worker_id, count(*) as active_rows
from public.applications
where status in ('applied', 'selected')
group by job_id, worker_id
having count(*) > 1;

-- Review unexpected lifecycle values before adding or replacing helpers.
select status, count(*) from public.jobs group by status order by status;
select status, count(*) from public.applications group by status order by status;
select count(*) as soft_deleted_cancelled_jobs
from public.jobs
where status = 'cancelled' and deleted_at is not null;

-- Index/constraint inventory for active applications and job photos.
select schemaname, tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in ('applications', 'job_photos')
order by tablename, indexname;

select
  n.nspname as schema_name,
  c.relname as table_name,
  con.conname,
  con.contype,
  pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('applications', 'job_photos')
order by c.relname, con.conname;

-- Export every RPC the app relies on. Missing expected signatures, unexpected
-- return types, SECURITY DEFINER status, grants, and search_path are reviewed.
with expected(identity) as (
  values
    ('public.can_apply_to_job(uuid)'),
    ('public.apply_to_job(uuid,text)'),
    ('public.withdraw_worker_from_job(uuid)'),
    ('public.select_worker_for_job(uuid,uuid)'),
    ('public.confirm_job_start_time(uuid)'),
    ('public.confirm_job_start_time_with_commitment(uuid,timestamp with time zone,integer,text,text,text,text)'),
    ('public.archive_old_posted_jobs()'),
    ('public.get_profile_display_names(uuid[])'),
    ('public.complete_job_as_worker(uuid)'),
    ('public.reopen_job_with_application_reset(uuid)')
)
select
  e.identity,
  p.oid is not null as exists_in_database,
  case when p.oid is not null then pg_get_function_result(p.oid) end as result_type,
  p.prosecdef as security_definer,
  p.proconfig as function_config,
  p.proacl as access_control,
  case when p.oid is not null then pg_get_functiondef(p.oid) end as function_definition
from expected e
left join pg_proc p on p.oid = to_regprocedure(e.identity)
order by e.identity;

-- Existing triggers may already own completion counters or lifecycle effects.
-- Their definitions must be reviewed before changing counter behavior.
select
  n.nspname as schema_name,
  c.relname as table_name,
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid) as trigger_definition,
  pg_get_functiondef(p.oid) as trigger_function_definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid
where not t.tgisinternal
  and n.nspname = 'public'
  and c.relname in ('jobs', 'applications', 'profiles')
order by c.relname, t.tgname;

-- Policy inventory: the migration changes only job_photos/storage policies,
-- while the broader list helps confirm the existing client contract.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where (schemaname = 'public' and tablename in (
  'profiles', 'jobs', 'applications', 'conversations', 'messages', 'reports', 'job_photos'
))
or (schemaname = 'storage' and tablename = 'objects')
order by schemaname, tablename, policyname;

-- The expected bucket is private, image-only, and limited to 10 MB per object.
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types,
  created_at,
  updated_at
from storage.buckets
where id = 'job-photos' or name = 'job-photos';

-- Confirm whether this migration version was already recorded on the target.
select *
from supabase_migrations.schema_migrations
where version = '20260629193000';

-- Consolidated final result. `supabase db query` surfaces the final result set,
-- so keep this last and machine-readable.
with required(table_name, column_name) as (
  values
    ('profiles', 'id'), ('profiles', 'completed_jobs_count'), ('profiles', 'updated_at'),
    ('jobs', 'id'), ('jobs', 'poster_id'), ('jobs', 'status'),
    ('jobs', 'accepted_worker_id'), ('jobs', 'preferred_start_at'),
    ('jobs', 'agreed_start_at'), ('jobs', 'cancel_reason'), ('jobs', 'deleted_at'),
    ('jobs', 'commitment_window_starts_at'), ('jobs', 'commitment_travel_minutes_max'),
    ('jobs', 'commitment_worker_outcode'), ('jobs', 'commitment_job_outcode'),
    ('jobs', 'commitment_transport_mode'), ('jobs', 'commitment_calculated_at'),
    ('jobs', 'commitment_agreed_at'), ('jobs', 'commitment_estimate_version'),
    ('jobs', 'updated_at'), ('applications', 'job_id'),
    ('applications', 'worker_id'), ('applications', 'status'),
    ('job_photos', 'id'), ('job_photos', 'job_id'), ('job_photos', 'uploader_id'),
    ('job_photos', 'storage_path'), ('job_photos', 'display_order'),
    ('job_photos', 'content_type'), ('job_photos', 'created_at')
), expected_rpc(name) as (
  values ('can_apply_to_job'), ('apply_to_job'), ('withdraw_worker_from_job'),
    ('select_worker_for_job'), ('confirm_job_start_time'),
    ('confirm_job_start_time_with_commitment'), ('archive_old_posted_jobs'),
    ('get_profile_display_names'), ('complete_job_as_worker'),
    ('reopen_job_with_application_reset')
)
select json_build_object(
  'identity', json_build_object('database', current_database(), 'role', current_user),
  'columns', (select coalesce(json_agg(x order by table_name, column_name), '[]') from (
    select r.table_name, r.column_name, c.column_name is not null as present,
      c.data_type, c.is_nullable, c.column_default
    from required r left join information_schema.columns c
      on c.table_schema='public' and c.table_name=r.table_name and c.column_name=r.column_name
  ) x),
  'duplicate_active_applications', (select coalesce(json_agg(x), '[]') from (
    select job_id, worker_id, count(*) as rows from public.applications
    where status in ('applied','selected') group by job_id, worker_id having count(*) > 1
  ) x),
  'duplicate_photo_positions', (select coalesce(json_agg(x), '[]') from (
    select job_id, display_order, count(*) as rows from public.job_photos
    group by job_id, display_order having count(*) > 1
  ) x),
  'indexes', (select coalesce(json_agg(x order by tablename, indexname), '[]') from (
    select tablename, indexname, indexdef from pg_indexes
    where schemaname='public' and tablename in ('applications','job_photos')
  ) x),
  'constraints', (select coalesce(json_agg(x order by table_name, conname), '[]') from (
    select c.relname as table_name, con.conname, con.contype,
      pg_get_constraintdef(con.oid) as definition
    from pg_constraint con join pg_class c on c.oid=con.conrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('applications','job_photos')
  ) x),
  'rpcs', (select coalesce(json_agg(x order by expected_name, arguments), '[]') from (
    select e.name as expected_name, p.oid is not null as present,
      pg_get_function_identity_arguments(p.oid) as arguments,
      pg_get_function_result(p.oid) as result_type, p.prosecdef as security_definer,
      p.proconfig as function_config, p.proacl as access_control,
      case when p.oid is not null then pg_get_functiondef(p.oid) end as definition
    from expected_rpc e left join pg_proc p on p.proname=e.name
    left join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
    where p.oid is null or n.nspname='public'
  ) x),
  'triggers', (select coalesce(json_agg(x order by table_name, trigger_name), '[]') from (
    select c.relname as table_name, t.tgname as trigger_name,
      pg_get_triggerdef(t.oid) as trigger_definition,
      pg_get_functiondef(p.oid) as trigger_function_definition
    from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace join pg_proc p on p.oid=t.tgfoid
    where not t.tgisinternal and n.nspname='public'
      and c.relname in ('jobs','applications','profiles')
  ) x),
  'policies', (select coalesce(json_agg(x order by schemaname, tablename, policyname), '[]') from (
    select schemaname, tablename, policyname, roles, cmd, qual, with_check
    from pg_policies where (schemaname='public' and tablename in
      ('profiles','jobs','applications','conversations','messages','reports','job_photos'))
      or (schemaname='storage' and tablename='objects')
  ) x),
  'bucket', (select coalesce(json_agg(x), '[]') from (
    select id, name, public, file_size_limit, allowed_mime_types
    from storage.buckets where id='job-photos' or name='job-photos'
  ) x),
  'migration_history', (select coalesce(json_agg(x), '[]') from (
    select version, name from supabase_migrations.schema_migrations
    where version in ('20260629193000','20260831233000')
  ) x),
  'instruction', 'STOP on missing columns, duplicates, incompatible helper signatures, overlapping counter triggers, or conflicting photo settings. Apply to staging before production.'
) as deployment_state;
