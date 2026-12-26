-- Reversing one report must not clear restrictions from another report or a legacy hold.
begin;
set local lock_timeout='5s';
do $guard$
begin
 if to_regclass('fen_private.moderation_actions') is null then raise exception 'Moderation prerequisite missing.'; end if;
 if exists (
  select 1 from public.profiles p join lateral (
   select a.action from fen_private.moderation_actions a where a.target_user_id=p.id
   and a.action in ('restrict_account','restore_account') order by a.event_order desc limit 1
  ) a on true where p.is_suspended and a.action='restrict_account'
 ) then raise exception 'Active earlier moderation restrictions require deliberate reconciliation first.'; end if;
end
$guard$;
create table fen_private.account_moderation_state (
 user_id uuid primary key references public.profiles(id),
 previously_suspended boolean not null
);
create table fen_private.account_moderation_holds (
 user_id uuid not null references public.profiles(id),
 report_id uuid not null references public.reports(id),
 created_at timestamptz not null default now(),
 primary key(user_id,report_id)
);
alter table fen_private.account_moderation_state enable row level security;
alter table fen_private.account_moderation_holds enable row level security;
revoke all on fen_private.account_moderation_state,fen_private.account_moderation_holds from public,anon,authenticated;

do $routine$
declare
 routine regprocedure := 'fen_private.moderate_report(uuid,text,text)'::regprocedure;
 before_definition text; after_definition text; before_acl aclitem[];
 old_branch text := $old$  saved:=jsonb_build_object('is_suspended',suspended);
  if p_action='restore_account' then
   select a.action,a.report_id into last_action from fen_private.moderation_actions a
   where a.target_user_id=target and a.action in ('restrict_account','restore_account')
   order by a.event_order desc limit 1;
   if not found or last_action.action<>'restrict_account' or last_action.report_id<>p_report_id then
    raise exception 'Review the latest account restriction report before restoring access.';
   end if;
  end if;
  update public.profiles set is_suspended=(p_action='restrict_account') where id=target;$old$;
 new_branch text := $new$  saved:=jsonb_build_object('is_suspended',suspended);
  if p_action='restrict_account' then
   insert into fen_private.account_moderation_state(user_id,previously_suspended) values(target,suspended) on conflict(user_id) do nothing;
   insert into fen_private.account_moderation_holds(user_id,report_id) values(target,p_report_id) on conflict(user_id,report_id) do nothing;
   update public.profiles set is_suspended=true where id=target;
  else
   if not exists(select 1 from fen_private.account_moderation_holds h where h.user_id=target and h.report_id=p_report_id) then
    raise exception 'This report does not hold the account. Review the relevant restriction first.';
   end if;
   delete from fen_private.account_moderation_holds where user_id=target and report_id=p_report_id;
   update public.profiles set is_suspended=(
    exists(select 1 from fen_private.account_moderation_holds h where h.user_id=target)
    or coalesce((select s.previously_suspended from fen_private.account_moderation_state s where s.user_id=target),true)
   ) where id=target;
   select p.is_suspended into suspended from public.profiles p where p.id=target;
   saved:=saved || jsonb_build_object('other_restrictions_remain',suspended);
   if not exists(select 1 from fen_private.account_moderation_holds h where h.user_id=target) then
    delete from fen_private.account_moderation_state where user_id=target;
   end if;
  end if;$new$;
begin
 select pg_get_functiondef(routine),proacl into before_definition,before_acl from pg_proc where oid=routine;
 if length(before_definition)-length(replace(before_definition,old_branch,'')) <> length(old_branch) then
  raise exception 'Moderation account branch differs from reviewed baseline.';
 end if;
 after_definition:=replace(before_definition,old_branch,new_branch);
 execute after_definition;
 if (select proacl from pg_proc where oid=routine) is distinct from before_acl then raise exception 'Moderation grants changed unexpectedly.'; end if;
end
$routine$;
create or replace function fen_private.moderation_activity(p_report_id uuid)
returns table(id uuid,action text,note text,created_at timestamptz)
language plpgsql security definer set search_path=''
as $f$
begin
 if not fen_private.can_moderate() then raise exception 'Authorised moderation access required.'; end if;
 return query select a.id,a.action,
  a.note || case when a.action='restore_account' and a.previous_state->>'other_restrictions_remain'='true'
    then E'\nOther account restrictions remain in place; this decision removed only this report hold.' else '' end,
  a.created_at from fen_private.moderation_actions a where a.report_id=p_report_id order by a.event_order desc limit 100;
end
$f$;
commit;
