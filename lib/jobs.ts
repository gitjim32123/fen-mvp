import { supabase } from "./supabase";
import { isValidPostcodeDistrict, normalizePostcodeDistrict } from "./postcodeDistricts";
import type { Job } from "./types";

const BROWSE_JOB_FIELDS =
  "id,title,budget_gbp,postcode,postcode_district,category,urgency,status,created_at,updated_at" as const;

const JOB_DETAIL_FIELDS =
  "id,poster_id,title,description,budget_gbp,postcode,postcode_district,category,urgency,preferred_start_at,agreed_start_at,status,accepted_worker_id,tools_supplied,cancel_reason,deleted_at,commitment_window_starts_at,commitment_travel_minutes_max,commitment_worker_outcode,commitment_job_outcode,commitment_transport_mode,commitment_calculated_at,commitment_agreed_at,commitment_estimate_version,created_at,updated_at" as const;

export type CommitmentSnapshotInput = {
  windowStartsAt: string;
  travelMinutesMax: number;
  workerOutcode: string;
  jobOutcode: string;
  transportMode: string;
  estimateVersion: string;
};

export async function getJobs(): Promise<Job[]> {
  const { data, error } = await supabase
    .from("jobs")
    .select(BROWSE_JOB_FIELDS)
    .is("deleted_at", null)
    .eq("status", "open")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as Job[];
}

export async function getJobsNearby(postcode?: string): Promise<Job[]> {
  let query = supabase
    .from("jobs")
    .select(BROWSE_JOB_FIELDS)
    .is("deleted_at", null)
    .eq("status", "open")
    .order("created_at", { ascending: false });

  if (postcode) {
    query = query.ilike("postcode_district", `${postcode.split(" ")[0]}%`);
  }

  const { data, error } = await query;

  if (error) throw error;
  return (data ?? []) as Job[];
}

export async function getJob(id: string): Promise<Job> {
  const { data, error } = await supabase
    .from("jobs")
    .select(JOB_DETAIL_FIELDS)
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("This job is no longer available.");
  return data;
}

export async function postJob(formData: {
  title: string;
  description: string;
  budget_gbp: number;
  postcode: string;
  category?: string;
  urgency: string;
  tools_supplied?: boolean;
  preferred_start_at?: string;
  collectionPostcode?: string;
  deliveryPostcode?: string;
}) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  if (!isValidPostcodeDistrict(formData.postcode)) {
    throw new Error("Add the first part of the job postcode, for example DN11 or S80.");
  }
  const postcodeDistrict = normalizePostcodeDistrict(formData.postcode);
  const postcode = postcodeDistrict;

  let description = formData.description;
  if (formData.collectionPostcode !== undefined || formData.deliveryPostcode !== undefined) {
    if (!isValidPostcodeDistrict(formData.collectionPostcode) || !isValidPostcodeDistrict(formData.deliveryPostcode)) {
      throw new Error("Add valid collection and delivery postcode areas.");
    }
    const collection = normalizePostcodeDistrict(formData.collectionPostcode);
    const delivery = normalizePostcodeDistrict(formData.deliveryPostcode);
    description += `\n\nCollection area: ${collection}\nDelivery area: ${delivery}`;
  }

  const { data, error } = await supabase
    .from("jobs")
    .insert([{
      title: formData.title,
      description,
      budget_gbp: formData.budget_gbp,
      postcode,
      postcode_district: postcodeDistrict,
      category: formData.category,
      urgency: formData.urgency,
      tools_supplied: formData.tools_supplied ?? false,
      preferred_start_at: formData.preferred_start_at,
      poster_id: user.id,
    }])
    .select(JOB_DETAIL_FIELDS)
    .single();

  if (error) throw error;
  return data;
}

export async function updateJobDetails(
  id: string,
  updates: {
    title: string;
    description: string;
    budget_gbp: number;
    category?: string;
    postcode?: string;
  }
) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  if (!isValidPostcodeDistrict(updates.postcode)) {
    throw new Error("Add the first part of the job postcode, for example DN11 or S80.");
  }
  const postcodeDistrict = normalizePostcodeDistrict(updates.postcode);
  const postcode = postcodeDistrict;

  const { data, error } = await supabase
    .from("jobs")
    .update({
      title: updates.title.trim(),
      description: updates.description.trim(),
      budget_gbp: updates.budget_gbp,
      category: updates.category?.trim() || null,
      postcode,
      postcode_district: postcodeDistrict,
    })
    .eq("id", id)
    .eq("poster_id", user.id)
    .eq("status", "open")
    .select(JOB_DETAIL_FIELDS)
    .single();

  if (error) throw error;
  return data;
}

export async function cancelJob(id: string, reason: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data, error } = await supabase
    .from("jobs")
    .update({
      status: "cancelled",
      cancel_reason: reason,
      accepted_worker_id: null,
      preferred_start_at: null,
      agreed_start_at: null,
    })
    .eq("id", id)
    .eq("poster_id", user.id)
    .in("status", ["open", "held", "confirm_pending", "in_progress"])
    .select(JOB_DETAIL_FIELDS)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("No job was updated. This may be a permissions/RLS issue.");
  return data;
}

export async function removeJob(id: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data, error } = await supabase
    .from("jobs")
    .update({ status: "cancelled", deleted_at: new Date().toISOString(), cancel_reason: "Removed by poster" })
    .eq("id", id)
    .eq("poster_id", user.id)
    .in("status", ["open", "cancelled", "completed"])
    .select(JOB_DETAIL_FIELDS)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("No job was updated. This may be a permissions/RLS issue.");
  return data;
}

export async function reopenJob(id: string): Promise<Job> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data, error } = await supabase.rpc("reopen_job_with_application_reset", { p_job_id: id });
  if (error) throw error;
  const reopened = Array.isArray(data) ? data[0] : data;
  if (!reopened || reopened.status !== "open" || reopened.accepted_worker_id != null) {
    throw new Error("Job reopening was not confirmed. This may be a database/RLS issue.");
  }
  return reopened as Job;
}

export async function withdrawFromJob(id: string, workerId: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.id !== workerId) throw new Error("Not signed in as the selected worker.");

  const { data: currentJob, error: currentJobError } = await supabase
    .from("jobs")
    .select("id,status,accepted_worker_id")
    .eq("id", id)
    .maybeSingle();

  if (currentJobError) throw currentJobError;
  if (!currentJob || currentJob.accepted_worker_id !== workerId) {
    throw new Error("You are not the selected worker for this job.");
  }
  if (!["held", "confirm_pending", "in_progress"].includes(currentJob.status)) {
    throw new Error("This job cannot be left from its current state.");
  }

  const { data: result, error } = await supabase.rpc("withdraw_worker_from_job", { p_job_id: id });
  if (error) throw error;
  if (result !== "reopened") {
    throw new Error("The job was not reopened after leaving. This may be a database/RLS issue.");
  }
}

export async function leaveAcceptedJob(id: string, workerId: string) {
  await withdrawFromJob(id, workerId);
  const { data, error: reloadError } = await supabase
    .from("jobs")
    .select(JOB_DETAIL_FIELDS)
    .eq("id", id)
    .maybeSingle();

  if (reloadError) throw reloadError;
  if (!data) throw new Error("The job was reopened, but could not be reloaded.");
  return data;
}

export async function proposeJobStartTime(id: string, startTime: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data, error } = await supabase
    .from("jobs")
    .update({ status: "confirm_pending", preferred_start_at: startTime, agreed_start_at: null })
    .eq("id", id)
    .eq("poster_id", user.id)
    .in("status", ["held", "confirm_pending"])
    .select("id,status,preferred_start_at,agreed_start_at")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("No job was updated. This may be a permissions/RLS issue.");
  return data;
}

export async function confirmJobStartTime(id: string, workerId: string, commitment?: CommitmentSnapshotInput) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.id !== workerId) throw new Error("Not signed in as the selected worker.");

  const { data: job, error } = await supabase
    .from("jobs")
    .select("id,status,accepted_worker_id")
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!job || job.accepted_worker_id !== workerId || job.status !== "confirm_pending") {
    throw new Error("This start time cannot be confirmed from the current job state.");
  }

  const { data, error: rpcError } = commitment
    ? await supabase.rpc("confirm_job_start_time_with_commitment", {
        p_job_id: id,
        p_commitment_window_starts_at: commitment.windowStartsAt,
        p_commitment_travel_minutes_max: commitment.travelMinutesMax,
        p_commitment_worker_outcode: commitment.workerOutcode,
        p_commitment_job_outcode: commitment.jobOutcode,
        p_commitment_transport_mode: commitment.transportMode,
        p_commitment_estimate_version: commitment.estimateVersion,
      })
    : await supabase.rpc("confirm_job_start_time", { p_job_id: id });
  if (rpcError) throw rpcError;
  const confirmed = Array.isArray(data) ? data[0] : data;
  if (!confirmed || confirmed.status !== "in_progress") {
    throw new Error("Start time confirmation was not applied. This may be a database/RLS issue.");
  }
  return confirmed;
}

export async function completeJob(id: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data: currentJob, error: currentJobError } = await supabase
    .from("jobs")
    .select("id,poster_id,status,accepted_worker_id")
    .eq("id", id)
    .maybeSingle();

  if (currentJobError) throw currentJobError;
  if (!currentJob) throw new Error("Job not found.");
  if (currentJob.status !== "in_progress") {
    throw new Error("This job can only be completed once it is in progress.");
  }

  if (currentJob.accepted_worker_id !== user.id) {
    throw new Error("Only the selected worker can complete this job.");
  }

  const { data, error } = await supabase.rpc("complete_job_as_worker", { p_job_id: id });
  if (error) throw error;
  const completed = Array.isArray(data) ? data[0] : data;
  if (!completed || completed.status !== "completed") {
    throw new Error("Job completion was not confirmed. This may be a database/RLS issue.");
  }
  return completed as Job;
}

export async function getMyPostedJobs(): Promise<Job[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data, error } = await supabase
    .from("jobs")
    .select(JOB_DETAIL_FIELDS)
    .eq("poster_id", user.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as Job[];
}

export async function clearOldPostedJobs() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");

  const { data, error } = await supabase.rpc("archive_old_posted_jobs");

  if (error) throw error;
  return Number(data ?? 0);
}
