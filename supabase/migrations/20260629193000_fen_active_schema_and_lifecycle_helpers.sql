-- FEN job-photo storage and atomic lifecycle helpers.
-- Run supabase/production-preflight.sql against the target before applying.

create extension if not exists pgcrypto;

-- Fail before changing data when the deployed core schema is incompatible.
do $$
declare
  missing_columns text;
begin
  with required(table_name, column_name) as (
    values
      ('profiles', 'id'),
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
      ('applications', 'status')
  )
  select string_agg(
    format('%I.%I', required.table_name, required.column_name),
    ', ' order by required.table_name, required.column_name
  )
  into missing_columns
  from required
  left join information_schema.columns c
    on c.table_schema = 'public'
   and c.table_name = required.table_name
   and c.column_name = required.column_name
  where c.column_name is null;

  if missing_columns is not null then
    raise exception 'Missing required FEN columns: %. Apply the correct core schema first.', missing_columns;
  end if;
end $$;

create table if not exists public.job_photos (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  display_order integer not null check (display_order >= 0 and display_order < 3),
  content_type text check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  created_at timestamptz not null default now()
);

alter table public.job_photos enable row level security;

create index if not exists job_photos_job_order_idx
  on public.job_photos(job_id, display_order);
create unique index if not exists job_photos_one_position_per_job_idx
  on public.job_photos(job_id, display_order);
create unique index if not exists job_photos_storage_path_unique_idx
  on public.job_photos(storage_path);
create index if not exists job_photos_uploader_created_idx
  on public.job_photos(uploader_id, created_at desc);

-- This fails safely if historical duplicate active rows exist. Preflight
-- reports those rows so they can be resolved deliberately before deployment.
create unique index if not exists applications_one_active_per_worker_job_idx
  on public.applications(job_id, worker_id)
  where status in ('applied', 'selected');

drop policy if exists "job photos visible to authenticated users" on public.job_photos;
create policy "job photos visible to authenticated users"
  on public.job_photos for select to authenticated using (
    exists (
      select 1 from public.jobs j
      where j.id = job_photos.job_id
        and (j.deleted_at is null or j.poster_id = auth.uid() or j.accepted_worker_id = auth.uid())
    )
  );

drop policy if exists "job photos insertable by job poster" on public.job_photos;
create policy "job photos insertable by job poster"
  on public.job_photos for insert to authenticated with check (
    uploader_id = auth.uid()
    and exists (
      select 1 from public.jobs j
      where j.id = job_photos.job_id
        and j.poster_id = auth.uid()
        and j.deleted_at is null
    )
  );

revoke all on public.job_photos from anon;
grant select, insert on public.job_photos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'job-photos', 'job-photos', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

do $$
begin
  if exists (
    select 1 from storage.buckets
    where id = 'job-photos'
      and (public is distinct from false
        or file_size_limit is distinct from 10485760
        or allowed_mime_types is distinct from array['image/jpeg', 'image/png', 'image/webp'])
  ) then
    raise exception 'Existing job-photos bucket differs from the reviewed private 10 MB image-only contract.';
  end if;
end $$;

drop policy if exists "job photo objects readable by authenticated users" on storage.objects;
create policy "job photo objects readable by authenticated users"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'job-photos'
    and exists (
      select 1 from public.jobs j
      where j.id::text = (storage.foldername(name))[2]
        and (j.deleted_at is null or j.poster_id = auth.uid() or j.accepted_worker_id = auth.uid())
    )
  );

drop policy if exists "job photo objects insertable by job poster" on storage.objects;
create policy "job photo objects insertable by job poster"
  on storage.objects for insert to authenticated with check (
    bucket_id = 'job-photos'
    and auth.uid()::text = (storage.foldername(name))[1]
    and exists (
      select 1 from public.jobs j
      where j.id::text = (storage.foldername(name))[2]
        and j.poster_id = auth.uid()
        and j.deleted_at is null
    )
  );

drop policy if exists "job photo objects removable by job poster" on storage.objects;
create policy "job photo objects removable by job poster"
  on storage.objects for delete to authenticated using (
    bucket_id = 'job-photos'
    and auth.uid()::text = (storage.foldername(name))[1]
    and exists (
      select 1 from public.jobs j
      where j.id::text = (storage.foldername(name))[2]
        and j.poster_id = auth.uid()
    )
  );

do $$
declare
  existing_result text;
begin
  select pg_get_function_result(to_regprocedure('public.complete_job_as_worker(uuid)'))
  into existing_result;
  if existing_result is not null and existing_result not in ('SETOF jobs', 'SETOF public.jobs') then
    raise exception 'public.complete_job_as_worker(uuid) already returns %. Manual review is required.', existing_result;
  end if;
end $$;

create or replace function public.complete_job_as_worker(p_job_id uuid)
returns setof public.jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_job public.jobs;
begin
  if v_actor is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_job from public.jobs where id = p_job_id for update;
  if not found then raise exception 'Job not found.'; end if;
  if v_job.accepted_worker_id is distinct from v_actor then
    raise exception 'Only the selected worker can complete this job.';
  end if;
  if v_job.status <> 'in_progress' then
    raise exception 'This job can only be completed once it is in progress.';
  end if;

  update public.jobs set status = 'completed', updated_at = now() where id = p_job_id;

  -- Counter ownership must be verified from the deployed trigger inventory.
  -- This helper does not risk double-incrementing completed_jobs_count.
  return query select * from public.jobs where id = p_job_id;
end;
$$;

revoke all on function public.complete_job_as_worker(uuid) from public;
revoke all on function public.complete_job_as_worker(uuid) from anon;
grant execute on function public.complete_job_as_worker(uuid) to authenticated;

do $$
declare
  existing_result text;
begin
  select pg_get_function_result(to_regprocedure('public.reopen_job_with_application_reset(uuid)'))
  into existing_result;
  if existing_result is not null and existing_result not in ('SETOF jobs', 'SETOF public.jobs') then
    raise exception 'public.reopen_job_with_application_reset(uuid) already returns %. Manual review is required.', existing_result;
  end if;
end $$;

create or replace function public.reopen_job_with_application_reset(p_job_id uuid)
returns setof public.jobs
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_job public.jobs;
begin
  if v_actor is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_job from public.jobs where id = p_job_id for update;
  if not found then raise exception 'Job not found.'; end if;
  if v_job.poster_id is distinct from v_actor then
    raise exception 'Only the poster can reopen this job.';
  end if;
  if v_job.status <> 'cancelled' or v_job.deleted_at is not null then
    raise exception 'This job cannot be reopened from its current state.';
  end if;

  update public.applications
  set status = 'withdrawn'
  where job_id = p_job_id and status <> 'withdrawn';

  update public.jobs
  set status = 'open',
      accepted_worker_id = null,
      preferred_start_at = null,
      agreed_start_at = null,
      cancel_reason = null,
      commitment_window_starts_at = null,
      commitment_travel_minutes_max = null,
      commitment_worker_outcode = null,
      commitment_job_outcode = null,
      commitment_transport_mode = null,
      commitment_calculated_at = null,
      commitment_agreed_at = null,
      commitment_estimate_version = null,
      updated_at = now()
  where id = p_job_id;

  return query select * from public.jobs where id = p_job_id;
end;
$$;

revoke all on function public.reopen_job_with_application_reset(uuid) from public;
revoke all on function public.reopen_job_with_application_reset(uuid) from anon;
grant execute on function public.reopen_job_with_application_reset(uuid) to authenticated;
