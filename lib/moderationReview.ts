import { supabase } from "./supabase";

export type ModerationReport = {
  id: string; job_id: string | null; target_user_id: string | null;
  reason: string; details: string | null; status: string; created_at: string;
  job_title: string | null; target_name: string | null;
};
export type ModerationActivity = { id: string; action: string; note: string; created_at: string };
export const MODERATION_ACTIONS = [
  { value: "review", label: "Mark for review" },
  { value: "dismiss", label: "Close with no new action" },
  { value: "restrict_account", label: "Restrict reported account" },
  { value: "restore_account", label: "Restore reported account" },
  { value: "hide_job", label: "Remove and cancel job" },
  { value: "restore_job", label: "Reopen job without an assignment" },
  { value: "record_appeal", label: "Record received appeal" },
] as const;
export type ModerationAction = typeof MODERATION_ACTIONS[number]["value"];

export async function canModerate() {
  const { data, error } = await supabase.rpc("can_moderate");
  if (error) throw error;
  return data === true;
}
export async function getModerationQueue(): Promise<ModerationReport[]> {
  const { data, error } = await supabase.rpc("moderation_queue");
  if (error) throw error;
  return data ?? [];
}
export async function getModerationActivity(reportId: string): Promise<ModerationActivity[]> {
  const { data, error } = await supabase.rpc("moderation_activity", { p_report_id: reportId });
  if (error) throw error;
  return data ?? [];
}
export async function reviewReport(reportId: string, action: ModerationAction, note: string) {
  if (!MODERATION_ACTIONS.some(option => option.value === action)) throw new Error("Choose a review action.");
  if (note.trim().length < 10 || note.trim().length > 2000) throw new Error("Add a safe reason between 10 and 2,000 characters.");
  const { data, error } = await supabase.rpc("moderate_report", { p_report_id: reportId, p_action: action, p_note: note.trim() });
  if (error) throw error;
  if (typeof data !== "string" || !data) throw new Error("The moderation action was not confirmed.");
  return data;
}
