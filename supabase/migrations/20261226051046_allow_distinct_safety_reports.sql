-- Permit fresh incidents and follow-up reports without overwriting earlier evidence.
-- Validate in Smoke Staging. Production requires separate release approval.
begin;
do $fen$
declare definition text;
begin
  select pg_get_indexdef(indexrelid) into definition
  from pg_index where indexrelid=to_regclass('public.reports_one_per_job_reporter_idx');
  if definition is distinct from 'CREATE UNIQUE INDEX reports_one_per_job_reporter_idx ON public.reports USING btree (job_id, reporter_id)' then
    raise exception 'Report index differs from reviewed baseline. Stop for review.';
  end if;
end
$fen$;
drop index public.reports_one_per_job_reporter_idx;
-- Retain efficient job/report-owner lookup, with no new grants or policies.
create index reports_job_reporter_idx on public.reports (job_id, reporter_id);
commit;
