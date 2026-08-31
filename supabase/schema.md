# Active Database Contract

This document mirrors the current app-level Supabase contract.

## Tables

- `profiles`: user profile rows keyed by `auth.users.id`; includes display name, email, postcode area, transport mode, plan tier, completed jobs count, and suspension state.
- `jobs`: public job listings and lifecycle state.
- `applications`: worker applications for jobs. Active application uniqueness should apply only to `applied` and `selected` rows.
- `conversations`: poster/worker conversation headers tied to selected jobs.
- `messages`: conversation messages.
- `reports`: user reports against jobs.
- `job_photos`: metadata for files uploaded to Storage bucket `job-photos`.

## RPC Functions Used By The App

- `can_apply_to_job(p_job_id uuid)`
- `apply_to_job(p_job_id uuid, p_message text)`
- `withdraw_worker_from_job(p_job_id uuid)`
- `select_worker_for_job(p_job_id uuid, p_worker_id uuid)`
- `confirm_job_start_time(p_job_id uuid)`
- `confirm_job_start_time_with_commitment(...)`
- `archive_old_posted_jobs()`
- `get_profile_display_names(p_user_ids uuid[])`
- `complete_job_as_worker(p_job_id uuid)`
- `reopen_job_with_application_reset(p_job_id uuid)`

## Notes

- The migration adds only job-photo storage/metadata, active-application uniqueness, and the two new lifecycle helpers. It does not reconstruct the core schema.
- Existing production RPC definitions should still be exported and compared before applying future RPC replacement migrations.
- The only helper RPCs installed by this migration are `complete_job_as_worker` and `reopen_job_with_application_reset`; both are guarded so an incompatible existing return type stops the migration for manual review.
- Storage writes require the authenticated job poster and a matching `user/job` path. Reads mirror job visibility; soft-deleted job photos remain visible only to the poster or accepted worker.
- `complete_job_as_worker` locks the job row and permits one transition from `in_progress` by the selected worker. The linked-project preflight found no overlapping counter trigger, so the forward correction keeps the existing atomic `completed_jobs_count` increment.
- `reopen_job_with_application_reset` locks the job row, rejects soft-deleted jobs, withdraws historical applications, clears accepted-worker/timing/commitment state, and returns the reopened row atomically.
- `20260831233000_harden_photo_and_lifecycle_contract.sql` is a forward-only correction for the already-recorded `20260629193000` deployment. It tightens photo policies/grants and bucket limits, adds photo-position uniqueness, restricts lifecycle RPC execution to authenticated users, and adds the soft-delete reopen guard.
