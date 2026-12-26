import { CATEGORY_OPTIONS, type JobCategory } from "./categories";

export type JobSuggestionRequest = {
  title: string;
  category: JobCategory;
};

export type JobSuggestion = {
  description: string;
  budget: number;
  category: JobCategory;
};

export type JobSuggestionFormState = {
  description: string;
  budget: string;
};

export type JobSuggestionProvider = (request: JobSuggestionRequest) => Promise<unknown>;

export async function requestJobSuggestion(
  request: JobSuggestionRequest,
  provider: JobSuggestionProvider
): Promise<JobSuggestion> {
  return parseJobSuggestion(await provider(request));
}

export function parseJobSuggestion(value: unknown): JobSuggestion {
  if (!value || typeof value !== "object") {
    throw new Error("No suggestion was returned. Try a more specific job title.");
  }

  const candidate = value as Partial<JobSuggestion>;
  const description = typeof candidate.description === "string" ? candidate.description.trim() : "";
  const budget = typeof candidate.budget === "number" ? candidate.budget : Number(candidate.budget);
  const category = typeof candidate.category === "string" ? candidate.category.trim() : "";

  if (!description || !Number.isFinite(budget) || budget <= 0 || !isJobCategory(category)) {
    throw new Error("The suggestion was incomplete. Try a more specific job title.");
  }

  return {
    description,
    budget,
    category,
  };
}

export function applyJobSuggestion(
  current: JobSuggestionFormState,
  suggestion: JobSuggestion
): JobSuggestionFormState {
  return {
    description: current.description.trim() ? current.description : suggestion.description,
    budget: current.budget.trim() ? current.budget : String(suggestion.budget),
  };
}

export function isLatestSuggestionRequest(requestId: number, latestRequestId: number) {
  return requestId === latestRequestId;
}

function isJobCategory(value: string): value is JobCategory {
  return CATEGORY_OPTIONS.some((category) => category === value);
}
