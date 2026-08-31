-- Forward-only correction for the already-applied 20260629193000 migration.
-- Run production-preflight.sql on a controlled staging target before applying.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'updated_at'
  ) then
    raise exception 'public.profiles.updated_at is required by the completion helper.';
  end if;
end $$;

do $$
begin
  if exists (
    select 1
    from public.job_photos
    group by job_id, display_order
    having count(*) > 1
  ) then
    raise exception 'Duplicate job photo display positions require manual review.';
  end if;
end $$;

create unique index if not exists job_photos_one_position_per_job_idx
  on public.job_photos(job_id, display_order);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.job_photos'::regclass
      and conname = 'job_photos_content_type_check'
  ) then
    alter table public.job_photos
      add constraint job_photos_content_type_check
      check (content_type is null or content_type in ('image/jpeg', 'image/png', 'image/webp'))
      not valid;
  end if;
end $$;

alter table public.job_photos validate constraint job_photos_content_type_check;

update storage.buckets
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'job-photos';

do $$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'job-photos'
      and public = false
      and file_size_limit = 10485760
      and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
  ) then
    raise exception 'The job-photos bucket is missing or could not be hardened.';
  end if;
end $$;

drop policy if exists "job photos visible to authenticated users" on public.job_photos;
create policy "job photos visible to authenticated users"
  on public.job_photos for select to authenticated using (
    exists (
      select 1 from public.jobs j
      where j.id = job_photos.job_id
        and (j.deleted_at is null or j.poster_id = auth.uid() or j.accepted_worker_id = auth.uid())
    )
  );

drop policy if exists "job photos insertable by uploader" on public.job_photos;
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

revoke all on table public.job_photos from anon;
revoke all on table public.job_photos from authenticated;
grant select, insert on table public.job_photos to authenticated;

drop policy if exists "job photo objects readable by authenticated users" on storage.objects;
create policy "job photo objects readable by authenticated users"
  on storage.objects for select to authenticated using (
    bucket_id = 'job-photos'
    and exists (
      select 1 from public.jobs j
      where j.id::text = (storage.foldername(name))[2]
        and (j.deleted_at is null or j.poster_id = auth.uid() or j.accepted_worker_id = auth.uid())
    )
  );

drop policy if exists "job photo objects insertable by uploader" on storage.objects;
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

drop policy if exists "job photo objects removable by uploader" on storage.objects;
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

-- Completion counters are currently owned by complete_job_as_worker. Stop if a
-- deployed trigger has acquired overlapping responsibility.
do $$
begin
  if exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where not t.tgisinternal
      and n.nspname = 'public'
      and c.relname in ('jobs', 'profiles')
      and pg_get_functiondef(p.oid) ilike '%completed_jobs_count%'
  ) then
    raise exception 'A deployed trigger already owns completed_jobs_count. Manual review is required.';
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

  select * into v_job
  from public.jobs
  where id = p_job_id
  for update;

  if not found then raise exception 'Job not found.'; end if;
  if v_job.accepted_worker_id is distinct from v_actor then
    raise exception 'Only the selected worker can complete this job.';
  end if;
  if v_job.status <> 'in_progress' then
    raise exception 'This job can only be completed once it is in progress.';
  end if;

  update public.jobs
  set status = 'completed', updated_at = now()
  where id = p_job_id;

  update public.profiles
  set completed_jobs_count = coalesce(completed_jobs_count, 0) + 1,
      updated_at = now()
  where id = v_job.accepted_worker_id;

  return query select * from public.jobs where id = p_job_id;
end;
$$;

revoke all on function public.complete_job_as_worker(uuid) from public;
revoke all on function public.complete_job_as_worker(uuid) from anon;
grant execute on function public.complete_job_as_worker(uuid) to authenticated;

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

  select * into v_job
  from public.jobs
  where id = p_job_id
  for update;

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
