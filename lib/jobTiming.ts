export type JobRouteTimingKind = "confirmed" | "provisional";

export type JobRouteTimingInput = {
  agreed_start_at?: string | null;
  preferred_start_at?: string | null;
  urgency?: string | null;
};

export type JobRouteTiming = {
  startsAt: string;
  kind: JobRouteTimingKind;
  label: string;
  shortLabel: string;
};

export function getJobRouteTiming(job: JobRouteTimingInput, now = new Date()): JobRouteTiming {
  if (job.agreed_start_at && isValidDate(job.agreed_start_at)) {
    return {
      startsAt: new Date(job.agreed_start_at).toISOString(),
      kind: "confirmed",
      label: "Based on agreed start time.",
      shortLabel: "Confirmed route estimate",
    };
  }

  if (job.preferred_start_at && isValidDate(job.preferred_start_at)) {
    return {
      startsAt: new Date(job.preferred_start_at).toISOString(),
      kind: "provisional",
      label: "Estimated before start time is agreed.",
      shortLabel: "Estimated timing",
    };
  }

  return {
    startsAt: provisionalStartTime(job.urgency, now).toISOString(),
    kind: "provisional",
    label: "Estimated before start time is agreed.",
    shortLabel: "Estimated timing",
  };
}

export function provisionalStartTime(urgency?: string | null, now = new Date()) {
  const normalized = String(urgency || "").trim().toLowerCase();
  if (normalized === "flexible") {
    return tomorrowAtTen(now);
  }
  if (normalized === "today") {
    return roundUpToNextQuarter(new Date(now.getTime() + 2 * 60 * 60 * 1000));
  }
  return roundUpToNextQuarter(now);
}

export function matchingTimingNotice(hasProvisionalTiming: boolean) {
  return hasProvisionalTiming
    ? "Best jobs are estimated using provisional times until a start time is agreed."
    : null;
}

function roundUpToNextQuarter(date: Date) {
  const rounded = new Date(date);
  rounded.setSeconds(0, 0);
  const minute = rounded.getMinutes();
  const remainder = minute % 15;
  const minutesToAdd = remainder === 0 ? 15 : 15 - remainder;
  rounded.setMinutes(minute + minutesToAdd);
  return rounded;
}

function tomorrowAtTen(date: Date) {
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  next.setHours(10, 0, 0, 0);
  return next;
}

function isValidDate(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}
