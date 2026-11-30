-- Keep application mutations behind the atomic lifecycle RPCs. PostgreSQL ORs
-- permissive policies, so these legacy policies bypass the stronger RPC checks.
drop policy if exists "applications insertable by worker" on public.applications;
drop policy if exists "applications_insert_worker" on public.applications;
drop policy if exists "applications updateable by worker or poster" on public.applications;

-- Keep message creation behind the single policy that verifies participation,
-- current assignment, active job state, and an unarchived conversation.
drop policy if exists "messages_insert_participants" on public.messages;
drop policy if exists "messages_insert_requires_active_job" on public.messages;

-- A poster owns the general jobs UPDATE policy for ordinary edits/cancellation,
-- but completion is worker-only and must pass through complete_job_as_worker so
-- the worker counter update remains atomic and exactly-once.
create or replace function public.enforce_worker_only_job_completion()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if old.status = 'in_progress'
     and new.status = 'completed'
     and auth.uid() is distinct from old.accepted_worker_id then
    raise exception 'Only the selected worker can complete this job.';
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_worker_only_completion_guard on public.jobs;
create trigger jobs_worker_only_completion_guard
before update of status on public.jobs
for each row
execute function public.enforce_worker_only_job_completion();

revoke all on function public.enforce_worker_only_job_completion() from public;
revoke all on function public.enforce_worker_only_job_completion() from anon;
revoke all on function public.enforce_worker_only_job_completion() from authenticated;
