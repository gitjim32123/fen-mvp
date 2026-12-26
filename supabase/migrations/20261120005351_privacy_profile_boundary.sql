-- LOCAL/STAGING VALIDATION ONLY until release approval.
begin;
-- Restrictive policy prevents other permissive policies widening profile reads.
create policy profiles_owner_read_boundary on public.profiles
as restrictive for select to authenticated using (id = auth.uid());

revoke all on public.profiles from public, anon, authenticated;
-- Table REVOKE does not remove independently granted column privileges.
do $$ declare col record; begin
 for col in select attname from pg_attribute
 where attrelid='public.profiles'::regclass and attnum>0 and not attisdropped loop
  execute format('revoke all (%I) on public.profiles from public, anon, authenticated', col.attname);
 end loop;
end $$;
grant select on public.profiles to authenticated;
grant update (display_name, postcode, bio, transport_mode) on public.profiles to authenticated;
-- Signup provisioning must remain in the trusted auth trigger. Direct INSERT is denied.

create or replace function public.get_job_worker_travel_area(p_job_id uuid)
returns table(postcode text, transport_mode text)
language sql stable security definer set search_path = ''
as $$
  select case
    when upper(trim(p.postcode)) ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?([ ]*[0-9][A-Z]{2})?$'
    then regexp_replace(upper(trim(p.postcode)), '[ ]*[0-9][A-Z]{2}$', '')
    else null end,
    p.transport_mode::text
  from public.jobs j join public.profiles p on p.id = j.accepted_worker_id
  where j.id = p_job_id and auth.uid() is not null
    and auth.uid() in (j.poster_id, j.accepted_worker_id)
    and j.deleted_at is null
    and j.status::text in ('held','confirm_pending','in_progress')
$$;
revoke all on function public.get_job_worker_travel_area(uuid) from public, anon;
grant execute on function public.get_job_worker_travel_area(uuid) to authenticated;
commit;
