-- FEN founder-approved uniform free application allowance.
-- Three submitted applications in any rolling 24 hours, identical for every account.
-- Requires the existing private implementation migration; apply to Smoke Staging only for validation now.
-- Preserve all existing profile, job, access, lifecycle and RPC privilege checks.
begin;
do $fen$
declare
  eligibility regprocedure := to_regprocedure('fen_private.can_apply_to_job(uuid)');
  submission regprocedure := to_regprocedure('fen_private.apply_to_job(uuid,text)');
  eligibility_before text;
  submission_before text;
  eligibility_after text;
  submission_after text;
  old_plan text := E'  if v_plan = ''worker_plus''::public.plan_tier then\n    return true;\n  end if;\n\n';
  old_override text := E'  if v_override is not null then\n    return v_count < v_override;\n  end if;\n\n';
  old_window text := 'interval ''7 days''';
  sign_in_guard text := E'  if v_uid is null then\n    raise exception ''Not signed in.'';\n  end if;\n';
  daily_lock text := E'\n  -- Serialize application submissions for this worker before the existing eligibility check.\n  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''fen_application_daily:'' || v_uid::text, 0));\n';
  old_eligibility_acl aclitem[];
  old_submission_acl aclitem[];
begin
  if eligibility is null or submission is null then
    raise exception 'Expected private application routines are missing. Stop for review.';
  end if;
  select pg_get_functiondef(eligibility), proacl into eligibility_before, old_eligibility_acl from pg_proc where oid=eligibility;
  select pg_get_functiondef(submission), proacl into submission_before, old_submission_acl from pg_proc where oid=submission;
  if (length(eligibility_before)-length(replace(eligibility_before,old_plan,''))) <> length(old_plan)
     or (length(eligibility_before)-length(replace(eligibility_before,old_override,''))) <> length(old_override)
     or (length(eligibility_before)-length(replace(eligibility_before,old_window,''))) <> length(old_window)
     or position('return v_count < 3;' in eligibility_before)=0
     or position('if not public.can_apply_to_job(p_job_id) then' in submission_before)=0
     or (length(submission_before)-length(replace(submission_before,sign_in_guard,''))) <> length(sign_in_guard)
     or position('pg_advisory_xact_lock' in submission_before)>0
    then raise exception 'Application routine differs from the reviewed baseline. No changes applied.'; end if;
  eligibility_after := replace(replace(replace(eligibility_before,old_plan,''),old_override,''),old_window,'interval ''24 hours''');
  submission_after := replace(submission_before,sign_in_guard,sign_in_guard || daily_lock);
  execute eligibility_after;
  execute submission_after;
  if (select proacl from pg_proc where oid=eligibility) is distinct from old_eligibility_acl
     or (select proacl from pg_proc where oid=submission) is distinct from old_submission_acl then
    raise exception 'Routine grants changed unexpectedly. Roll back.';
  end if;
  if pg_get_functiondef(eligibility) is distinct from eligibility_after
     or pg_get_functiondef(submission) is distinct from submission_after then
    raise exception 'Routine readback differs from intended change. Roll back.';
  end if;
end
$fen$;
commit;
