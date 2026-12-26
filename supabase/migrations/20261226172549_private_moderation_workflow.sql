-- Private, explicitly enrolled reviewers; staging only until a separate live rollout.
begin;
set local lock_timeout='5s';
do $guard$
begin
 if to_regprocedure('fen_private.is_contact_blocked(uuid)') is null
    or to_regclass('fen_private.moderators') is not null then
   raise exception 'Moderation prerequisites differ from reviewed baseline.';
 end if;
end
$guard$;
create table fen_private.moderators (
 user_id uuid primary key references auth.users(id),
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table fen_private.moderation_actions (
 id uuid primary key default gen_random_uuid(),
 event_order bigint generated always as identity unique,
 report_id uuid not null references public.reports(id),
 actor_id uuid not null references auth.users(id),
 action text not null,
 note text not null check (length(note) between 10 and 2000),
 target_user_id uuid,
 target_job_id uuid,
 previous_state jsonb,
 created_at timestamptz not null default now()
);
create index moderation_actions_report_idx on fen_private.moderation_actions(report_id,event_order desc);
create table fen_private.job_moderation_holds (
 job_id uuid primary key references public.jobs(id),
 report_id uuid not null references public.reports(id),
 created_at timestamptz not null default now()
);
alter table fen_private.moderators enable row level security;
alter table fen_private.moderation_actions enable row level security;
alter table fen_private.job_moderation_holds enable row level security;
revoke all on fen_private.moderators,fen_private.moderation_actions,fen_private.job_moderation_holds from public,anon,authenticated;
revoke all on sequence fen_private.moderation_actions_event_order_seq from public,anon,authenticated;

create function fen_private.can_moderate() returns boolean
language sql stable security definer set search_path=''
as $f$ select auth.uid() is not null and exists (
 select 1 from fen_private.moderators m where m.user_id=auth.uid() and m.active
) $f$;
create function public.can_moderate() returns boolean
language sql stable security invoker set search_path=''
as $f$ select fen_private.can_moderate() $f$;

create function fen_private.moderation_queue()
returns table(id uuid,job_id uuid,target_user_id uuid,reason text,details text,status text,created_at timestamptz,job_title text,target_name text)
language plpgsql security definer set search_path=''
as $f$
begin
 if not fen_private.can_moderate() then raise exception 'Authorised moderation access required.'; end if;
 return query select r.id,r.job_id,coalesce(r.reported_user_id,j.poster_id),r.reason,r.details,r.status::text,r.created_at,j.title,p.display_name
 from public.reports r left join public.jobs j on j.id=r.job_id
 left join public.profiles p on p.id=coalesce(r.reported_user_id,j.poster_id)
 order by (r.status::text='resolved'),r.created_at limit 100;
end
$f$;
create function public.moderation_queue()
returns table(id uuid,job_id uuid,target_user_id uuid,reason text,details text,status text,created_at timestamptz,job_title text,target_name text)
language sql security invoker set search_path=''
as $f$ select * from fen_private.moderation_queue() $f$;

create function fen_private.moderation_activity(p_report_id uuid)
returns table(id uuid,action text,note text,created_at timestamptz)
language plpgsql security definer set search_path=''
as $f$
begin
 if not fen_private.can_moderate() then raise exception 'Authorised moderation access required.'; end if;
 return query select a.id,a.action,a.note,a.created_at from fen_private.moderation_actions a
 where a.report_id=p_report_id order by a.event_order desc limit 100;
end
$f$;
create function public.moderation_activity(p_report_id uuid)
returns table(id uuid,action text,note text,created_at timestamptz)
language sql security invoker set search_path=''
as $f$ select * from fen_private.moderation_activity($1) $f$;

create or replace function fen_private.is_contact_blocked(p_other_user uuid)
returns boolean language sql stable security definer set search_path=''
as $f$
 select auth.uid() is null or p_other_user is null or exists (
  select 1 from public.blocks b where (b.blocker_id=auth.uid() and b.blocked_id=p_other_user)
    or (b.blocker_id=p_other_user and b.blocked_id=auth.uid())
 ) or exists (
  select 1 from public.profiles p where p.id in (auth.uid(),p_other_user) and (p.is_suspended or p.deleted_at is not null)
 )
$f$;

create function fen_private.guard_moderation_fields() returns trigger
language plpgsql security definer set search_path=''
as $f$
begin
 if auth.uid() is not null and new.is_suspended is distinct from old.is_suspended and not fen_private.can_moderate() then
  raise exception 'Account restrictions require an authorised safety review.';
 end if;
 return new;
end
$f$;
revoke all on function fen_private.guard_moderation_fields() from public,anon,authenticated;
create trigger profiles_moderation_fields before update of is_suspended on public.profiles
for each row execute function fen_private.guard_moderation_fields();

create function fen_private.guard_moderated_job() returns trigger
language plpgsql security definer set search_path=''
as $f$
begin
 if auth.uid() is null or fen_private.can_moderate() then return new; end if;
 if tg_op='UPDATE' and exists(select 1 from fen_private.job_moderation_holds h where h.job_id=old.id) then
  raise exception 'This job is under a safety restriction. Contact FEN to appeal.';
 end if;
 if exists(select 1 from public.profiles p where p.id=auth.uid() and (p.is_suspended or p.deleted_at is not null)) then
  if tg_op='INSERT' then raise exception 'New posting is paused for this account. Contact FEN to appeal.'; end if;
  if new.title is distinct from old.title or new.description is distinct from old.description
     or new.budget_gbp is distinct from old.budget_gbp or new.postcode is distinct from old.postcode
     or new.category is distinct from old.category then
    raise exception 'Public job editing is paused for this account. Contact FEN to appeal.';
  end if;
 end if;
 return new;
end
$f$;
revoke all on function fen_private.guard_moderated_job() from public,anon,authenticated;
create trigger jobs_moderation_guard before insert or update on public.jobs
for each row execute function fen_private.guard_moderated_job();

create function fen_private.moderate_report(p_report_id uuid,p_action text,p_note text)
returns uuid language plpgsql security definer set search_path=''
as $f$
declare
 report_row public.reports%rowtype;
 job_row public.jobs%rowtype;
 target uuid; saved jsonb; action_id uuid; last_action record; suspended boolean;
begin
 if not fen_private.can_moderate() then raise exception 'Authorised moderation access required.'; end if;
 if p_action is null or p_action not in ('review','dismiss','restrict_account','restore_account','hide_job','restore_job','record_appeal') then
  raise exception 'Choose a supported review action.';
 end if;
 if p_note is null or length(trim(p_note)) not between 10 and 2000 then raise exception 'Add a safe review reason between 10 and 2000 characters.'; end if;
 select * into report_row from public.reports where id=p_report_id for update;
 if not found then raise exception 'Report not found.'; end if;
 if report_row.job_id is not null then
  select * into job_row from public.jobs where id=report_row.job_id for update;
 end if;
 target:=coalesce(report_row.reported_user_id,job_row.poster_id);
 if p_action in ('restrict_account','restore_account') then
  if target is null or target=auth.uid() or exists(select 1 from fen_private.moderators m where m.user_id=target and m.active) then
   raise exception 'This account action requires a separate owner review.';
  end if;
  select p.is_suspended into suspended from public.profiles p where p.id=target for update;
  if not found then raise exception 'Reported account not found.'; end if;
  saved:=jsonb_build_object('is_suspended',suspended);
  if p_action='restore_account' then
   select a.action,a.report_id into last_action from fen_private.moderation_actions a
   where a.target_user_id=target and a.action in ('restrict_account','restore_account')
   order by a.event_order desc limit 1;
   if not found or last_action.action<>'restrict_account' or last_action.report_id<>p_report_id then
    raise exception 'Review the latest account restriction report before restoring access.';
   end if;
  end if;
  update public.profiles set is_suspended=(p_action='restrict_account') where id=target;
 elsif p_action='hide_job' then
  if job_row.id is null or job_row.deleted_at is not null then raise exception 'A visible job is required for this action.'; end if;
  saved:=jsonb_build_object('status',job_row.status,'accepted_worker_id',job_row.accepted_worker_id,'deleted_at',job_row.deleted_at);
  insert into fen_private.job_moderation_holds(job_id,report_id) values(job_row.id,p_report_id);
  -- Keep the assigned-person pointer solely for historical access; cancelled state disables contact/location.
  update public.jobs set deleted_at=now(),status='cancelled',preferred_start_at=null,agreed_start_at=null,
   cancel_reason='Removed after a FEN safety review. Contact FEN if you want to appeal.' where id=job_row.id;
 elsif p_action='restore_job' then
  if job_row.id is null then raise exception 'Job not found.'; end if;
  if not exists(select 1 from fen_private.job_moderation_holds h where h.job_id=job_row.id and h.report_id=p_report_id) then
   raise exception 'Review the report which holds this job before restoring it.';
  end if;
  saved:=jsonb_build_object('status',job_row.status,'deleted_at',job_row.deleted_at);
  update public.applications set status='withdrawn' where job_id=job_row.id and status::text in ('applied','selected');
  update public.conversations set is_archived=true where job_id=job_row.id;
  update public.jobs set deleted_at=null,status='open',accepted_worker_id=null,preferred_start_at=null,agreed_start_at=null,cancel_reason=null where id=job_row.id;
  delete from fen_private.job_moderation_holds where job_id=job_row.id;
 end if;
 insert into fen_private.moderation_actions(report_id,actor_id,action,note,target_user_id,target_job_id,previous_state)
 values(p_report_id,auth.uid(),p_action,trim(p_note),target,report_row.job_id,saved) returning id into action_id;
 update public.reports set status=case when p_action in ('review','record_appeal') then 'reviewing'::public.report_status else 'resolved'::public.report_status end,updated_at=now() where id=p_report_id;
 return action_id;
end
$f$;
create function public.moderate_report(p_report_id uuid,p_action text,p_note text)
returns uuid language sql security invoker set search_path=''
as $f$ select fen_private.moderate_report($1,$2,$3) $f$;

do $grants$
declare signature text;
begin
 foreach signature in array array[
  'fen_private.can_moderate()','public.can_moderate()',
  'fen_private.moderation_queue()','public.moderation_queue()',
  'fen_private.moderation_activity(uuid)','public.moderation_activity(uuid)',
  'fen_private.moderate_report(uuid,text,text)','public.moderate_report(uuid,text,text)'
 ] loop
  execute 'revoke all on function '||signature||' from public,anon';
  execute 'grant execute on function '||signature||' to authenticated,service_role';
 end loop;
end
$grants$;
notify pgrst,'reload schema';
commit;
