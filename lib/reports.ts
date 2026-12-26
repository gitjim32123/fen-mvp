import { supabase } from "./supabase";

export const REPORT_REASONS = [
  "Safety / unsafe task",
  "Harassment / threats",
  "Scam / payment concern",
  "Suspected underage use / exploitation",
  "Privacy / personal information",
  "Illegal content",
  "Business advertising",
  "Spam / repeated posts",
  "Misleading or false information",
  "Inappropriate content",
  "Other",
];

export async function submitReport({
  jobId,
  reporterId,
  reason,
  details,
  reportedUserId,
}: {
  jobId: string;
  reporterId: string;
  reason: string;
  details?: string;
  reportedUserId?: string;
}) {
  if (!REPORT_REASONS.includes(reason)) throw new Error("Choose a report reason.");
  if ((details?.length ?? 0) > 2200) throw new Error("Keep report details under 2,000 characters plus the reference.");
  const { error } = await supabase
    .from("reports")
    .insert([{ job_id: jobId, reporter_id: reporterId, reported_user_id: reportedUserId || null, reason, details: details || null }]);

  if (error) throw error;
}

export async function hasReported(jobId: string, reporterId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("reports")
    .select("id")
    .eq("job_id", jobId)
    .eq("reporter_id", reporterId)
    .limit(1);

  if (error) throw error;
  return !!data?.length;
}

export async function getReportCount(jobId: string): Promise<number> {
  const { count, error } = await supabase
    .from("reports")
    .select("id", { count: "exact" })
    .eq("job_id", jobId);

  if (error) throw error;
  return count ?? 0;
}
