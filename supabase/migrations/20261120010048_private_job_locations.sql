-- Unapplied; validate in staging before production approval.
begin;
create schema if not exists fen_private;
revoke all on schema fen_private from public, anon, authenticated;
create table fen_private.job_locations (
 job_id uuid primary key references public.jobs(id) on delete cascade,
 postcode text, lat double precision, lng double precision
);
alter table fen_private.job_locations enable row level security;
revoke all on fen_private.job_locations from public, anon, authenticated;

create function fen_private.district(value text) returns text
language sql immutable set search_path = '' as $$
 select case when upper(trim(value)) ~ '^[A-Z]{1,2}[0-9][A-Z0-9]?([ ]*[0-9][A-Z]{2})?$'
 then regexp_replace(upper(trim(value)), '[ ]*[0-9][A-Z]{2}$', '') else null end
$$;

-- Preserve existing exact values before sanitizing public composite rows.
insert into fen_private.job_locations select id,postcode,lat,lng from public.jobs;
update public.jobs set postcode=coalesce(fen_private.district(postcode),''),
 postcode_district=fen_private.district(coalesce(postcode_district,postcode)),lat=null,lng=null;

create function fen_private.protect_job_location() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if TG_OP='INSERT' or new.postcode is distinct from old.postcode
    or new.lat is distinct from old.lat or new.lng is distinct from old.lng then
   insert into fen_private.job_locations(job_id,postcode,lat,lng)
   values(new.id,new.postcode,new.lat,new.lng)
   on conflict(job_id) do update set
    postcode=case when TG_OP='INSERT' or new.postcode is distinct from old.postcode then excluded.postcode else job_locations.postcode end,
    lat=case when TG_OP='INSERT' or new.postcode is distinct from old.postcode or new.lat is distinct from old.lat then excluded.lat else job_locations.lat end,
    lng=case when TG_OP='INSERT' or new.postcode is distinct from old.postcode or new.lng is distinct from old.lng then excluded.lng else job_locations.lng end;
 end if;
 -- jobs.postcode is NOT NULL; an unrecognized address must not leak or abort backfill.
 new.postcode := coalesce(fen_private.district(new.postcode),'');
 new.postcode_district := new.postcode;
 new.lat := null; new.lng := null;
 return new;
end $$;
-- Deferred FK permits capture by the BEFORE INSERT trigger.
alter table fen_private.job_locations drop constraint job_locations_job_id_fkey;
alter table fen_private.job_locations add constraint job_locations_job_id_fkey
 foreign key(job_id) references public.jobs(id) on delete cascade deferrable initially deferred;
create trigger jobs_private_location before insert or update on public.jobs
for each row execute function fen_private.protect_job_location();

create function public.get_private_job_location(p_job_id uuid)
returns table(postcode text,lat double precision,lng double precision)
language sql stable security definer set search_path = '' as $$
 select l.postcode,l.lat,l.lng from fen_private.job_locations l
 join public.jobs j on j.id=l.job_id
 where j.id=p_job_id and auth.uid() is not null and
 (j.poster_id=auth.uid() or (j.accepted_worker_id=auth.uid()
 and j.deleted_at is null and j.status::text in ('held','confirm_pending','in_progress')))
$$;
revoke all on function public.get_private_job_location(uuid) from public,anon;
grant execute on function public.get_private_job_location(uuid) to authenticated;
revoke all on all functions in schema fen_private from public,anon,authenticated;
commit;
