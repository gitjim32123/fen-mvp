-- Unapplied. Captured-schema regression tests only; staging required.
begin;
CREATE OR REPLACE FUNCTION public.confirm_job_start_time(p_job_id uuid)
 RETURNS TABLE(id uuid, status job_status, preferred_start_at timestamp with time zone, agreed_start_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_job record;
  v_start_at timestamptz;
begin
  if v_actor is null then
    raise exception 'You must be signed in to confirm a start time.';
  end if;

  select
    j.id,
    j.accepted_worker_id,
    j.status,
    j.preferred_start_at,
    j.agreed_start_at
  into v_job
  from public.jobs as j
  where j.id = p_job_id
    and j.deleted_at is null
  for update;

  if not found then
    raise exception 'Job not found.';
  end if;

  if v_job.accepted_worker_id is distinct from v_actor then
    raise exception 'Only the selected worker can confirm the start time.';
  end if;

  if v_job.status <> 'confirm_pending'::public.job_status then
    raise exception 'This job is not waiting for start-time confirmation.';
  end if;

  v_start_at := coalesce(v_job.preferred_start_at, v_job.agreed_start_at);

  if v_start_at is null then
    raise exception 'No proposed start time exists for this job.';
  end if;

  update public.jobs as j
  set
    status = 'in_progress'::public.job_status,
    preferred_start_at = coalesce(j.preferred_start_at, v_start_at),
    agreed_start_at = v_start_at
  where j.id = p_job_id;

  return query
  select
    j.id,
    j.status,
    j.preferred_start_at,
    j.agreed_start_at
  from public.jobs as j
  where j.id = p_job_id;
end;
$function$
;

-- Restrictive policy cannot be widened by older permissive INSERT policies.
create policy messages_job_lifecycle_boundary on public.messages
as restrictive for insert to authenticated
with check (sender_id=auth.uid() and exists (
 select 1 from public.conversations c join public.jobs j on j.id=c.job_id
 where c.id=messages.conversation_id and c.job_id=messages.job_id
 and auth.uid() in (c.poster_id,c.worker_id)
 and j.accepted_worker_id=c.worker_id and not c.is_archived
 and j.deleted_at is null
 and j.status::text in ('held','confirm_pending','in_progress')
));
commit;
