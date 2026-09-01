import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { cancelJob, clearOldPostedJobs, completeJob, getMyPostedJobs, leaveAcceptedJob, removeJob } from "../../lib/jobs";
import { getApplicationCountsForJobs, getMyApplications, withdrawApplication } from "../../lib/applications";
import { createOrOpenConversation } from "../../lib/messaging";
import { supabase } from "../../lib/supabase";
import type { Job, Application } from "../../lib/types";
import StatusChip from "../../components/jobs/StatusChip";
import { EmptyState, FeedbackNotice, LoadingState, SignInRequired } from "../../components/ui/Premium";
import { confirmAction } from "../../lib/confirmAction";
import { useTheme } from "../../components/ui/ThemeProvider";
import type { Theme } from "../../components/ui/theme";
import { BotanicalArtwork } from "../../components/ui/BrandedBackground";

function toStatusLabel(status: Job["status"] | Application["status"]) {
  switch (status) {
    case "open": return "Open";
    case "held": return "Held";
    case "confirm_pending": return "Confirm pending";
    case "in_progress": return "In progress";
    case "completed": return "Completed";
    case "cancelled": return "Cancelled";
    case "applied": return "Applied";
    case "rejected": return "Rejected";
    case "selected": return "Selected";
    case "withdrawn": return "Withdrawn";
    default: return "Open";
  }
}

function formatStartTime(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getSelectedJobDetails(job: any) {
  if (!job) return ["Selected job details unavailable."];
  if (job.status === "confirm_pending") {
    return [
      `Start time proposed: ${formatStartTime(job.preferred_start_at || job.agreed_start_at) || "waiting for details"}.`,
      "Confirm from the job detail page when it works for you.",
    ];
  }
  if (job.status === "in_progress") {
    return [`Confirmed start: ${formatStartTime(job.agreed_start_at || job.preferred_start_at) || "agreed with poster"}.`];
  }
  if (job.status === "held") {
    return ["You have been selected. Open chat to agree the details and wait for the poster to propose a start time."];
  }
  if (job.status === "completed" || job.status === "cancelled") {
    return ["Historical job. Messages are kept read-only for your records."];
  }
  return ["Open the job for the latest status."];
}

function JobRow({
  title,
  budget,
  status,
  jobId,
  isPosted,
  applicants = 0,
  rawStatus,
  busy,
  onCancel,
  onRemove,
  onWithdraw,
  onLeave,
  onOpenChat,
  onComplete,
  detailLines = [],
  historical = false,
}: {
  title: string;
  budget: string;
  status: string;
  jobId: string;
  isPosted: boolean;
  applicants?: number;
  rawStatus?: string;
  busy?: boolean;
  onCancel?: () => void;
  onRemove?: () => void;
  onWithdraw?: () => void;
  onLeave?: () => void;
  onOpenChat?: () => void;
  onComplete?: () => void;
  detailLines?: string[];
  historical?: boolean;
}) {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const canCancel = isPosted && ["open", "held", "confirm_pending", "in_progress"].includes(rawStatus || "");
  const canRemove = isPosted && ["open", "cancelled", "completed"].includes(rawStatus || "");
  return (
    <View style={styles.card}>
      <View style={styles.rowTop}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardBudget}>{budget}</Text>
      </View>
      <StatusChip label={status as any} />
      {isPosted ? <Text style={styles.applicantText}>{applicants} applicant{applicants === 1 ? "" : "s"}</Text> : null}
      <Text style={styles.statusHelp}>
        {historical
          ? "Historical record. Open the job for details."
          : status === "Open"
            ? "Open jobs can be edited or cancelled before a helper is selected."
            : "Open the job for next safe action."}
      </Text>
      {detailLines.map((line) => (
        <Text key={line} style={styles.detailLine}>{line}</Text>
      ))}
      <Pressable style={styles.actionButton} onPress={() => router.push(`/app/job/${jobId}`)}>
        <Text style={styles.actionButtonText}>{isPosted ? "Manage job" : "View details"}</Text>
      </Pressable>
      {onOpenChat ? (
        <Pressable style={styles.actionButton} onPress={onOpenChat} disabled={busy}>
          <Text style={styles.actionButtonText}>{busy ? "Opening..." : "Open chat"}</Text>
        </Pressable>
      ) : null}
      {onComplete ? (
        <Pressable style={styles.actionButton} onPress={onComplete} disabled={busy}>
          <Text style={styles.actionButtonText}>{busy ? "Processing..." : "Complete job"}</Text>
        </Pressable>
      ) : null}
      {canCancel ? (
        <Pressable style={styles.cancelButton} onPress={onCancel} disabled={busy}>
          <Text style={styles.cancelButtonText}>{busy ? "Processing..." : "Cancel job"}</Text>
        </Pressable>
      ) : null}
      {canRemove ? (
        <Pressable style={styles.removeButton} onPress={onRemove} disabled={busy}>
          <Text style={styles.removeButtonText}>{busy ? "Processing..." : "Remove from list"}</Text>
        </Pressable>
      ) : null}
      {onWithdraw ? (
        <Pressable style={styles.removeButton} onPress={onWithdraw} disabled={busy}>
          <Text style={styles.removeButtonText}>{busy ? "Processing..." : "Withdraw application"}</Text>
        </Pressable>
      ) : null}
      {onLeave ? (
        <Pressable style={styles.cancelButton} onPress={onLeave} disabled={busy}>
          <Text style={styles.cancelButtonText}>{busy ? "Processing..." : "Leave job"}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function MyJobsScreen() {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [postedJobs, setPostedJobs] = useState<Job[]>([]);
  const [appliedJobs, setAppliedJobs] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [applicationCounts, setApplicationCounts] = useState<Record<string, number>>({});
  const [clearingOld, setClearingOld] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const activePostedJobs = postedJobs.filter((job) => !["completed", "cancelled"].includes(job.status));
  const appliedActiveJobs = appliedJobs.filter((app) => {
    const job = (app as any).job;
    return app.status === "applied" && job?.status === "open" && !job?.accepted_worker_id;
  });
  const selectedActiveJobs = appliedJobs.filter((app) => {
    const job = (app as any).job;
    return job?.accepted_worker_id === currentUserId && !["completed", "cancelled"].includes(job?.status);
  });
  const oldPostedJobs = postedJobs.filter((job) => ["completed", "cancelled"].includes(job.status));
  const oldAppliedJobs = appliedJobs.filter((app) => {
    const job = (app as any).job;
    return ["completed", "cancelled"].includes(job?.status) || ["withdrawn", "rejected"].includes(app.status) || (app.status === "applied" && job?.status && job.status !== "open");
  });
  const pendingApplicantCount = activePostedJobs
    .filter((job) => job.status === "open")
    .reduce((total, job) => total + (applicationCounts[job.id] || 0), 0);
  const selectedForWorkCount = appliedJobs.filter((app) => {
    const job = (app as any).job;
    return job?.accepted_worker_id === currentUserId && job?.status === "held";
  }).length;
  const startConfirmCount = appliedJobs.filter((app) => {
    const job = (app as any).job;
    return job?.accepted_worker_id === currentUserId && job?.status === "confirm_pending";
  }).length;
  const hasNeedsAttention = pendingApplicantCount > 0 || selectedForWorkCount > 0 || startConfirmCount > 0;

  const jobsRequestIdRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      jobsRequestIdRef.current++;
    };
  }, []);

  const loadJobs = useCallback(async (showSpinner = true) => {
    if (!mountedRef.current) return;
    const requestId = ++jobsRequestIdRef.current;
    const isCurrentRequest = () => mountedRef.current && jobsRequestIdRef.current === requestId;
    try {
      if (showSpinner) setLoading(true);
      setErrorText(null);
      const { data: { user } } = await supabase.auth.getUser();
      if (!isCurrentRequest()) return;
      if (!user) {
        setCurrentUserId(null);
        setPostedJobs([]);
        setAppliedJobs([]);
        setApplicationCounts({});
        return;
      }
      setCurrentUserId(user.id);
      const [posted, applied] = await Promise.all([
        getMyPostedJobs(),
        getMyApplications(),
      ]);
      if (!isCurrentRequest()) return;
      const counts = await getApplicationCountsForJobs(posted.map((job) => job.id)).catch(() => ({}));
      if (!isCurrentRequest()) return;
      setPostedJobs(posted);
      setAppliedJobs(applied);
      setApplicationCounts(counts);
    } catch (err: any) {
      if (!isCurrentRequest()) return;
      setErrorText(err?.message || "Could not load your jobs.");
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJobs();
    return () => { jobsRequestIdRef.current++; };
  }, [loadJobs]);

  useFocusEffect(
    useCallback(() => {
      setActionMessage(null);
      loadJobs(false);
      return () => { jobsRequestIdRef.current++; };
    }, [loadJobs])
  );

  function handleClearOldJobs() {
    confirmAction({
      title: "Clear old posted jobs?",
      message: "Only completed and cancelled posted jobs will be hidden. Active jobs will stay visible.",
      confirmText: "Clear",
      onConfirm: async () => {
        try {
          setClearingOld(true);
          const cleared = await clearOldPostedJobs();
          await loadJobs(false);
          if (!mountedRef.current) return;
          if (cleared === 0) {
            setActionMessage({ type: "error", text: "No old posted jobs to clear." });
            Alert.alert("No old posted jobs to clear", "No old posted jobs to clear.");
            return;
          }
          const message = cleared === 1 ? "1 old posted job cleared" : `${cleared} old posted jobs cleared`;
          setActionMessage({ type: "success", text: message });
          Alert.alert("Old posted jobs cleared", message);
        } catch (err: any) {
          console.log("Could not clear old posted jobs", err);
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not clear old posted jobs", message);
        } finally {
          if (mountedRef.current) setClearingOld(false);
        }
      },
    });
  }

  function handleCancelPostedJob(job: Job) {
    confirmAction({
      title: "Cancel this job?",
      message: "This marks the job cancelled and closes applications. You can reopen it from the job detail page.",
      confirmText: "Cancel job",
      cancelText: "Keep job",
      destructive: true,
      onConfirm: async () => {
        try {
          setBusyJobId(job.id);
          await cancelJob(job.id, "Cancelled by poster");
          await loadJobs(false);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "Job cancelled." });
          Alert.alert("Job cancelled", "This job is now cancelled.");
        } catch (err: any) {
          console.log("Could not cancel job from My Jobs", err);
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not cancel job", message);
        } finally {
          if (mountedRef.current) setBusyJobId(null);
        }
      },
    });
  }

  function handleRemovePostedJob(job: Job) {
    confirmAction({
      title: "Remove this job?",
      message: "Only open, completed, or cancelled jobs can be removed from your list. Active selected jobs should be cancelled first.",
      confirmText: "Remove",
      cancelText: "Keep job",
      destructive: true,
      onConfirm: async () => {
        try {
          setBusyJobId(job.id);
          await removeJob(job.id);
          await loadJobs(false);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "Job removed from your list." });
          Alert.alert("Job removed", "This job has been hidden from your list.");
        } catch (err: any) {
          console.log("Could not remove job from My Jobs", err);
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not remove job", message);
        } finally {
          if (mountedRef.current) setBusyJobId(null);
        }
      },
    });
  }

  function handleWithdrawApplication(app: Application) {
    confirmAction({
      title: "Withdraw application?",
      message: "This cancels your active application for this job.",
      confirmText: "Withdraw",
      cancelText: "Keep application",
      onConfirm: async () => {
        try {
          setBusyJobId(app.job_id);
          await withdrawApplication(app.job_id);
          await loadJobs(false);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "Application withdrawn." });
          Alert.alert("Application withdrawn", "Your application has been cancelled.");
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not withdraw", message);
        } finally {
          if (mountedRef.current) setBusyJobId(null);
        }
      },
    });
  }

  function handleLeaveSelectedJob(app: Application) {
    if (!currentUserId) {
      setActionMessage({ type: "error", text: "You need to be signed in to leave this job." });
      return;
    }
    confirmAction({
      title: "Leave this job?",
      message: "Leaving before completion returns the job to open.",
      confirmText: "Leave",
      cancelText: "Stay",
      destructive: true,
      onConfirm: async () => {
        try {
          setBusyJobId(app.job_id);
          await leaveAcceptedJob(app.job_id, currentUserId);
          await loadJobs(false);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "You left the job and it has been reopened." });
          Alert.alert("Left job", "The job has been reopened.");
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not leave", message);
        } finally {
          if (mountedRef.current) setBusyJobId(null);
        }
      },
    });
  }

  async function handleOpenChat(app: Application) {
    const job = (app as any).job;
    if (!currentUserId || !job?.id || !job?.poster_id || !job?.accepted_worker_id) {
      setActionMessage({ type: "error", text: "Could not open chat because this selected job is missing conversation details." });
      return;
    }
    try {
      setBusyJobId(app.job_id);
      const conversation = await createOrOpenConversation(job.id, job.poster_id, job.accepted_worker_id);
      if (!mountedRef.current) return;
      router.push(`/app/messages/${conversation.id}`);
    } catch (err: any) {
      if (!mountedRef.current) return;
      const message = err?.message || "Could not open chat.";
      setActionMessage({ type: "error", text: message });
      Alert.alert("Could not open chat", message);
    } finally {
      if (mountedRef.current) setBusyJobId(null);
    }
  }

  async function handleOpenPostedChat(job: Job) {
    if (!job.id || !job.poster_id || !job.accepted_worker_id) {
      setActionMessage({ type: "error", text: "Could not open chat because this job has no selected worker." });
      return;
    }
    try {
      setBusyJobId(job.id);
      const conversation = await createOrOpenConversation(job.id, job.poster_id, job.accepted_worker_id);
      if (!mountedRef.current) return;
      router.push(`/app/messages/${conversation.id}`);
    } catch (err: any) {
      if (!mountedRef.current) return;
      const message = err?.message || "Could not open chat.";
      setActionMessage({ type: "error", text: message });
      Alert.alert("Could not open chat", message);
    } finally {
      if (mountedRef.current) setBusyJobId(null);
    }
  }

  function handleCompleteActiveJob(job: Job) {
    confirmAction({
      title: "Complete this job?",
      message: "This marks the job completed and moves it out of active jobs.",
      confirmText: "Complete",
      cancelText: "Keep active",
      onConfirm: async () => {
        try {
          setBusyJobId(job.id);
          await completeJob(job.id);
          await loadJobs(false);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "Job completed." });
          Alert.alert("Job completed", "This job has moved to completed/cancelled history.");
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Could not complete this job.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not complete job", message);
        } finally {
          if (mountedRef.current) setBusyJobId(null);
        }
      },
    });
  }

  if (loading) {
    return <LoadingState text="Loading jobs..." fullScreen />;
  }

  if (!currentUserId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <SignInRequired title="Sign in to view your jobs" text="My Jobs shows jobs you posted, applied for, and selected work. Sign in to see your dashboard." />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <BotanicalArtwork variant="leftEdge" />
      <Text style={styles.title}>My Jobs</Text>
      <Text style={styles.subtitle}>Track posted jobs and jobs you have applied for with clear status labels.</Text>
      <FeedbackNotice type="info" text="This is your FEN activity: posted jobs, applications, selected work, and history." />
      <Pressable style={styles.clearButton} onPress={handleClearOldJobs} disabled={clearingOld}>
        <Text style={styles.clearButtonText}>{clearingOld ? "Clearing..." : "Clear old posted jobs"}</Text>
      </Pressable>

      {errorText ? (
        <FeedbackNotice type="error" text={errorText} />
      ) : null}

      {actionMessage ? (
        <FeedbackNotice type={actionMessage.type} text={actionMessage.text} />
      ) : null}

      {hasNeedsAttention ? (
        <View style={styles.attentionBox}>
          <Text style={styles.attentionTitle}>Needs attention</Text>
          {pendingApplicantCount > 0 ? (
            <View style={styles.attentionRow}>
              <Text style={styles.attentionLabel}>Applicants</Text>
              <Text style={styles.attentionText}>
                {pendingApplicantCount} waiting on your open posted jobs.
              </Text>
            </View>
          ) : null}
          {selectedForWorkCount > 0 ? (
            <View style={styles.attentionRow}>
              <Text style={styles.attentionLabel}>Selected</Text>
              <Text style={styles.attentionText}>
                You have been selected for {selectedForWorkCount} job{selectedForWorkCount === 1 ? "" : "s"}.
              </Text>
            </View>
          ) : null}
          {startConfirmCount > 0 ? (
            <View style={styles.attentionRow}>
              <Text style={styles.attentionLabel}>Confirm time</Text>
              <Text style={styles.attentionText}>
                {startConfirmCount} start time confirmation{startConfirmCount === 1 ? "" : "s"} needed.
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <Text style={styles.sectionTitle}>Posted by me</Text>
      <View style={styles.group}>
        {activePostedJobs.length === 0 ? (
          <EmptyState
            title="You haven't posted any jobs yet"
            text="Need help with something? Create a FEN job and people nearby can apply."
          />
        ) : (
          activePostedJobs.map((job) => (
            <JobRow
              key={job.id}
              title={job.title}
              budget={`£${job.budget_gbp}`}
              status={toStatusLabel(job.status)}
              jobId={job.id}
              isPosted
              applicants={applicationCounts[job.id] || 0}
              rawStatus={job.status}
              busy={busyJobId === job.id}
              onCancel={() => handleCancelPostedJob(job)}
              onRemove={() => handleRemovePostedJob(job)}
              onOpenChat={job.accepted_worker_id ? () => handleOpenPostedChat(job) : undefined}
              onComplete={job.status === "in_progress" ? () => handleCompleteActiveJob(job) : undefined}
            />
          ))
        )}
      </View>

      <Text style={styles.sectionTitle}>Applied for</Text>
      <View style={styles.group}>
        {appliedActiveJobs.length === 0 ? (
          <EmptyState
            title="You haven't applied for a job yet"
            text="Browse local FEN jobs and apply when a task is a good fit."
          />
        ) : (
          appliedActiveJobs.map((app) => {
            const job = (app as any).job;
            return (
              <JobRow
                key={app.id}
                title={job?.title || "Unknown job"}
                budget={job?.budget_gbp ? `£${job.budget_gbp}` : "—"}
                status={toStatusLabel(app.status)}
                jobId={app.job_id}
                isPosted={false}
                busy={busyJobId === app.job_id}
                onWithdraw={() => handleWithdrawApplication(app)}
              />
            );
          })
        )}
      </View>

      <Text style={styles.sectionTitle}>Selected / active</Text>
      <View style={styles.group}>
        {selectedActiveJobs.length === 0 ? (
          <EmptyState
            title="No active FEN work yet"
            text="Selected jobs appear here after a poster chooses you."
          />
        ) : (
          selectedActiveJobs.map((app) => {
            const job = (app as any).job;
            return (
              <JobRow
                key={`selected-${app.id}`}
                title={job?.title || "Unknown job"}
                budget={job?.budget_gbp ? `£${job.budget_gbp}` : "—"}
                status={toStatusLabel(job?.status || app.status)}
                jobId={app.job_id}
                isPosted={false}
                busy={busyJobId === app.job_id}
                detailLines={getSelectedJobDetails(job)}
                onOpenChat={() => handleOpenChat(app)}
                onLeave={job?.status !== "completed" && job?.status !== "cancelled" ? () => handleLeaveSelectedJob(app) : undefined}
              />
            );
          })
        )}
      </View>

      <Text style={styles.sectionTitle}>Completed / cancelled / inactive</Text>
      <View style={styles.group}>
        {oldPostedJobs.length === 0 && oldAppliedJobs.length === 0 ? (
          <EmptyState
            title="No job history yet"
            text="Completed, cancelled, and inactive FEN jobs will appear here."
          />
        ) : (
          <>
            {oldPostedJobs.map((job) => (
              <JobRow
                key={`old-${job.id}`}
                title={job.title}
                budget={`£${job.budget_gbp}`}
                status={toStatusLabel(job.status)}
                jobId={job.id}
                isPosted
                applicants={applicationCounts[job.id] || 0}
                rawStatus={job.status}
                busy={busyJobId === job.id}
                historical
                onRemove={() => handleRemovePostedJob(job)}
              />
            ))}
            {oldAppliedJobs.map((app) => {
              const job = (app as any).job;
              return (
                <JobRow
                  key={`old-app-${app.id}`}
                  title={job?.title || "Unknown job"}
                  budget={job?.budget_gbp ? `£${job.budget_gbp}` : "-"}
                  status={toStatusLabel(job?.status || app.status)}
                  jobId={app.job_id}
                  isPosted={false}
                  busy={busyJobId === app.job_id}
                  detailLines={getSelectedJobDetails(job)}
                  historical
                />
              );
            })}
          </>
        )}
      </View>
    </ScrollView>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "transparent",
  },
  content: {
    padding: 20,
    paddingBottom: 110,
    gap: 14,
    width: "100%",
    maxWidth: 820,
    alignSelf: "center",
  },
  title: {
    color: theme.colors.text,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "800",
    marginTop: 8,
  },
  subtitle: {
    color: theme.colors.muted,
    fontSize: 16,
    lineHeight: 23,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontSize: 20,
    fontWeight: "800",
    marginTop: 8,
  },
  group: {
    gap: 12,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  rowTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 12,
  },
  cardTitle: {
    flex: 1,
    minWidth: 180,
    color: theme.colors.text,
    fontSize: 17,
    fontWeight: "800",
  },
  cardBudget: {
    color: theme.colors.accent,
    fontSize: 17,
    fontWeight: "800",
    flexShrink: 0,
  },
  applicantText: {
    color: theme.colors.accent,
    fontSize: 13,
    fontWeight: "800",
  },
  statusHelp: {
    color: theme.colors.subtle,
    fontSize: 13,
    lineHeight: 18,
  },
  detailLine: {
    color: theme.colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  actionButton: {
    backgroundColor: theme.colors.accentSoft,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  actionButtonText: {
    color: theme.colors.text,
    textAlign: "center",
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "800",
  },
  cancelButton: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.danger,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  cancelButtonText: {
    color: theme.colors.dangerText,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  removeButton: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  removeButtonText: {
    color: theme.colors.muted,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  clearButton: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  clearButtonText: {
    color: theme.colors.muted,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "800",
  },
  centered: {
    flex: 1,
    backgroundColor: theme.colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    color: theme.colors.muted,
    fontSize: 15,
    marginTop: 12,
  },
  errorBox: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.danger,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  errorText: {
    color: theme.colors.dangerText,
    fontSize: 14,
    lineHeight: 20,
  },
  successBox: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.success,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  successText: {
    color: theme.colors.successText,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  attentionBox: {
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  attentionTitle: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: "800",
  },
  attentionRow: {
    gap: 4,
  },
  attentionLabel: {
    alignSelf: "flex-start",
    backgroundColor: theme.colors.accentSoft,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 999,
    color: theme.colors.text,
    fontSize: 12,
    fontWeight: "800",
    overflow: "hidden",
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  attentionText: {
    color: theme.colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  emptyText: {
    color: theme.colors.muted,
    fontSize: 14,
    fontStyle: "italic",
  },
  });
}
