begin;

-- Keep the existing ownership and job rules, adding only the active-account
-- requirement for future uploads. Existing photo evidence remains readable
-- and removable under the unchanged permissions.
create policy "job photos require an active account for new rows"
on public.job_photos as restrictive for insert to authenticated
with check (
  exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_suspended is false
      and p.deleted_at is null
  )
);

create policy "job photo storage requires an active account for new objects"
on storage.objects as restrictive for insert to authenticated
with check (
  bucket_id is distinct from 'job-photos'
  or exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.is_suspended is false
      and p.deleted_at is null
  )
);

commit;
