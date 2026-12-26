-- Staging validation first. Production needs its own approved rollout.
-- Keep history, reports and job exit/completion actions available after blocking.
begin;
set local lock_timeout = '5s';
do $guard$
begin
  if to_regprocedure('fen_private.can_apply_to_job(uuid)') is null
     or to_regprocedure('fen_private.get_private_job_location(uuid)') is null
     or to_regprocedure('public.is_contact_blocked(uuid)') is not null then
    raise exception 'Blocking prerequisites differ from reviewed staging baseline.';
  end if;
  if exists (select 1 from public.blocks where blocker_id=blocked_id) then
    raise exception 'Existing self-block records require review; no records changed.';
  end if;
end
$guard$;
alter table public.blocks add constraint blocks_no_self check (blocker_id <> blocked_id);
-- RLS is for ordinary owner CRUD, not TRUNCATE or DDL-like privileges.
revoke all on public.blocks from anon;
revoke truncate, references, trigger on public.blocks from authenticated;

create function fen_private.is_contact_blocked(p_other_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select auth.uid() is null or p_other_user is null or exists (
    select 1 from public.blocks b
    where (b.blocker_id=auth.uid() and b.blocked_id=p_other_user)
       or (b.blocker_id=p_other_user and b.blocked_id=auth.uid())
  )
$function$;
revoke all on function fen_private.is_contact_blocked(uuid) from public, anon;
grant execute on function fen_private.is_contact_blocked(uuid) to authenticated, service_role;

create function public.is_contact_blocked(p_other_user uuid)
returns boolean language sql stable security invoker set search_path = ''
as $function$ select fen_private.is_contact_blocked($1) $function$;
revoke all on function public.is_contact_blocked(uuid) from public, anon;
grant execute on function public.is_contact_blocked(uuid) to authenticated, service_role;

create function fen_private.enforce_contact_block()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare actor uuid := auth.uid(); poster uuid; worker uuid; other_user uuid;
begin
  if tg_table_name='messages' then
    select c.poster_id,c.worker_id into poster,worker
    from public.conversations c where c.id=new.conversation_id;
  elsif tg_table_name='conversations' then
    poster:=new.poster_id; worker:=new.worker_id;
  elsif tg_table_name='applications' then
    if new.status::text <> 'applied' then return new; end if;
    select j.poster_id into poster from public.jobs j where j.id=new.job_id;
    worker:=new.worker_id;
  elsif tg_table_name='jobs' then
    if new.accepted_worker_id is null then return new; end if;
    if tg_op='UPDATE' then
      if new.accepted_worker_id is not distinct from old.accepted_worker_id then return new; end if;
    end if;
    poster:=new.poster_id; worker:=new.accepted_worker_id;
  else
    raise exception 'Unexpected blocking guard target.';
  end if;
  -- Existing RLS/lifecycle checks still decide whether this actor may perform the operation.
  if actor=poster then other_user:=worker;
  elsif actor=worker then other_user:=poster;
  else return new;
  end if;
  if fen_private.is_contact_blocked(other_user) then
    raise exception 'Contact is restricted for this account. You can still report a concern.';
  end if;
  return new;
end
$function$;
revoke all on function fen_private.enforce_contact_block() from public, anon, authenticated;
create trigger messages_contact_block before insert on public.messages
for each row execute function fen_private.enforce_contact_block();
create trigger conversations_contact_block before insert on public.conversations
for each row execute function fen_private.enforce_contact_block();
create trigger applications_contact_block before insert or update of status on public.applications
for each row execute function fen_private.enforce_contact_block();
create trigger jobs_assignment_contact_block before insert or update of accepted_worker_id on public.jobs
for each row execute function fen_private.enforce_contact_block();

do $routines$
declare
  routine regprocedure := 'fen_private.can_apply_to_job(uuid)'::regprocedure;
  before_definition text; after_definition text; before_acl aclitem[];
  marker text := E'  if v_job.poster_id = v_uid then\n    return false;\n  end if;\n';
begin
  select pg_get_functiondef(routine),proacl into before_definition,before_acl from pg_proc where oid=routine;
  if length(before_definition)-length(replace(before_definition,marker,'')) <> length(marker)
     or position('interval ''24 hours''' in before_definition)=0 then
    raise exception 'Eligibility routine differs from uniform daily allowance baseline.';
  end if;
  after_definition:=replace(before_definition,marker,marker || E'\n  if fen_private.is_contact_blocked(v_job.poster_id) then\n    return false;\n  end if;\n');
  execute after_definition;
  if (select proacl from pg_proc where oid=routine) is distinct from before_acl then
    raise exception 'Eligibility grants changed unexpectedly.';
  end if;
end
$routines$;

create or replace function fen_private.get_private_job_location(p_job_id uuid)
returns table(postcode text, lat double precision, lng double precision)
language sql stable security definer set search_path = ''
as $function$
  select l.postcode,l.lat,l.lng from fen_private.job_locations l
  join public.jobs j on j.id=l.job_id
  where j.id=p_job_id and auth.uid() is not null and
  (j.poster_id=auth.uid() or (j.accepted_worker_id=auth.uid()
    and j.deleted_at is null and j.status::text in ('held','confirm_pending','in_progress')
    and not fen_private.is_contact_blocked(j.poster_id)))
$function$;
notify pgrst, 'reload schema';
commit;
