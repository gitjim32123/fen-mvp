-- Stop new timing commitments after a block/restriction; preserve safe exits.
begin;
set local lock_timeout='5s';
do $guard$
begin
 if to_regprocedure('fen_private.is_contact_blocked(uuid)') is null then
  raise exception 'Contact restriction prerequisite is missing.';
 end if;
end
$guard$;
create function fen_private.guard_restricted_job_timing() returns trigger
language plpgsql security definer set search_path=''
as $f$
declare other_user uuid;
begin
 if new.status::text in ('open','cancelled','completed') or new.accepted_worker_id is null then return new; end if;
 if auth.uid()=new.poster_id then other_user:=new.accepted_worker_id;
 elsif auth.uid()=new.accepted_worker_id then other_user:=new.poster_id;
 else return new;
 end if;
 if (new.status is distinct from old.status or new.preferred_start_at is distinct from old.preferred_start_at
     or new.agreed_start_at is distinct from old.agreed_start_at)
    and fen_private.is_contact_blocked(other_user) then
  raise exception 'Contact is restricted for this account. You can still report a concern.';
 end if;
 return new;
end
$f$;
revoke all on function fen_private.guard_restricted_job_timing() from public,anon,authenticated;
create trigger jobs_restricted_timing before update of status,preferred_start_at,agreed_start_at on public.jobs
for each row execute function fen_private.guard_restricted_job_timing();
commit;
