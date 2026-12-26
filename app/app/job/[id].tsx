import ReportForm from "../../../components/legal/ReportForm";
import { MapDataAttribution } from "../../../components/jobs/MapDataAttribution";
import { startFocusedRefresh } from "../../../lib/focusedRefresh";
import { budgetHint, parseBudget } from "../../../lib/budget";
import { hasPrivateDetails, privacyHint } from "../../../lib/jobDraft";
import { checkJobSafety, scoreBusinessAdRisk } from "../../../lib/moderation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  cancelJob,
  completeJob,
  confirmJobStartTime,
  type CommitmentSnapshotInput,
  getJob,
  leaveAcceptedJob,
  proposeJobStartTime,
  removeJob,
  reopenJob,
  updateJobDetails,
} from "../../../lib/jobs";
import {
  applyToJob,
  getApplicationsForJob,
  getMyApplicationForJob,
  selectWorker,
  withdrawApplication,
} from "../../../lib/applications";
import { getProfile } from "../../../lib/auth";
import {
  calculateCommitmentWindowStart,
  COMMITMENT_ESTIMATE_VERSION,
  estimateMiles,
  formatDistanceRange,
  formatTravelTimeRange,
  geocodePostcodeArea,
  getTravelMinutesRange,
  getTravelEstimateUnavailableText,
} from "../../../lib/geocoding";
import { createOrOpenConversation } from "../../../lib/messaging";
import { submitReport } from "../../../lib/reports";
import { supabase } from "../../../lib/supabase";
import { getProfileTravelArea } from "../../../lib/profiles";
import type { Application, Job } from "../../../lib/types";
import { EmptyState, FeedbackNotice, LoadingState, SignInRequired } from "../../../components/ui/Premium";
import RouteQuotes from "../../../components/jobs/RouteQuotes";
import ProfitabilityCard from "../../../components/jobs/ProfitabilityCard";
import RecommendedOptionCard from "../../../components/jobs/RecommendedOptionCard";
import { useTheme } from "../../../components/ui/ThemeProvider";
import type { Theme } from "../../../components/ui/theme";
import { BrandedScene } from "../../../components/ui/BrandedBackground";
import { normalizeCategory } from "../../../lib/categories";
import { confirmAction } from "../../../lib/confirmAction";
import { formatPostcodeAreaLabel, isValidPostcodeDistrict, normalizePostcodeDistrict } from "../../../lib/postcodeDistricts";
import { isRouteQuotesEnabled } from "../../../lib/routeQuotes";
import { isJobMatchingEnabled } from "../../../lib/jobMatching";
import { getJobPhotos, type JobPhotoWithUrl } from "../../../lib/jobPhotos";

function toStatusLabel(status?: string) {
  switch (status) {
    case "open":
      return "Open";
    case "held":
      return "Held";
    case "confirm_pending":
      return "Confirm pending";
    case "in_progress":
      return "In progress";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    default:
      return "Open";
  }
}

function formatBudget(value?: number | string) {
  if (typeof value === "number") return `£${value}`;
  if (typeof value === "string" && value.trim()) return `£${value}`;
  return "Budget not set";
}

function formatAppliedAt(value?: string) {
  if (!value) return "Recently";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return date.toLocaleDateString();
}

function formatStartTime(value?: string) {
  if (!value) return "Not agreed yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getApplyErrorMessage(error: any) {
  const message = String(error?.message || "");
  if (error?.code === "23505" || message.toLowerCase().includes("duplicate")) {
    return "You've already applied for this job.";
  }
  if (message.toLowerCase().includes("limit") || message.toLowerCase().includes("unavailable")) {
    return "This job is no longer available for applications.";
  }
  return message || "Something went wrong.";
}

function getStatusHelp(status?: string) {
  switch (status) {
    case "open":
      return "Open for applications.";
    case "held":
      return "A helper has been selected and messages are open.";
    case "confirm_pending":
      return "A start time has been proposed and is waiting for worker confirmation.";
    case "in_progress":
      return "The agreed work is in progress.";
    case "completed":
      return "This job has been completed.";
    case "cancelled":
      return "This job has been cancelled and applications are closed.";
    default:
      return "Open for applications.";
  }
}

const DATE_CHIPS = [
  { label: "Today", offset: 0 },
  { label: "Tomorrow", offset: 1 },
  { label: "In 2 days", offset: 2 },
];

const TIME_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const minutes = 8 * 60 + index * 15;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
});

function buildStartTime(offset: number, time: string) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const [hour, minute] = time.split(":").map(Number);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function normalizeId(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function sameId(left: unknown, right: unknown) {
  const leftId = normalizeId(left);
  const rightId = normalizeId(right);
  return !!leftId && !!rightId && leftId === rightId;
}

function hasCompleteCommitmentSnapshot(job: Job) {
  const windowStart = job.commitment_window_starts_at ? new Date(job.commitment_window_starts_at) : null;
  const travelMax = job.commitment_travel_minutes_max;
  return (
    !!windowStart &&
    !Number.isNaN(windowStart.getTime()) &&
    typeof travelMax === "number" &&
    Number.isFinite(travelMax) &&
    travelMax > 0 &&
    !!normalizePostcodeDistrict(job.commitment_worker_outcode) &&
    !!normalizePostcodeDistrict(job.commitment_job_outcode) &&
    !!String(job.commitment_transport_mode || "").trim() &&
    !!String(job.commitment_estimate_version || "").trim()
  );
}

function hasPartialCommitmentSnapshot(job: Job) {
  return !!(
    job.commitment_window_starts_at ||
    job.commitment_travel_minutes_max != null ||
    job.commitment_worker_outcode ||
    job.commitment_job_outcode ||
    job.commitment_transport_mode ||
    job.commitment_estimate_version
  );
}

export default function JobDetailScreen() {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const jobId = useMemo(() => {
    if (Array.isArray(params.id)) return params.id[0];
    return params.id;
  }, [params.id]);

  const [job, setJob] = useState<Job | null>(null);
  const [jobPhotos, setJobPhotos] = useState<JobPhotoWithUrl[]>([]);
  const [selectedPhotoUrl, setSelectedPhotoUrl] = useState<string | null>(null);
  const jobLoadRequestIdRef = useRef(0);
  const photoLoadRequestIdRef = useRef(0);
  const mountedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [applications, setApplications] = useState<any[]>([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [acceptingWorkerId, setAcceptingWorkerId] = useState<string | null>(null);
  const [showApplications, setShowApplications] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [startTime, setStartTime] = useState("");
  const [startDateOffset, setStartDateOffset] = useState(0);
  const [startClockTime, setStartClockTime] = useState("18:00");
  const [updatingStartTime, setUpdatingStartTime] = useState(false);
  const [completingJob, setCompletingJob] = useState(false);
  const [applicationsError, setApplicationsError] = useState<string | null>(null);
  const [showEditJob, setShowEditJob] = useState(false);
  const [savingJob, setSavingJob] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editBudget, setEditBudget] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editPostcode, setEditPostcode] = useState("");
  const [myApplication, setMyApplication] = useState<Application | null>(null);
  const [applicationMessage, setApplicationMessage] = useState("");
  const [withdrawingApplication, setWithdrawingApplication] = useState(false);
  const [applyMessage, setApplyMessage] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [feedbackJobId, setFeedbackJobId] = useState<string | null>(null);
  const [travelEstimateText, setTravelEstimateText] = useState<string>(getTravelEstimateUnavailableText());
  const [commitmentWindow, setCommitmentWindow] = useState<{
    startsAt: Date | null;
    note: string;
  }>({
    startsAt: null,
    note: "Travel estimate unavailable, using a default commitment window.",
  });
  const [openingConversation, setOpeningConversation] = useState(false);
  const [reportingJob, setReportingJob] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      jobLoadRequestIdRef.current++;
      photoLoadRequestIdRef.current++;
    };
  }, []);

  const resetFeedback = useCallback(() => {
    setApplyMessage(null);
    setApplyError(null);
    setActionMessage(null);
    setFeedbackJobId(null);
    setApplicationsError(null);
    setShowApplications(false);
  }, []);

  const markFeedbackForCurrentJob = useCallback(() => {
    setFeedbackJobId(jobId || null);
    setApplyMessage(null);
    setApplyError(null);
    setActionMessage(null);
    setApplicationsError(null);
    setShowApplications(false);
  }, [jobId]);

  const loadJobState = useCallback(async (showSpinner = true, clearFeedback = false) => {
    if (!mountedRef.current) return;
    const requestId = ++jobLoadRequestIdRef.current;
    const isCurrentRequest = () => mountedRef.current && jobLoadRequestIdRef.current === requestId;
    if (!jobId) {
      setErrorText("Job not found.");
      setLoading(false);
      return;
    }

    try {
      if (showSpinner) setLoading(true);
      if (clearFeedback) resetFeedback();
      setErrorText(null);
      setTravelEstimateText(getTravelEstimateUnavailableText());
      setCommitmentWindow({
        startsAt: null,
        note: "Travel estimate unavailable, using a default commitment window.",
      });

      const data = await getJob(jobId);
      if (!isCurrentRequest()) return;

      setJob(data);
      setStartTime(data.agreed_start_at || data.preferred_start_at || "");
      // openEditJob owns the draft. Polling must not overwrite unsaved edits.

      const { data: { user } } = await supabase.auth.getUser();
      if (!isCurrentRequest()) return;
      const loadedUserId = normalizeId(user?.id);
      const loadedPosterId = normalizeId(data.poster_id);
      setCurrentUserId(loadedUserId || null);

      if (sameId(loadedUserId, loadedPosterId)) {
        const jobApplications = await getApplicationsForJob(jobId);
        if (!isCurrentRequest()) return;
        setApplications(jobApplications);
        setMyApplication(null);
      } else if (loadedUserId) {
        const application = await getMyApplicationForJob(jobId).catch(() => null);
        if (!isCurrentRequest()) return;
        setMyApplication(application);
        setApplications([]);
      } else {
        setMyApplication(null);
        setApplications([]);
      }

      const agreedStartTime = data.agreed_start_at || null;
      const acceptedWorkerId = normalizeId(data.accepted_worker_id);
      const safeJobPostcode = normalizePostcodeDistrict((data as any).postcode_district) || normalizePostcodeDistrict(data.postcode);
      if (agreedStartTime && hasCompleteCommitmentSnapshot(data)) {
        const storedWindowStart = new Date(data.commitment_window_starts_at as string);
        setCommitmentWindow({
          startsAt: storedWindowStart,
          note: "Based on the selected helper's approximate travel from their profile area when the time was confirmed. No live location or exact address is used.",
        });
      } else if (agreedStartTime && acceptedWorkerId && safeJobPostcode) {
        if (hasPartialCommitmentSnapshot(data)) {
          console.warn("Incomplete commitment snapshot found; using legacy fallback estimate.");
        }
        try {
          const workerProfile = await getProfileTravelArea(data.id);
          const [workerPoint, jobPoint] = await Promise.all([
            workerProfile.postcode ? geocodePostcodeArea(workerProfile.postcode) : Promise.resolve(null),
            geocodePostcodeArea(safeJobPostcode),
          ]);
          if (!isCurrentRequest()) return;
          if (workerPoint && jobPoint) {
            const miles = estimateMiles(workerPoint, jobPoint);
            const range = getTravelMinutesRange(miles, workerProfile.transport_mode);
            setCommitmentWindow({
              startsAt: calculateCommitmentWindowStart(agreedStartTime, range.maximum),
              note: "Based on the selected helper's approximate travel from their profile area. No live location or exact address is used.",
            });
          } else {
            setCommitmentWindow({
              startsAt: calculateCommitmentWindowStart(agreedStartTime),
              note: "Travel estimate unavailable, using a default commitment window.",
            });
          }
        } catch {
          if (!isCurrentRequest()) return;
          setCommitmentWindow({
            startsAt: calculateCommitmentWindowStart(agreedStartTime),
            note: "Travel estimate unavailable, using a default commitment window.",
          });
        }
      }

      if (loadedUserId && !sameId(loadedUserId, loadedPosterId)) {
        const profile = await getProfile().catch(() => null);
        const profilePostcode = profile?.postcode?.trim();
        if (safeJobPostcode) {
          const [profilePoint, toPoint] = await Promise.all([
            profilePostcode ? geocodePostcodeArea(profilePostcode) : Promise.resolve(null),
            geocodePostcodeArea(safeJobPostcode),
          ]).catch(() => [null, null, null]);
          const fromPoint = profilePoint;
          if (isCurrentRequest() && fromPoint && toPoint) {
            const miles = estimateMiles(fromPoint, toPoint);
            const mode = profile?.transport_mode || "unspecified";
            setTravelEstimateText(`${formatDistanceRange(miles)} from your profile area. ${formatTravelTimeRange(miles, mode)}. Based on postcode areas, not an exact route.`);
          }
        }
      }
    } catch (error: any) {
      if (!isCurrentRequest()) return;
      setErrorText(error?.message || "Could not load this job.");
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [jobId, resetFeedback]);

  useEffect(() => {
    const requestId = ++photoLoadRequestIdRef.current;
    setJobPhotos([]);
    setSelectedPhotoUrl(null);
    if (!jobId) return;

    getJobPhotos(jobId)
      .then((photos) => {
        if (photoLoadRequestIdRef.current === requestId) setJobPhotos(photos);
      })
      .catch((photoError) => {
        console.warn("Could not load job photos", photoError);
      });

    return () => {
      photoLoadRequestIdRef.current++;
    };
  }, [jobId]);

  useFocusEffect(
    useCallback(() => {
      const stop = startFocusedRefresh(initial => loadJobState(initial, initial), 6000);
      return () => {
        stop();
        jobLoadRequestIdRef.current++;
      };
    }, [loadJobState])
  );

  const areaText = formatPostcodeAreaLabel((job as any)?.postcode_district, job?.postcode);
  const activeApplications = applications.filter((application) => application.status === "applied");
  const currentUserKey = normalizeId(currentUserId);
  const posterId = normalizeId(job?.poster_id);
  const acceptedWorkerId = normalizeId(job?.accepted_worker_id);
  const isSignedIn = !!currentUserKey;
  const isPoster = sameId(currentUserKey, posterId);
  const isAcceptedWorker = sameId(currentUserKey, acceptedWorkerId);
  const isSelectedWorker = isAcceptedWorker;
  const hasSelectedWorker = !!acceptedWorkerId;
  const selectedApplication = applications.find((app) => sameId(app.worker_id, acceptedWorkerId));
  const selectedWorkerName =
    selectedApplication?.worker?.display_name ||
    (sameId(currentUserKey, acceptedWorkerId) ? "you" : "Selected helper");
  const hasApplied = myApplication?.status === "applied";
  const applicationWithdrawn = myApplication?.status === "withdrawn";
  const applicationsClosed = job?.status !== "open";
  const isCompletedJob = job?.status === "completed";
  const isCancelledJob = job?.status === "cancelled";
  const canProposeStartTime =
    isPoster &&
    hasSelectedWorker &&
    job?.status === "held";
  const canChangeStartTimeProposal =
    isPoster &&
    hasSelectedWorker &&
    job?.status === "confirm_pending";
  const canManageStartTime = canProposeStartTime || canChangeStartTimeProposal;
  const canConfirmStartTime =
    isAcceptedWorker &&
    job?.status === "confirm_pending" &&
    !!(job?.preferred_start_at || job?.agreed_start_at);
  const canEditJob = isPoster && job?.status === "open";
  const lifecycleHelp =
    job?.status === "confirm_pending"
      ? isAcceptedWorker
        ? "The poster proposed a start time. Confirm it when you're ready."
        : "Waiting for the selected worker to confirm the proposed start time."
      : job?.status === "in_progress"
        ? "This job has started."
        : getStatusHelp((job as any)?.status);
  const agreedStartTime = job?.agreed_start_at || null;
  const commitmentWindowText = agreedStartTime && commitmentWindow.startsAt
    ? `Commitment window starts around ${formatStartTime(commitmentWindow.startsAt.toISOString())}`
    : null;
  const startTimeActionLabel = canChangeStartTimeProposal ? "Change proposed time" : "Propose start time";
  const routeQuotesEnabled = isRouteQuotesEnabled();
  const jobMatchingEnabled = isJobMatchingEnabled();

  async function handleApply() {
    markFeedbackForCurrentJob();
    if (!currentUserId) {
      setApplyError("Sign in before applying for this job.");
      Alert.alert("Sign in required", "Sign in before applying for this job.");
      return;
    }
    if (!jobId) {
      setApplyError("Job not found.");
      return;
    }

      try {
        setApplying(true);
        setApplyError(null);
        setApplyMessage(null);
        const application = await applyToJob(jobId, applicationMessage.trim() || undefined);
        if (!mountedRef.current) return;
        setMyApplication(application);
        setApplicationMessage("");
        await loadJobState(false, true);
        if (!mountedRef.current) return;
        setApplyMessage("Applied. The poster can now review your application.");
        Alert.alert("Applied!", "The poster has been notified. They'll reach out if interested.");
    } catch (err: any) {
      if (!mountedRef.current) return;
      const message = getApplyErrorMessage(err);
      setApplyError(message);
      Alert.alert("Could not apply", message);
    } finally {
      if (mountedRef.current) setApplying(false);
    }
  }

  async function handleWithdrawApplication() {
    markFeedbackForCurrentJob();
    if (!currentUserId) {
      setApplyError("Sign in before withdrawing this application.");
      Alert.alert("Sign in required", "Sign in before withdrawing this application.");
      return;
    }
    if (!jobId || !hasApplied) {
      setApplyError("No active application was found to withdraw.");
      return;
    }
      try {
        setWithdrawingApplication(true);
        setApplyError(null);
        setApplyMessage(null);
        const application = await withdrawApplication(jobId);
        if (!mountedRef.current) return;
        setMyApplication(application);
        await loadJobState(false, true);
        if (!mountedRef.current) return;
        setApplyMessage("Application withdrawn.");
        setActionMessage({ type: "success", text: "Application withdrawn." });
      } catch (err: any) {
      if (!mountedRef.current) return;
      const message = err?.message || "Could not withdraw this application.";
      setApplyError(message);
      Alert.alert("Could not withdraw", message);
    } finally {
      if (mountedRef.current) setWithdrawingApplication(false);
    }
  }

  async function loadApplications() {
    if (!mountedRef.current) return;
    if (!jobId || !isPoster) {
      setApplicationsError("Applications cannot be loaded for this account.");
      return;
    }
    try {
      setApplicationsLoading(true);
      setApplicationsError(null);
      const data = await getApplicationsForJob(jobId);
      if (!mountedRef.current) return;
      setApplications(data);
    } catch (err: any) {
      console.log("Could not load applications", err?.message);
      if (!mountedRef.current) return;
      setApplicationsError(err?.message || "Could not load applications.");
    } finally {
      if (mountedRef.current) setApplicationsLoading(false);
    }
  }

  async function handleAcceptWorker(workerId: string, workerName: string) {
    markFeedbackForCurrentJob();
    if (!jobId || !currentUserKey || !isPoster) {
      setActionMessage({ type: "error", text: "Only the signed-in poster can accept applicants." });
      return;
    }
    confirmAction({
      title: "Accept this applicant?",
      message: `You are choosing ${workerName || "this person"} for this job. This will let you message each other to arrange the details.`,
      confirmText: "Accept",
      onConfirm: async () => {
        try {
          setAccepting(true);
          setAcceptingWorkerId(workerId);
          await selectWorker(jobId, workerId);
          const conversation = await createOrOpenConversation(jobId, currentUserKey, workerId);
          await loadJobState(false, true);
          if (!mountedRef.current) return;
          setShowApplications(false);
          setActionMessage({ type: "success", text: "Worker selected — applications are closed." });
          Alert.alert("Worker accepted!", "You can now message each other to finalise the job.");
          router.push(`/app/messages/${conversation.id}`);
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not accept", message);
        } finally {
          if (mountedRef.current) {
            setAccepting(false);
            setAcceptingWorkerId(null);
          }
        }
      },
    });
  }

  function handleCancelJob() {
    markFeedbackForCurrentJob();
    if (!currentUserId || !isPoster) {
      setActionMessage({ type: "error", text: "Only the signed-in poster can cancel this job." });
      return;
    }
    if (!jobId || isCancelledJob || isCompletedJob) {
      setActionMessage({ type: "error", text: "This job cannot be cancelled from its current state." });
      return;
    }
    confirmAction({
      title: "Cancel this job?",
      message: "This will close the job for new applicants. If you've already accepted someone, please message them first.",
      confirmText: "Cancel job",
      cancelText: "Keep job",
      destructive: true,
      onConfirm: async () => {
        try {
          setCancelling(true);
          const data = await cancelJob(jobId, "Cancelled by poster");
          if (!mountedRef.current) return;
          setJob(data);
          setStartTime(data.agreed_start_at || data.preferred_start_at || "");
          await loadJobState(false, true);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "Job cancelled." });
          Alert.alert("Job cancelled", "This job is now cancelled. You can reopen it from this page if needed.");
        } catch (err: any) {
          console.log("Could not cancel job", err);
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not cancel", message);
        } finally {
          if (mountedRef.current) setCancelling(false);
        }
      },
    });
  }

  function handleLeaveJob() {
    markFeedbackForCurrentJob();
    if (!jobId || !currentUserKey || !isSelectedWorker) {
      setActionMessage({ type: "error", text: "You are not the selected worker for this job." });
      return;
    }
    confirmAction({
      title: "Leave this job?",
      message: "This will remove you from the job. The poster will be notified.",
      confirmText: "Leave",
      cancelText: "Stay",
      destructive: true,
      onConfirm: async () => {
        try {
          setCancelling(true);
          const data = await leaveAcceptedJob(jobId, currentUserKey);
          if (!mountedRef.current) return;
          setJob(data);
          const application = await getMyApplicationForJob(jobId).catch(() => null);
          if (!mountedRef.current) return;
          setMyApplication(application);
          setStartTime(data.agreed_start_at || data.preferred_start_at || "");
          await loadJobState(false, true);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "You left the job and it has been reopened." });
          Alert.alert("Left job", "You have been removed and the job is open again.");
        } catch (err: any) {
          console.log("Could not leave job", err);
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not leave", message);
        } finally {
          if (mountedRef.current) setCancelling(false);
        }
      },
    });
  }

  function openEditJob() {
    if (!job) return;
    setEditTitle(job.title || "");
    setEditDescription(job.description || "");
    setEditBudget(String(job.budget_gbp ?? ""));
    setEditCategory(job.category || "");
    setEditPostcode(normalizePostcodeDistrict((job as any).postcode_district) || normalizePostcodeDistrict(job.postcode) || "");
    setShowEditJob(true);
  }

  async function handleSaveJobDetails() {
    markFeedbackForCurrentJob();
    if (!jobId || !canEditJob) {
      setActionMessage({ type: "error", text: "This job cannot be edited from its current state." });
      return;
    }
    const parsedBudget = parseBudget(editBudget);
    if (!editTitle.trim() || !editDescription.trim() || !editBudget.trim()) {
      Alert.alert("Missing details", "Title, description, and budget are required.");
      return;
    }
    if (hasPrivateDetails(editTitle) || hasPrivateDetails(editDescription) || hasPrivateDetails(editCategory)) {
      Alert.alert("Check your public details", privacyHint);
      return;
    }
    const changes = { title: editTitle, description: editDescription };
    const safety = checkJobSafety(changes);
    if (safety.action !== "allow" || scoreBusinessAdRisk(changes).action === "block") {
      Alert.alert("Check your job", safety.reason || "Describe a one-off local job without business advertising.");
      return;
    }
    if (parsedBudget === null) {
      Alert.alert("Invalid budget", budgetHint);
      return;
    }
    if (!isValidPostcodeDistrict(editPostcode)) {
      Alert.alert("Check job area", "Enter the first part of the job postcode, for example DN11, S80, or LS1.");
      return;
    }
    const safePostcode = normalizePostcodeDistrict(editPostcode);

    try {
          setSavingJob(true);
          const data = await updateJobDetails(jobId, {
        title: editTitle,
        description: editDescription,
        budget_gbp: parsedBudget,
        category: editCategory,
        postcode: safePostcode,
      });
      if (!mountedRef.current) return;
      setJob(data);
      await loadJobState(false);
      if (!mountedRef.current) return;
      setShowEditJob(false);
      Alert.alert("Job updated", "Your job details have been saved.");
    } catch (err: any) {
      if (!mountedRef.current) return;
      Alert.alert("Could not update job", err?.message || "Something went wrong.");
    } finally {
      if (mountedRef.current) setSavingJob(false);
    }
  }

  function handleRemoveJob() {
    markFeedbackForCurrentJob();
    if (!jobId || !canEditJob) {
      setActionMessage({ type: "error", text: "This job cannot be removed from its current state." });
      return;
    }
    confirmAction({
      title: "Remove this job?",
      message: "This hides the job from your list and closes it to applicants.",
      confirmText: "Remove",
      cancelText: "Keep job",
      destructive: true,
      onConfirm: async () => {
      try {
        setSavingJob(true);
        await removeJob(jobId);
        if (!mountedRef.current) return;
        setActionMessage({ type: "success", text: "Job removed." });
        Alert.alert("Job removed", "This job is no longer visible.");
        router.replace("/app/my-jobs");
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not remove job", message);
        } finally {
          if (mountedRef.current) setSavingJob(false);
        }
      },
    });
  }

  async function handleReport(reason: string, details: string) {
    markFeedbackForCurrentJob();
    if (!currentUserId) {
      setActionMessage({ type: "error", text: "Sign in before reporting this job." });
      Alert.alert("Sign in required", "Sign in before reporting this job.");
      return false;
    }
    if (!jobId) {
      setActionMessage({ type: "error", text: "Report could not be sent because this job is missing details." });
      return false;
    }
    try {
      setReportingJob(true);
      await submitReport({
        jobId: jobId,
        reporterId: currentUserId,
        reportedUserId: job?.poster_id,
        reason,
        details: `Job detail. ${details}`.trim(),
      });
      if (!mountedRef.current) return false;
      const text = "Report sent. If there is immediate danger, call 999. Do not save or share illegal imagery.";
      setActionMessage({ type: "success", text });
      Alert.alert("Report sent", text);
      return true;
    } catch (err: any) {
      console.log("Could not report job", err?.message);
      if (!mountedRef.current) return false;
      const text = "Report could not be sent. If there is immediate danger, call 999. Do not save or share illegal imagery.";
      setActionMessage({ type: "error", text });
      Alert.alert("Could not send report", text);
      return false;
    } finally {
      if (mountedRef.current) setReportingJob(false);
    }
  }

  function handleReopenJob() {
    markFeedbackForCurrentJob();
    if (!jobId || !isPoster) {
      setActionMessage({ type: "error", text: "Only the poster can reopen this job." });
      return;
    }
    if (job?.status !== "cancelled") {
      setActionMessage({ type: "error", text: "This job cannot be reopened from its current state." });
      return;
    }
    confirmAction({
      title: "Reopen this job?",
      message: "This will make the job visible to applicants again, clear any accepted worker, and reset previous application rows.",
      confirmText: "Reopen",
      cancelText: "Keep cancelled",
      onConfirm: async () => {
        try {
          setCancelling(true);
          await reopenJob(jobId);
          await loadJobState(false, true);
          if (!mountedRef.current) return;
          setActionMessage({ type: "success", text: "Job reopened for applications." });
          Alert.alert("Job reopened", "This job is open for applications again.");
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Something went wrong.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not reopen", message);
        } finally {
          if (mountedRef.current) setCancelling(false);
        }
      },
    });
  }

  async function handleProposeStartTime() {
    markFeedbackForCurrentJob();
    if (!jobId || !canManageStartTime) {
      setActionMessage({ type: "error", text: "Start time cannot be proposed from this account or job state." });
      return;
    }
    const proposedStartTime = buildStartTime(startDateOffset, startClockTime);
    try {
      setUpdatingStartTime(true);
      await proposeJobStartTime(jobId, proposedStartTime);
      await loadJobState(false, true);
      if (!mountedRef.current) return;
      setActionMessage({ type: "success", text: "Start time proposed. Waiting for worker confirmation." });
      Alert.alert("Start time proposed", "The worker can now confirm the start time.");
    } catch (err: any) {
      if (!mountedRef.current) return;
      const message = err?.message || "Something went wrong.";
      setActionMessage({ type: "error", text: message });
      Alert.alert("Could not update start time", message);
    } finally {
      if (mountedRef.current) setUpdatingStartTime(false);
    }
  }

  async function buildCommitmentSnapshot(): Promise<CommitmentSnapshotInput> {
    const proposedStartTime = job?.preferred_start_at || startTime;
    const jobOutcode = normalizePostcodeDistrict((job as any)?.postcode_district) || normalizePostcodeDistrict(job?.postcode);
    const profile = await getProfile();
    const workerOutcode = normalizePostcodeDistrict(profile?.postcode);

    if (!proposedStartTime || !jobOutcode || !workerOutcode) {
      throw new Error("Add a valid profile postcode area before confirming this start time.");
    }

    const [workerPoint, jobPoint] = await Promise.all([
      geocodePostcodeArea(workerOutcode),
      geocodePostcodeArea(jobOutcode),
    ]);
    if (!workerPoint || !jobPoint) {
      throw new Error("Could not calculate the commitment window from the postcode areas. Please check your profile area and try again.");
    }

    const miles = estimateMiles(workerPoint, jobPoint);
    const range = getTravelMinutesRange(miles, profile?.transport_mode || "unspecified");
    const windowStart = calculateCommitmentWindowStart(proposedStartTime, range.maximum);
    if (!windowStart) {
      throw new Error("Could not calculate the commitment window for this start time.");
    }

    return {
      windowStartsAt: windowStart.toISOString(),
      travelMinutesMax: range.maximum,
      workerOutcode,
      jobOutcode,
      transportMode: profile?.transport_mode || "unspecified",
      estimateVersion: COMMITMENT_ESTIMATE_VERSION,
    };
  }

  async function handleConfirmStartTime() {
    markFeedbackForCurrentJob();
    if (!jobId || !currentUserKey || !canConfirmStartTime) {
      setActionMessage({ type: "error", text: "Start time cannot be confirmed from this account or job state." });
      return;
    }
    try {
      setUpdatingStartTime(true);
      const commitment = await buildCommitmentSnapshot();
      await confirmJobStartTime(jobId, currentUserKey, commitment);
      await loadJobState(false, true);
      if (!mountedRef.current) return;
      setActionMessage({ type: "success", text: "Start time confirmed. Job is now in progress." });
      Alert.alert("Start time confirmed", "This job is now marked as in progress.");
    } catch (err: any) {
      if (!mountedRef.current) return;
      const message = err?.message || "Something went wrong.";
      setActionMessage({ type: "error", text: message });
      Alert.alert("Could not confirm start time", message);
    } finally {
      if (mountedRef.current) setUpdatingStartTime(false);
    }
  }

  async function handleOpenConversation(workerId?: string) {
    markFeedbackForCurrentJob();
    if (!currentUserId) {
      setActionMessage({ type: "error", text: "Sign in before opening messages." });
      Alert.alert("Sign in required", "Sign in before opening messages.");
      return;
    }
    if (!jobId || !posterId || !workerId) {
      setActionMessage({ type: "error", text: "Could not open chat because the job or worker is missing." });
      return;
    }
    try {
      setOpeningConversation(true);
      const conversation = await createOrOpenConversation(jobId, posterId, workerId);
      if (!mountedRef.current) return;
      router.push(`/app/messages/${conversation.id}`);
    } catch (err: any) {
      if (!mountedRef.current) return;
      const message = err?.message || "Something went wrong.";
      setActionMessage({ type: "error", text: message });
      Alert.alert("Could not open messages", message);
    } finally {
      if (mountedRef.current) setOpeningConversation(false);
    }
  }

  async function handleCompleteJob() {
    markFeedbackForCurrentJob();
    if (!currentUserKey || !isSelectedWorker) {
      setActionMessage({ type: "error", text: "Only the selected worker can complete this job." });
      return;
    }
    if (!jobId || !["in_progress"].includes(job?.status || "")) {
      setActionMessage({ type: "error", text: "This job can only be completed once it is in progress." });
      return;
    }
    confirmAction({
      title: "Complete this job?",
      message: "This marks the job completed and moves it out of active jobs.",
      confirmText: "Complete",
      cancelText: "Keep active",
      onConfirm: async () => {
    try {
      setCompletingJob(true);
      const data = await completeJob(jobId);
      if (!mountedRef.current) return;
      setJob(data);
      setStartTime(data.agreed_start_at || data.preferred_start_at || "");
      await loadJobState(false, true);
      if (!mountedRef.current) return;
      setActionMessage({ type: "success", text: "Job completed." });
          Alert.alert("Job completed", "This job has moved to completed/cancelled history.");
        } catch (err: any) {
          if (!mountedRef.current) return;
          const message = err?.message || "Could not complete this job.";
          setActionMessage({ type: "error", text: message });
          Alert.alert("Could not complete job", message);
        } finally {
          if (mountedRef.current) setCompletingJob(false);
        }
      },
    });
  }

  if (loading) {
    return <LoadingState text="Loading job..." fullScreen />;
  }

  if (errorText || !job) {
    return (
      <>
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Could not open this job</Text>
          <Text style={styles.errorText}>{errorText || "This job is not available."}</Text>
          <Pressable style={styles.btn} onPress={() => router.back()}>
            <Text style={styles.btnText}>Go back</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <BrandedScene variant="connection" />
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backBtnText}>← Back</Text>
        </Pressable>

        <View style={styles.heroCard}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{job.title}</Text>
            <Text style={styles.budget}>{formatBudget((job as any)?.budget_gbp)}</Text>
          </View>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>{toStatusLabel((job as any)?.status)}</Text>
          </View>
          <Text style={styles.statusHelp}>{lifecycleHelp}</Text>
        </View>

        {isSignedIn && !isPoster && (
          <>
            <RecommendedOptionCard job={job} />
            {jobMatchingEnabled ? <MapDataAttribution /> : null}
          </>
        )}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Job details</Text>
          <Text style={styles.bodyText}>{job.description}</Text>
        </View>

        {jobPhotos.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Photos</Text>
            <Text style={styles.photoHint}>Select a photo to enlarge it.</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.photoStrip}
            >
              {jobPhotos.map((photo) => (
                <Pressable
                  key={photo.id}
                  onPress={() => setSelectedPhotoUrl(photo.signedUrl)}
                  accessibilityRole="button"
                  accessibilityLabel="Enlarge job photo"
                >
                  <Image
                    source={{ uri: photo.signedUrl }}
                    style={styles.jobPhotoThumb}
                    resizeMode="cover"
                  />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>At a glance</Text>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Urgency</Text>
            <Text style={styles.detailValue}>{(job as any)?.urgency || "Not set"}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Area</Text>
            <Text style={styles.detailValue}>{areaText}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Category</Text>
            <Text style={styles.detailValue}>{normalizeCategory(job.category)}</Text>
          </View>
        </View>

        <View style={styles.noticeCard}>
          <Text style={styles.noticeTitle}>Privacy</Text>
          <Text style={styles.noticeText}>
            Exact address details are not shown here. Only safe area info is visible until
            someone is chosen.
          </Text>
        </View>

        {isSignedIn && !isPoster && routeQuotesEnabled && (
          <RouteQuotes
            jobPostcode={normalizePostcodeDistrict((job as any)?.postcode_district) || normalizePostcodeDistrict(job.postcode)}
            fallbackText={travelEstimateText}
          />
        )}

        {isSignedIn && !isPoster && !jobMatchingEnabled && (
          <ProfitabilityCard job={job} />
        )}

        {isSignedIn && !isPoster && !routeQuotesEnabled && (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeTitle}>Travel estimate</Text>
            <Text style={styles.noticeText}>{travelEstimateText}</Text>
          </View>
        )}

        {isSignedIn && !isPoster ? <MapDataAttribution /> : null}

        <View style={styles.noticeCard}>
          <Text style={styles.noticeTitle}>Safety &amp; platform notice</Text>
          <Text style={styles.noticeText}>
            FEN connects people — it does not provide, guarantee, or supervise the work. You
            are responsible for your own safety and any arrangements you make. FEN does not
            process payments. Agree payment directly with each other. You can report unsafe or inappropriate behaviour.
            This notice does not limit your legal rights.
          </Text>
        </View>

        {(job as any)?.status === "cancelled" && (
          <View style={styles.cancelledCard}>
            <Text style={styles.cancelledTitle}>Job cancelled</Text>
            <Text style={styles.cancelledText}>
              {job.cancel_reason || "This job is no longer open for applications or arrangements."}
            </Text>
          </View>
        )}

        {actionMessage && feedbackJobId === jobId && (
          <FeedbackNotice type={actionMessage.type} text={actionMessage.text} />
        )}

        {!isSignedIn && (
          <SignInRequired title="Sign in for job actions" text="You can read job details while logged out. Sign in to apply, message, report, or manage this job." />
        )}

        {isPoster && hasSelectedWorker && (
          <View style={styles.acceptedCard}>
            <Text style={styles.acceptedTitle}>Selected helper: {selectedWorkerName}</Text>
            <Text style={styles.acceptedText}>{lifecycleHelp}</Text>
            <Pressable style={[styles.btn, openingConversation && styles.btnDisabled]} onPress={() => handleOpenConversation(acceptedWorkerId)} disabled={openingConversation}>
              {openingConversation ? (
                <ActivityIndicator size="small" color={theme.colors.accentText} />
              ) : (
                <Text style={styles.btnText}>Open Messages</Text>
              )}
            </Pressable>
          </View>
        )}

        {(isPoster || isSelectedWorker) && hasSelectedWorker && !isCancelledJob && !isCompletedJob && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Start time</Text>
            <Text style={styles.bodyText}>
              {agreedStartTime
                ? `Start time agreed: ${formatStartTime(agreedStartTime)}`
                : job.status === "confirm_pending"
                ? `Pending confirmation: ${formatStartTime(job.preferred_start_at || job.agreed_start_at)}`
                : `Current plan: ${formatStartTime(job.preferred_start_at)}`}
            </Text>
            {commitmentWindowText ? (
              <>
                <Text style={styles.cutoffText}>{commitmentWindowText}</Text>
                <Text style={styles.noticeText}>{commitmentWindow.note}</Text>
                <Text style={styles.noticeText}>Helping neighbours help neighbours works best when both sides keep the agreed time.</Text>
              </>
            ) : hasSelectedWorker ? (
              <Text style={styles.noticeText}>The shared commitment window appears after both sides agree the start time.</Text>
            ) : null}
            {isPoster && job.status === "confirm_pending" ? (
              <Text style={styles.noticeText}>Waiting for the selected worker to confirm. You can change the proposed time if needed.</Text>
            ) : null}
            {isSelectedWorker && job.status === "confirm_pending" ? (
              <Text style={styles.noticeText}>Confirm this time if it works for you. If not, message the poster to request another time.</Text>
            ) : null}

            {isPoster && canManageStartTime && (
              <>
                <View style={styles.dateChipRow}>
                  {DATE_CHIPS.map((chip) => (
                    <Pressable
                      key={chip.label}
                      style={[styles.dateChip, startDateOffset === chip.offset && styles.dateChipActive]}
                      onPress={() => setStartDateOffset(chip.offset)}
                      disabled={updatingStartTime}
                    >
                      <Text style={[styles.dateChipText, startDateOffset === chip.offset && styles.dateChipTextActive]}>
                        {chip.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.timeScroll}>
                  {TIME_OPTIONS.map((time) => (
                    <Pressable
                      key={time}
                      style={[styles.timeChip, startClockTime === time && styles.timeChipActive]}
                      onPress={() => setStartClockTime(time)}
                      disabled={updatingStartTime}
                    >
                      <Text style={[styles.timeChipText, startClockTime === time && styles.timeChipTextActive]}>
                        {time}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Pressable
                  style={[styles.secondaryButton, updatingStartTime && styles.secondaryButtonDisabled]}
                  onPress={handleProposeStartTime}
                  disabled={updatingStartTime}
                >
                  {updatingStartTime ? (
                    <ActivityIndicator size="small" color={theme.colors.text} />
                  ) : (
                    <Text style={styles.secondaryButtonText}>{startTimeActionLabel}</Text>
                  )}
                </Pressable>
              </>
            )}

            {isSelectedWorker && canConfirmStartTime && (
              <Pressable
                style={[styles.btn, updatingStartTime && styles.btnDisabled]}
                onPress={handleConfirmStartTime}
                disabled={updatingStartTime}
              >
                {updatingStartTime ? (
                  <ActivityIndicator size="small" color={theme.colors.accentText} />
                ) : (
                  <Text style={styles.btnText}>Confirm start time</Text>
                )}
              </Pressable>
            )}
          </View>
        )}

        {isPoster && !hasSelectedWorker && job.status === "open" && (
          <Pressable
            style={styles.btn}
            onPress={() => {
              loadApplications();
              setShowApplications(true);
            }}
          >
          <Text style={styles.btnText}>View applications ({activeApplications.length})</Text>
          </Pressable>
        )}

        {isPoster && (hasSelectedWorker || ["held", "confirm_pending", "in_progress"].includes(job.status)) && (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeTitle}>Applications closed</Text>
            <Text style={styles.noticeText}>Worker selected — applications are closed.</Text>
          </View>
        )}

        {canEditJob && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Poster controls</Text>
            <Text style={styles.bodyText}>You can edit or close this open job before selecting a helper.</Text>
            <Pressable style={styles.secondaryButton} onPress={openEditJob}>
              <Text style={styles.secondaryButtonText}>Edit job details</Text>
            </Pressable>
            <Pressable style={styles.removeButton} onPress={handleRemoveJob} disabled={savingJob}>
              <Text style={styles.removeButtonText}>{savingJob ? "Processing..." : "Remove job"}</Text>
            </Pressable>
          </View>
        )}

        {isSelectedWorker && (
          <View style={styles.acceptedCard}>
            <Text style={styles.acceptedTitle}>You are the accepted helper</Text>
            <Text style={styles.acceptedText}>{lifecycleHelp}</Text>
            <Pressable style={[styles.btn, openingConversation && styles.btnDisabled]} onPress={() => handleOpenConversation(currentUserId || undefined)} disabled={openingConversation}>
              {openingConversation ? (
                <ActivityIndicator size="small" color={theme.colors.accentText} />
              ) : (
                <Text style={styles.btnText}>Open Messages</Text>
              )}
            </Pressable>
          </View>
        )}

        {!isPoster && !isSelectedWorker && hasApplied && job.status === "open" && !hasSelectedWorker && (
          <View style={styles.acceptedCard}>
            <Text style={styles.acceptedTitle}>Application sent</Text>
            <Text style={styles.acceptedText}>The poster can review your application from their job page.</Text>
            <Pressable
              style={[styles.secondaryButton, withdrawingApplication && styles.secondaryButtonDisabled]}
              onPress={handleWithdrawApplication}
              disabled={withdrawingApplication}
            >
              <Text style={styles.secondaryButtonText}>{withdrawingApplication ? "Withdrawing..." : "Withdraw application"}</Text>
            </Pressable>
          </View>
        )}

        {!isPoster && !isSelectedWorker && applicationWithdrawn && (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeTitle}>Application withdrawn</Text>
            <Text style={styles.noticeText}>This application has been cancelled from your side.</Text>
          </View>
        )}

        {!actionMessage && !applyError && !isPoster && !isSelectedWorker && applyMessage && feedbackJobId === jobId && job.status === "open" && !hasSelectedWorker && (
          <FeedbackNotice type="success" text={applyMessage} />
        )}
        {!actionMessage && !isPoster && !isSelectedWorker && applyError && feedbackJobId === jobId && (
          <FeedbackNotice type="error" text={applyError} />
        )}

        {isSignedIn && !isPoster && !isSelectedWorker && !hasApplied && !applicationsClosed && !hasSelectedWorker && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Apply</Text>
            <Text style={styles.noticeText}>You can apply to up to 3 jobs in any 24 hours. Applying is free for everyone.</Text>
            <TextInput
              style={styles.applicationInput}
              placeholder="Optional message to the poster"
              placeholderTextColor={theme.colors.placeholder}
              value={applicationMessage}
              onChangeText={setApplicationMessage}
              editable={!applying}
              multiline
              textAlignVertical="top"
            />
            <Pressable
              style={[styles.btn, ((job as any)?.status !== "open" || applying) && styles.btnDisabled]}
              disabled={(job as any)?.status !== "open" || applying}
              onPress={handleApply}
            >
              {applying ? (
                <ActivityIndicator size="small" color={theme.colors.accentText} />
              ) : (
                <Text style={styles.btnText}>
                  {(job as any)?.status === "open" ? "Apply for this job" : "Applications closed"}
                </Text>
              )}
            </Pressable>
          </View>
        )}

        {!isPoster && !isSelectedWorker && !applicationWithdrawn && (applicationsClosed || hasSelectedWorker) && (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeTitle}>Applications closed</Text>
            <Text style={styles.noticeText}>
              {hasSelectedWorker ? "Worker selected — applications are closed." : "This job is no longer open for applications."}
            </Text>
          </View>
        )}

        {isPoster && (job as any)?.status === "cancelled" && (
          <Pressable style={styles.btn} onPress={handleReopenJob} disabled={cancelling}>
            <Text style={styles.btnText}>{cancelling ? "Processing..." : "Reopen job"}</Text>
          </Pressable>
        )}

        {isSelectedWorker && (job as any)?.status === "in_progress" && (
          <Pressable style={styles.btn} onPress={handleCompleteJob} disabled={completingJob}>
            {completingJob ? (
              <ActivityIndicator size="small" color={theme.colors.accentText} />
            ) : (
              <Text style={styles.btnText}>Complete job</Text>
            )}
          </Pressable>
        )}

        {(isPoster || isSelectedWorker) && (job as any)?.status !== "cancelled" && (job as any)?.status !== "completed" && (
          <Pressable style={styles.cancelButton} onPress={isPoster ? handleCancelJob : handleLeaveJob} disabled={cancelling}>
            <Text style={styles.cancelButtonText}>{cancelling ? "Processing..." : isPoster ? "Cancel job" : "Leave job"}</Text>
          </Pressable>
        )}

        {isSignedIn && (
          <>
          <ReportForm visible={reportOpen} onClose={() => setReportOpen(false)} onSubmit={handleReport} />
          <Pressable style={[styles.reportBtn, reportingJob && styles.reportBtnDisabled]} onPress={() => setReportOpen(true)} disabled={reportingJob}>
            <Text style={styles.reportBtnText}>{reportingJob ? "Reporting..." : "Report this job"}</Text>
          </Pressable>
          </>
        )}
      </ScrollView>

      <Modal
        transparent
        visible={selectedPhotoUrl !== null}
        animationType="fade"
        onRequestClose={() => setSelectedPhotoUrl(null)}
      >
        <View style={styles.photoModalOverlay}>
          {selectedPhotoUrl ? (
            <Image
              source={{ uri: selectedPhotoUrl }}
              style={styles.enlargedJobPhoto}
              resizeMode="contain"
            />
          ) : null}
          <Pressable
            style={styles.photoModalClose}
            onPress={() => setSelectedPhotoUrl(null)}
            accessibilityRole="button"
            accessibilityLabel="Close enlarged job photo"
          >
            <Text style={styles.photoModalCloseText}>Close</Text>
          </Pressable>
        </View>
      </Modal>

      {isPoster && showApplications && job.status === "open" && !hasSelectedWorker && (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={() => setShowApplications(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Applications</Text>

              {applicationsLoading ? (
                <LoadingState text="Loading applications..." compact />
              ) : applicationsError ? (
                <FeedbackNotice type="error" text={applicationsError} />
              ) : activeApplications.length === 0 ? (
                <EmptyState
                  title="Waiting for nearby applicants"
                  text="People around you who can help will appear here when they apply."
                />
              ) : (
                <ScrollView style={styles.applicationsList}>
                  {activeApplications.map((application) => {
                    const workerName = application.worker?.display_name || "Applicant";
                    const isSelected = application.status === "selected" || sameId(application.worker_id, acceptedWorkerId);
                    const isAcceptingThisWorker = acceptingWorkerId === application.worker_id;
                    return (
                      <View key={application.id} style={styles.applicationCard}>
                        <View style={styles.applicationHeader}>
                          <View>
                            <Text style={styles.applicationName}>{workerName}</Text>
                            <Text style={styles.applicationMeta}>
                              {formatAppliedAt(application.created_at)}
                              {application.worker?.completed_jobs_count != null
                                ? ` - ${application.worker.completed_jobs_count} completed`
                                : ""}
                            </Text>
                          </View>
                          {isSelected ? <Text style={styles.alreadySelected}>Selected</Text> : null}
                        </View>

                        {application.message ? (
                          <Text style={styles.applicationMessage}>{application.message}</Text>
                        ) : null}

                        {isSelected ? (
                          <Pressable style={[styles.acceptButton, openingConversation && styles.btnDisabled]} onPress={() => handleOpenConversation(application.worker_id)} disabled={openingConversation}>
                            {openingConversation ? (
                              <ActivityIndicator size="small" color={theme.colors.accentText} />
                            ) : (
                              <Text style={styles.acceptButtonText}>Open Messages</Text>
                            )}
                          </Pressable>
                        ) : (
                          <Pressable
                            style={[styles.acceptButton, accepting && styles.btnDisabled]}
                            onPress={() => handleAcceptWorker(application.worker_id, workerName)}
                            disabled={accepting || (job as any)?.status === "cancelled"}
                          >
                            {isAcceptingThisWorker ? (
                              <ActivityIndicator size="small" color={theme.colors.accentText} />
                            ) : (
                              <Text style={styles.acceptButtonText}>
                                {(job as any)?.status === "cancelled" ? "Job cancelled" : "Accept"}
                              </Text>
                            )}
                          </Pressable>
                        )}
                      </View>
                    );
                  })}
                </ScrollView>
              )}

              <Pressable style={styles.modalCancel} onPress={() => setShowApplications(false)}>
                <Text style={styles.modalCancelText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      )}

      {showEditJob && (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={() => setShowEditJob(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Edit job</Text>
              <TextInput
                style={styles.modalInputSingle}
                accessibilityLabel="Job title"
                placeholder="Title"
                placeholderTextColor={theme.colors.placeholder}
                value={editTitle}
                onChangeText={setEditTitle}
                editable={!savingJob}
              />
              <TextInput
                style={styles.modalInput}
                accessibilityLabel="Job description"
                placeholder="Description"
                placeholderTextColor={theme.colors.placeholder}
                value={editDescription}
                onChangeText={setEditDescription}
                multiline
                textAlignVertical="top"
                editable={!savingJob}
              />
              <TextInput
                style={styles.modalInputSingle}
                accessibilityLabel="Budget in GBP" placeholder="Budget in GBP"
                placeholderTextColor={theme.colors.placeholder}
                value={editBudget}
                onChangeText={setEditBudget}
                keyboardType="decimal-pad"
                editable={!savingJob}
              />
              <TextInput
                style={styles.modalInputSingle}
                accessibilityLabel="Job category"
                placeholder="Category"
                placeholderTextColor={theme.colors.placeholder}
                value={editCategory}
                onChangeText={setEditCategory}
                editable={!savingJob}
              />
              <TextInput
                style={styles.modalInputSingle}
                accessibilityLabel="Job postcode area"
                placeholder="Where is the job? First part only"
                placeholderTextColor={theme.colors.placeholder}
                value={editPostcode}
                onChangeText={setEditPostcode}
                autoCapitalize="characters"
                editable={!savingJob}
              />
              <Text style={styles.modalHint}>Use the first part of the postcode, such as DN11. Keep your address out of the public listing.</Text>

              <View style={styles.modalActions}>
                <Pressable
                  style={styles.modalCancel}
                  onPress={() => setShowEditJob(false)}
                  disabled={savingJob}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.modalSubmit, savingJob && styles.modalSubmitDisabled]}
                  onPress={handleSaveJobDetails}
                  disabled={savingJob}
                >
                  {savingJob ? (
                    <ActivityIndicator size="small" color={theme.colors.accentText} />
                  ) : (
                    <Text style={styles.modalSubmitText}>Save</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

    </>
  );
}

function createStyles(theme: Theme) {
  return StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "transparent",
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    width: "100%",
    maxWidth: 820,
    alignSelf: "center",
  },
  centered: {
    flex: 1,
    backgroundColor: theme.colors.bg,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  loadingText: {
    color: theme.colors.muted,
    marginTop: 12,
    fontSize: 15,
  },
  errorTitle: {
    color: theme.colors.text,
    fontSize: 18,
    fontWeight: "800",
    marginBottom: 8,
    textAlign: "center",
  },
  errorText: {
    color: theme.colors.muted,
    fontSize: 14,
    textAlign: "center",
    marginBottom: 20,
  },
  inlineErrorText: {
    color: theme.colors.dangerText,
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.danger,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  successText: {
    color: theme.colors.successText,
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.success,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  successBanner: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.success,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  successBannerText: {
    color: theme.colors.successText,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
  },
  errorBanner: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.danger,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  errorBannerText: {
    color: theme.colors.dangerText,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
  },
  backBtn: {
    marginBottom: 16,
  },
  backBtnText: {
    color: theme.colors.accent,
    fontSize: 15,
    fontWeight: "700",
  },
  heroCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  titleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 10,
    gap: 8,
  },
  title: {
    color: theme.colors.text,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: "800",
    flex: 1,
    minWidth: 190,
  },
  budget: {
    color: theme.colors.accent,
    fontSize: 18,
    fontWeight: "800",
    flexShrink: 0,
  },
  statusBadge: {
    alignSelf: "flex-start",
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  statusText: {
    color: theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  statusHelp: {
    color: theme.colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  sectionTitle: {
    color: theme.colors.accent,
    fontSize: 14,
    fontWeight: "800",
    marginBottom: 10,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  bodyText: {
    color: theme.colors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  photoStrip: {
    gap: 10,
    paddingRight: 2,
  },
  photoHint: {
    color: theme.colors.subtle,
    fontSize: 13,
    marginBottom: 10,
  },
  jobPhotoThumb: {
    width: 112,
    height: 84,
    borderRadius: 12,
    backgroundColor: theme.colors.surfaceAlt,
  },
  photoModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    gap: 16,
  },
  enlargedJobPhoto: {
    width: "100%",
    height: "80%",
    maxWidth: 1100,
  },
  photoModalClose: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  photoModalCloseText: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "800",
  },
  cutoffText: {
    color: theme.colors.warning,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "800",
    marginTop: 6,
  },
  detailRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    paddingVertical: 6,
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  detailLabel: {
    color: theme.colors.subtle,
    fontSize: 13,
    fontWeight: "700",
  },
  detailValue: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
    textAlign: "right",
  },
  noticeCard: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: 16,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  noticeTitle: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "800",
    marginBottom: 4,
  },
  noticeText: {
    color: theme.colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  btn: {
    backgroundColor: theme.colors.accent,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  btnDisabled: {
    backgroundColor: theme.colors.accentSoft,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    opacity: 0.5,
  },
  btnText: {
    color: theme.colors.accentText,
    fontSize: 16,
    fontWeight: "800",
  },
  flaggedBanner: {
    backgroundColor: theme.colors.warningBg,
    borderWidth: 1,
    borderColor: theme.colors.warning,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  flaggedText: {
    color: theme.colors.warningText,
    fontSize: 13,
    fontWeight: "700",
  },
  reportBtn: {
    marginTop: 8,
    paddingVertical: 12,
    alignItems: "center",
  },
  reportBtnDisabled: {
    opacity: 0.6,
  },
  reportBtnText: {
    color: theme.colors.subtle,
    fontSize: 14,
    fontWeight: "700",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 20,
    padding: 20,
    width: "100%",
    maxWidth: 380,
    gap: 12,
  },
  modalTitle: {
    color: theme.colors.text,
    fontSize: 17,
    fontWeight: "800",
  },
  modalLabel: {
    color: theme.colors.subtle,
    fontSize: 13,
    fontWeight: "700",
  },
  modalInput: {
    backgroundColor: theme.colors.inputBg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.colors.text,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: "top",
  },
  modalInputSingle: {
    backgroundColor: theme.colors.inputBg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.colors.text,
    fontSize: 15,
  },
  modalHint: {
    color: theme.colors.subtle,
    fontSize: 12,
    lineHeight: 17,
    marginTop: -4,
  },
  applicationInput: {
    backgroundColor: theme.colors.inputBg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.colors.text,
    fontSize: 15,
    minHeight: 78,
    textAlignVertical: "top",
  },
  startInput: {
    backgroundColor: theme.colors.inputBg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: theme.colors.text,
    fontSize: 15,
  },
  dateChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  dateChip: {
    backgroundColor: theme.colors.chipBg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dateChipActive: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.chipActiveBg,
  },
  dateChipText: {
    color: theme.colors.subtle,
    fontSize: 13,
    fontWeight: "800",
  },
  dateChipTextActive: {
    color: theme.colors.text,
  },
  timeScroll: {
    marginTop: 10,
  },
  timeChip: {
    backgroundColor: theme.colors.chipBg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
  },
  timeChipActive: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.chipActiveBg,
  },
  timeChipText: {
    color: theme.colors.subtle,
    fontSize: 13,
    fontWeight: "800",
  },
  timeChipTextActive: {
    color: theme.colors.text,
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: "center",
    marginTop: 10,
  },
  secondaryButtonDisabled: {
    opacity: 0.5,
  },
  secondaryButtonText: {
    color: theme.colors.text,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "800",
    textAlign: "center",
  },
  modalActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 4,
  },
  modalCancel: {
    flex: 1,
    minWidth: 120,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  modalCancelText: {
    color: theme.colors.subtle,
    fontSize: 15,
    fontWeight: "700",
  },
  modalSubmit: {
    flex: 1,
    minWidth: 120,
    backgroundColor: theme.colors.accent,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
modalSubmitDisabled: {
    opacity: 0.5,
  },
  modalSubmitText: {
    color: theme.colors.accentText,
    fontSize: 15,
    fontWeight: "800",
  },
  applicationsList: {
    maxHeight: 300,
  },
  applicationCard: {
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  applicationHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  applicationName: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "800",
  },
  applicationMeta: {
    color: theme.colors.subtle,
    fontSize: 12,
  },
  applicationMessage: {
    color: theme.colors.muted,
    fontSize: 14,
    marginBottom: 10,
  },
  alreadySelected: {
    color: theme.colors.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  acceptButton: {
    backgroundColor: theme.colors.accent,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  acceptButtonText: {
    color: theme.colors.accentText,
    fontSize: 14,
    fontWeight: "800",
  },
  acceptedCard: {
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    gap: 10,
  },
  acceptedTitle: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: "800",
  },
  acceptedText: {
    color: theme.colors.muted,
    fontSize: 14,
  },
  cancelledCard: {
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    gap: 6,
  },
  cancelledTitle: {
    color: theme.colors.dangerText,
    fontSize: 16,
    fontWeight: "800",
  },
  cancelledText: {
    color: theme.colors.dangerText,
    fontSize: 14,
    lineHeight: 20,
  },
  cancelButton: {
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 8,
  },
  cancelButtonText: {
    color: theme.colors.dangerText,
    textAlign: "center",
    fontSize: 15,
    fontWeight: "700",
  },
  removeButton: {
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 10,
  },
  removeButtonText: {
    color: theme.colors.dangerText,
    fontSize: 15,
    fontWeight: "800",
  },
  emptyText: {
    color: theme.colors.subtle,
    fontSize: 14,
    textAlign: "center",
    marginVertical: 20,
  },
  });
}
