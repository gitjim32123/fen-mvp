# Supabase Artifacts

This directory contains the proposed database closure for the active FEN app.

These files are not applied automatically by the app and were not applied during the fix-plan run. Review them against the live Supabase project before running migrations.

## Active Decisions

- Job photos use a private Storage bucket named `job-photos` plus the `public.job_photos` metadata table.
- Worker completion uses `public.complete_job_as_worker(p_job_id uuid)`.
- Reopening a cancelled job uses `public.reopen_job_with_application_reset(p_job_id uuid)`.
- Historical application rows are reset to `withdrawn`; the active uniqueness rule should be a partial index on active statuses only.
- The migration does not recreate the core schema or replace existing application RPCs and policies.
- Worker completion does not update `completed_jobs_count`; preflight exports existing triggers so counter ownership can be established without risking a double increment.
- The `job-photos` bucket remains private, accepts JPEG/PNG/WebP only, and limits each object to 10 MB.

## Safe Apply Process

1. Create a database backup or apply to a Supabase staging project first.
2. Compare the migration with the live schema and existing policies.
3. Export and compare existing live RPC definitions and lifecycle triggers.
4. Stop if duplicate active applications, incompatible helper signatures, or conflicting bucket/policy settings are reported.
5. Apply to staging, then verify photo upload/read/delete cleanup, reopen/reapply, poster completion, worker completion, and repeated-completion rejection with controlled test users.
6. Apply to production only after staging evidence and a backup exist.

Do not apply these artifacts directly to production without reviewing current live policies and constraints.

## Rollback / Recovery Notes

- Keep a pre-migration database backup and the output of `pg_get_functiondef` for every existing RPC.
- The migration creates/replaces only the two new helper RPCs. An incompatible return type stops the migration for manual review.
- If helper behavior regresses, restore the saved prior function definitions.
- If job photo upload must be disabled, remove or disable the app feature first, then drop the `job_photos` policies/table and `job-photos` bucket only after confirming no referenced objects remain.
- If application reopening behaves unexpectedly, restore `reopen_job_with_application_reset` first; do not manually update production application rows without a targeted backup.
