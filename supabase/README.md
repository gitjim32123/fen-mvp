# Supabase Artifacts

This directory contains the proposed database closure for the active FEN app.

These files are not applied automatically by the app. Review them against the target project before running future migrations.

The 2026-11-20 read-only recovery audit confirmed all ten required RPC names and all three deployed migrations. The lifecycle boundary migration is recorded remotely as `20260902185346`; its SQL exactly matched the former local `20260902180000` file, so the local filename now matches the deployed identity. Do not apply it again. See `../../_audit/RECOVERY-REPORT.md` for production privacy findings and remaining staging tests. These migrations extend an existing schema; they are not a complete empty-database bootstrap.

The linked `FEN!` project already records migration `20260629193000`, with the
older policy/RPC definitions that were deployed at that time. Do not edit or
reapply that migration in place. Migration `20260831233000` is the forward-only
correction for the differences found by the 2026-08-31 read-only preflight.

## Active Decisions

- Job photos use a private Storage bucket named `job-photos` plus the `public.job_photos` metadata table.
- Worker completion uses `public.complete_job_as_worker(p_job_id uuid)`.
- Reopening a cancelled job uses `public.reopen_job_with_application_reset(p_job_id uuid)`.
- Reopen resets the existing application row to `withdrawn`; the deployed apply RPC reuses that row on reapplication. Its full worker/job uniqueness constraint is therefore compatible, while the partial active-row index remains an additional guard.
- The migration does not recreate the core schema or replace existing application RPCs and policies.
- The linked-project preflight found no trigger that owns `completed_jobs_count`; the forward correction therefore preserves the existing worker-completion RPC's single increment under its job-row lock.
- The `job-photos` bucket remains private, accepts JPEG/PNG/WebP only, and limits each object to 10 MB.

## Safe Apply Process

1. Create a database backup or apply to a Supabase staging project first.
2. Compare the migration with the live schema and existing policies.
3. Export and compare existing live RPC definitions and lifecycle triggers.
4. Stop if duplicate active applications, incompatible helper signatures, or conflicting bucket/policy settings are reported.
5. Apply to staging, then verify photo upload/read/delete cleanup, reopen/reapply, poster completion, worker completion, and repeated-completion rejection with controlled test users.
6. Apply to production only after staging evidence and a backup exist.

On Windows environments where Node reports `UNABLE_TO_VERIFY_LEAF_SIGNATURE`
but the system certificate store trusts the network, run the CLI process with
`NODE_USE_SYSTEM_CA=1`. This changes process-local CA selection only and does
not alter Supabase credentials or project configuration.

Do not apply these artifacts directly to production without reviewing current live policies and constraints.

## Rollback / Recovery Notes

- Keep a pre-migration database backup and the output of `pg_get_functiondef` for every existing RPC.
- The migration creates/replaces only the two new helper RPCs. An incompatible return type stops the migration for manual review.
- If helper behavior regresses, restore the saved prior function definitions.
- If job photo upload must be disabled, remove or disable the app feature first, then drop the `job_photos` policies/table and `job-photos` bucket only after confirming no referenced objects remain.
- If application reopening behaves unexpectedly, restore `reopen_job_with_application_reset` first; do not manually update production application rows without a targeted backup.

## November 20 privacy migrations

The three migrations cover profile owner/column boundaries, private job locations, and null-safe confirmation/message-job boundaries. After staging verification and a fresh encrypted backup, all three were approved and deployed to production on 30 November 2026. The client depends on `get_job_worker_travel_area(job_id)`, now verified live. Do not reapply them. See `../../_audit/readiness-20261130/PRODUCTION-ROLLOUT.md` for verification and backup details.

The private-location migration preserves exact data separately and coarsens public jobs composites. Rollback is not simply dropping the private table: first restore the public data and previous grants/functions from a reviewed backup under maintenance controls. Do not run destructive rollback SQL against production without approval.
