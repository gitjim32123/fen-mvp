-- Preserve public RPC signatures; privileged implementations are not exposed by PostgREST.
-- Apply to staging first. No table records or business rules are changed.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
CREATE SCHEMA IF NOT EXISTS fen_private;
REVOKE ALL ON SCHEMA fen_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA fen_private TO authenticated, service_role;
DO $migration$
DECLARE f record; implementation text; wrapper text; parameters text; behavior text;
BEGIN
  FOR f IN SELECT p.oid, p.proname, p.provolatile, p.proisstrict, p.proparallel,
      pg_get_function_identity_arguments(p.oid) AS identity_args,
      pg_get_function_arguments(p.oid) AS args,
      pg_get_function_result(p.oid) AS returns,
      pg_get_functiondef(p.oid) AS definition, p.pronargs
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND p.proname IN (
      'apply_to_job', 'archive_inactive_conversations', 'archive_old_posted_jobs', 'can_apply_to_job', 'clear_job_commitment_snapshot_if_stale', 'clear_my_conversations', 'clear_my_jobs', 'complete_job_as_worker', 'confirm_job_start_time', 'confirm_job_start_time_with_commitment', 'get_job_worker_travel_area', 'get_private_job_location', 'get_profile_display_names', 'handle_new_user', 'is_conversation_open_for_messages', 'reopen_job_with_application_reset', 'rls_auto_enable', 'select_worker_for_job', 'withdraw_worker_from_job'
    )
  LOOP
    IF f.returns IN ('trigger','event_trigger') THEN
      EXECUTE format('ALTER FUNCTION public.%I(%s) SET SCHEMA fen_private',f.proname,f.identity_args);
      EXECUTE format('REVOKE ALL ON FUNCTION fen_private.%I(%s) FROM PUBLIC, anon, authenticated',f.proname,f.identity_args);
    ELSE
      implementation := replace(f.definition, 'FUNCTION public.' || f.proname || '(', 'FUNCTION fen_private.' || f.proname || '(');
      EXECUTE implementation;
      EXECUTE format('REVOKE ALL ON FUNCTION fen_private.%I(%s) FROM PUBLIC, anon',f.proname,f.identity_args);
      EXECUTE format('GRANT EXECUTE ON FUNCTION fen_private.%I(%s) TO authenticated, service_role',f.proname,f.identity_args);
      SELECT string_agg('$'||i::text,', ' ORDER BY i) INTO parameters FROM generate_series(1,f.pronargs) AS i;
      behavior := CASE f.provolatile WHEN 's' THEN 'STABLE' WHEN 'i' THEN 'IMMUTABLE' ELSE 'VOLATILE' END;
      IF f.proisstrict THEN behavior := behavior || ' STRICT'; END IF;
      wrapper := format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE sql SECURITY INVOKER %s SET search_path TO '''' AS %L',
        f.proname,f.args,f.returns,behavior,
        format('SELECT * FROM fen_private.%I(%s)',f.proname,coalesce(parameters,'')));
      EXECUTE wrapper;
      EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon',f.proname,f.identity_args);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role',f.proname,f.identity_args);
    END IF;
  END LOOP;
END
$migration$;

-- Combine only policies with identical roles/command/permissiveness; OR preserves grants.
DROP POLICY "job photos insertable by job poster" ON "public"."job_photos";
CREATE POLICY "job photos insertable by job poster" ON "public"."job_photos" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((((uploader_id = (SELECT auth.uid())) AND (EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = job_photos.job_id) AND (j.poster_id = (SELECT auth.uid())) AND (j.deleted_at IS NULL)))))));
DROP POLICY "job photos visible to authenticated users" ON "public"."job_photos";
CREATE POLICY "job photos visible to authenticated users" ON "public"."job_photos" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = job_photos.job_id) AND ((j.deleted_at IS NULL) OR (j.poster_id = (SELECT auth.uid())) OR (j.accepted_worker_id = (SELECT auth.uid()))))))));
DROP POLICY "blocks_manage_self" ON "public"."blocks";
CREATE POLICY "blocks_manage_self" ON "public"."blocks" AS PERMISSIVE FOR ALL TO "authenticated" USING ((((SELECT auth.uid()) = blocker_id))) WITH CHECK ((((SELECT auth.uid()) = blocker_id)));
DROP POLICY "subscriptions_read_self" ON "public"."subscriptions";
CREATE POLICY "subscriptions_read_self" ON "public"."subscriptions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((((SELECT auth.uid()) = profile_id)));
DROP POLICY "jobs insertable by poster" ON "public"."jobs";
DROP POLICY "jobs_insert_own" ON "public"."jobs";
CREATE POLICY "jobs insertable by poster" ON "public"."jobs" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((poster_id = (SELECT auth.uid()))) OR (((SELECT auth.uid()) = poster_id)));
DROP POLICY "jobs readable by authenticated users" ON "public"."jobs";
CREATE POLICY "jobs readable by authenticated users" ON "public"."jobs" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((((deleted_at IS NULL) OR (poster_id = (SELECT auth.uid())) OR (accepted_worker_id = (SELECT auth.uid())))));
DROP POLICY "jobs updateable by poster" ON "public"."jobs";
DROP POLICY "jobs_update_poster" ON "public"."jobs";
CREATE POLICY "jobs updateable by poster" ON "public"."jobs" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((poster_id = (SELECT auth.uid()))) OR (((SELECT auth.uid()) = poster_id))) WITH CHECK (((poster_id = (SELECT auth.uid()))) OR (((SELECT auth.uid()) = poster_id)));
DROP POLICY "jobs_public_read_open" ON "public"."jobs";
CREATE POLICY "jobs_public_read_open" ON "public"."jobs" AS PERMISSIVE FOR SELECT TO PUBLIC USING (((deleted_at IS NULL)));
DROP POLICY "applications visible to participants" ON "public"."applications";
DROP POLICY "applications_read_worker_or_poster" ON "public"."applications";
CREATE POLICY "applications visible to participants" ON "public"."applications" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((((worker_id = (SELECT auth.uid())) OR (EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = applications.job_id) AND (j.poster_id = (SELECT auth.uid()))))))) OR ((((SELECT auth.uid()) = worker_id) OR (EXISTS ( SELECT 1
   FROM jobs j
  WHERE ((j.id = applications.job_id) AND (j.poster_id = (SELECT auth.uid()))))))));
DROP POLICY "Users can create their own conversations" ON "public"."conversations";
DROP POLICY "conversations insertable by poster" ON "public"."conversations";
CREATE POLICY "Users can create their own conversations" ON "public"."conversations" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((((SELECT auth.uid()) = poster_id) OR ((SELECT auth.uid()) = worker_id))) OR ((poster_id = (SELECT auth.uid()))));
DROP POLICY "Users can update their own conversations" ON "public"."conversations";
DROP POLICY "conversations updateable by participants" ON "public"."conversations";
CREATE POLICY "Users can update their own conversations" ON "public"."conversations" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((((SELECT auth.uid()) = poster_id) OR ((SELECT auth.uid()) = worker_id))) OR (((poster_id = (SELECT auth.uid())) OR (worker_id = (SELECT auth.uid()))))) WITH CHECK (((((SELECT auth.uid()) = poster_id) OR ((SELECT auth.uid()) = worker_id))) OR (((poster_id = (SELECT auth.uid())) OR (worker_id = (SELECT auth.uid())))));
DROP POLICY "Users can view their own conversations" ON "public"."conversations";
DROP POLICY "conversations visible to participants" ON "public"."conversations";
DROP POLICY "conversations_read_participants" ON "public"."conversations";
CREATE POLICY "Users can view their own conversations" ON "public"."conversations" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((((SELECT auth.uid()) = poster_id) OR ((SELECT auth.uid()) = worker_id))) OR (((poster_id = (SELECT auth.uid())) OR (worker_id = (SELECT auth.uid())))) OR ((((SELECT auth.uid()) = poster_id) OR ((SELECT auth.uid()) = worker_id))));
DROP POLICY "messages insertable by conversation participants" ON "public"."messages";
CREATE POLICY "messages insertable by conversation participants" ON "public"."messages" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((((sender_id = (SELECT auth.uid())) AND (EXISTS ( SELECT 1
   FROM (conversations c
     JOIN jobs j ON ((j.id = c.job_id)))
  WHERE ((c.id = messages.conversation_id) AND ((c.poster_id = (SELECT auth.uid())) OR (c.worker_id = (SELECT auth.uid()))) AND (j.status = ANY (ARRAY['held'::job_status, 'confirm_pending'::job_status, 'in_progress'::job_status])) AND (j.accepted_worker_id = c.worker_id) AND (c.is_archived = false)))))));
DROP POLICY "messages visible to conversation participants" ON "public"."messages";
DROP POLICY "messages_read_participants" ON "public"."messages";
CREATE POLICY "messages visible to conversation participants" ON "public"."messages" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND ((c.poster_id = (SELECT auth.uid())) OR (c.worker_id = (SELECT auth.uid()))))))) OR ((EXISTS ( SELECT 1
   FROM conversations c
  WHERE ((c.id = messages.conversation_id) AND ((c.poster_id = (SELECT auth.uid())) OR (c.worker_id = (SELECT auth.uid()))))))));
DROP POLICY "reports insertable by reporter" ON "public"."reports";
DROP POLICY "reports_insert_authenticated" ON "public"."reports";
CREATE POLICY "reports insertable by reporter" ON "public"."reports" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((reporter_id = (SELECT auth.uid()))) OR (((SELECT auth.uid()) = reporter_id)));
DROP POLICY "reports visible to reporter" ON "public"."reports";
DROP POLICY "reports_read_reporter" ON "public"."reports";
CREATE POLICY "reports visible to reporter" ON "public"."reports" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((reporter_id = (SELECT auth.uid()))) OR (((SELECT auth.uid()) = reporter_id)));
DROP POLICY "profiles readable by authenticated users" ON "public"."profiles";
DROP POLICY "profiles_select_self" ON "public"."profiles";
CREATE POLICY "profiles readable by authenticated users" ON "public"."profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((true) OR (((SELECT auth.uid()) = id)));
DROP POLICY "profiles writable by owner" ON "public"."profiles";
DROP POLICY "profiles_update_self" ON "public"."profiles";
CREATE POLICY "profiles writable by owner" ON "public"."profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((((SELECT auth.uid()) = id)) OR (((SELECT auth.uid()) = id))) WITH CHECK ((((SELECT auth.uid()) = id)) OR (((SELECT auth.uid()) = id)));
DROP POLICY "profiles_insert_self" ON "public"."profiles";
CREATE POLICY "profiles_insert_self" ON "public"."profiles" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((((SELECT auth.uid()) = id)));
DROP POLICY "profiles_owner_read_boundary" ON "public"."profiles";
CREATE POLICY "profiles_owner_read_boundary" ON "public"."profiles" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (((id = (SELECT auth.uid()))));
DROP POLICY "messages_job_lifecycle_boundary" ON "public"."messages";
CREATE POLICY "messages_job_lifecycle_boundary" ON "public"."messages" AS RESTRICTIVE FOR INSERT TO "authenticated" WITH CHECK ((((sender_id = (SELECT auth.uid())) AND (EXISTS ( SELECT 1
   FROM (conversations c
     JOIN jobs j ON ((j.id = c.job_id)))
  WHERE ((c.id = messages.conversation_id) AND (c.job_id = messages.job_id) AND (((SELECT auth.uid()) = c.poster_id) OR ((SELECT auth.uid()) = c.worker_id)) AND (j.accepted_worker_id = c.worker_id) AND (NOT c.is_archived) AND (j.deleted_at IS NULL) AND ((j.status)::text = ANY (ARRAY['held'::text, 'confirm_pending'::text, 'in_progress'::text]))))))));

-- Keep the constraint-backed unique index; remove only its exact standalone duplicate.
DO $index$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_index a JOIN pg_index b ON a.indrelid=b.indrelid AND a.indkey=b.indkey AND a.indclass=b.indclass AND a.indcollation=b.indcollation AND a.indoption=b.indoption AND a.indisunique=b.indisunique AND coalesce(pg_get_expr(a.indpred,a.indrelid),'')=coalesce(pg_get_expr(b.indpred,b.indrelid),'') WHERE a.indexrelid=to_regclass('public.conversations_one_per_job_worker_idx') AND b.indexrelid=to_regclass('public.conversations_unique_job_worker') AND a.indisvalid AND b.indisvalid)
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conindid=to_regclass('public.conversations_one_per_job_worker_idx')) THEN
    DROP INDEX public.conversations_one_per_job_worker_idx;
  END IF;
END
$index$;
-- A PUBLIC read policy also applies to authenticated users. Fold its OR semantics
-- into one policy, retaining the authenticated-only grant for deleted participant jobs.
DROP POLICY "jobs readable by authenticated users" ON public.jobs;
DROP POLICY jobs_public_read_open ON public.jobs;
CREATE POLICY jobs_public_read_open ON public.jobs AS PERMISSIVE FOR SELECT TO PUBLIC
USING (deleted_at IS NULL OR (
  (SELECT pg_has_role(current_user, 'authenticated', 'member'))
  AND (poster_id = (SELECT auth.uid()) OR accepted_worker_id = (SELECT auth.uid()))
));
NOTIFY pgrst, 'reload schema';
COMMIT;
