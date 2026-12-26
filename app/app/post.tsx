import { budgetHint, parseBudget } from "../../lib/budget";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { launchImageLibraryAsync } from "expo-image-picker";
import * as Location from "expo-location";
import { postJob } from "../../lib/jobs";
import { uploadJobPhotos } from "../../lib/jobPhotos";
import { supabase } from "../../lib/supabase";
import { checkJobSafety, scoreBusinessAdRisk } from "../../lib/moderation";
import { checkRepeatPosting } from "../../lib/spam";
import { estimateMiles, formatDistanceRange, formatTravelTimeRange, geocodePostcodeArea, getCurrentGpsPoint, reverseGeocodePostcodeArea, roundToFive } from "../../lib/geocoding";
import { confirmAction } from "../../lib/confirmAction";
import { FeedbackNotice, LoadingState, SignInRequired } from "../../components/ui/Premium";
import { CATEGORY_OPTIONS, type JobCategory } from "../../lib/categories";
import { isValidPostcodeDistrict, normalizePostcodeDistrict } from "../../lib/postcodeDistricts";
import { useTheme } from "../../components/ui/ThemeProvider";
import type { Theme } from "../../components/ui/theme";
import { BrandedScene } from "../../components/ui/BrandedBackground";
import { buildJobDraft, inferJobBudget, hasPrivateDetails, privacyHint } from "../../lib/jobDraft";
import {
  applyJobSuggestion,
  isLatestSuggestionRequest,
  requestJobSuggestion,
} from "../../lib/jobSuggestions";

type Urgency = "Need now" | "Today" | "Flexible";

type Category = JobCategory;

const TRAVEL_CATEGORIES: Category[] = ["Delivery / collection"];

function isMovingCategory(cat: Category): boolean {
  return cat === "Moving / lifting";
}

function needsTravelPostcodes(cat: Category, title: string, description: string) {
  const text = `${title} ${description}`.toLowerCase();
  if (/\b(one room|same room|another room|upstairs|downstairs|inside|within (the )?(house|flat|home))\b/.test(text)) {
    return false;
  }
  if (TRAVEL_CATEGORIES.includes(cat)) {
    return /\b(from|to|deliver|delivery|collect|collection|pick ?up|drop ?off|transport|between)\b/.test(text);
  }
  if (isMovingCategory(cat)) {
    return /\b(new address|another address|between addresses|house to house|flat to flat|pick ?up|drop ?off|transport|deliver|delivery|collect|collection)\b/.test(text);
  }
  return false;
}

const SUGGESTIONS: Record<string, { description: string; budget: number; category: Category }> = {
  "collect sofa": { description: "Help collecting or moving a sofa. Large item handling needed.", budget: 35, category: "Moving / lifting" },
  "sofa pickup": { description: "Help picking up and moving a sofa. Large item handling needed.", budget: 35, category: "Moving / lifting" },
  move: { description: "Help moving items. Please describe the size, stairs, and distance clearly.", budget: 25, category: "Moving / lifting" },
  sofa: { description: "Help moving a sofa. Need someone strong and careful with handling.", budget: 35, category: "Moving / lifting" },
  fridge: { description: "Help moving a fridge or large appliance. Two people recommended.", budget: 40, category: "Moving / lifting" },
  wardrobe: { description: "Help moving a wardrobe or bulky furniture item.", budget: 30, category: "Moving / lifting" },
  bed: { description: "Help moving a bed or mattress. Disassembly may be needed.", budget: 30, category: "Moving / lifting" },
  piano: { description: "Help moving a piano. Needs care and at least two people.", budget: 60, category: "Moving / lifting" },
  "moving help": { description: "Moving help needed. Packing or lifting assistance for a few items.", budget: 25, category: "Moving / lifting" },
  "small move": { description: "Help with a small move. Moving a few boxes or items.", budget: 20, category: "Moving / lifting" },
  "few boxes": { description: "Help moving a few boxes or smaller items.", budget: 20, category: "Moving / lifting" },
  boxes: { description: "Help moving boxes or smaller items.", budget: 20, category: "Moving / lifting" },
  "bulky furniture": { description: "Help moving bulky furniture. Please describe stairs, size, and access.", budget: 35, category: "Moving / lifting" },
  "man with van": { description: "Moving or lifting help requested. Keep this as a one-off help request, not a service advert.", budget: 35, category: "Moving / lifting" },
  "man in van": { description: "Moving or lifting help requested. Keep this as a one-off help request, not a service advert.", budget: 35, category: "Moving / lifting" },
  garden: { description: "Garden tidy-up needed. Mowing, weeding, and general clearing.", budget: 25, category: "Garden & Outdoor" },
  gardening: { description: "General gardening help. Weeding, planting, or lawn care.", budget: 25, category: "Garden & Outdoor" },
  lawn: { description: "Lawn mowing and quick garden tidy-up needed.", budget: 20, category: "Garden & Outdoor" },
  weed: { description: "Weeding and light garden clearing needed. Basic tools provided.", budget: 20, category: "Garden & Outdoor" },
  hedge: { description: "Hedge trimming and garden tidy-up.", budget: 30, category: "Garden & Outdoor" },
  "collect parcel": { description: "Collect a parcel and drop it off nearby. Must have suitable transport.", budget: 15, category: "Delivery / collection" },
  "deliver parcel": { description: "Pick up and deliver a parcel. Must have suitable transport.", budget: 15, category: "Delivery / collection" },
  collect: { description: "Collect and drop off a small item. Must have suitable transport.", budget: 15, category: "Delivery / collection" },
  parcel: { description: "Collect a parcel and drop it off at the given address.", budget: 15, category: "Delivery / collection" },
  delivery: { description: "Pick up and deliver an item. Own transport required.", budget: 20, category: "Delivery / collection" },
  "pick up": { description: "Pick up an item from a given location and deliver it.", budget: 20, category: "Delivery / collection" },
  shop: { description: "Help with shopping. Collect items and deliver to the address.", budget: 20, category: "Shopping & Errands" },
  shopping: { description: "Help with a shopping trip. Collect items and deliver.", budget: 20, category: "Shopping & Errands" },
  errand: { description: "Local errand help needed. Collect, drop off, or sort a small task nearby.", budget: 20, category: "Shopping & Errands" },
  dog: { description: "Dog walking needed. Take good care of the dog and bring it back safely.", budget: 15, category: "Dog Walking" },
  "dog walk": { description: "Dog walking needed. Friendly and reliable help required.", budget: 15, category: "Dog Walking" },
  walk: { description: "Dog walking or pet sitting needed. Take good care of the animal.", budget: 15, category: "Dog Walking" },
  pet: { description: "Pet care help needed. Walking, feeding, or sitting.", budget: 15, category: "Dog Walking" },
  clean: { description: "Light cleaning and tidying of indoor space.", budget: 20, category: "Cleaning" },
  cleaning: { description: "General cleaning of a home or room. Basic supplies provided.", budget: 25, category: "Cleaning" },
  "deep clean": { description: "Deep cleaning of a property. All equipment provided.", budget: 50, category: "Cleaning" },
  "window clean": { description: "One-off help cleaning accessible windows. Avoid professional service advertising.", budget: 20, category: "Other" },
  "window cleaner": { description: "One-off help cleaning accessible windows. Avoid professional service advertising.", budget: 20, category: "Other" },
  paint: { description: "Painting a room or small area. Bring your own brushes if possible.", budget: 45, category: "Decorating & Basic DIY" },
  decorating: { description: "Decorating help needed. Painting or wallpapering assistance.", budget: 45, category: "Decorating & Basic DIY" },
  diy: { description: "Basic DIY help needed for a small non-regulated household task.", budget: 35, category: "Decorating & Basic DIY" },
  flat: { description: "Flat pack assembly. Instructions will be provided.", budget: 35, category: "Assembly" },
  assemble: { description: "Assembly of furniture or equipment. Basic tools needed.", budget: 35, category: "Assembly" },
  furniture: { description: "Furniture assembly needed. All parts and tools provided.", budget: 35, category: "Assembly" },
  ikea: { description: "IKEA or flat-pack furniture assembly. Instructions available.", budget: 35, category: "Assembly" },
  shelf: { description: "Fitting or assembling shelves. Basic tools helpful.", budget: 25, category: "Assembly" },
  tech: { description: "Tech help needed. Computer, Wi-Fi, or device setup assistance.", budget: 30, category: "Coding & Tech Help" },
  coding: { description: "Coding or tech help needed for a small task. Explain the issue and what outcome you need.", budget: 30, category: "Coding & Tech Help" },
  computer: { description: "Computer or laptop help. Setup, troubleshooting, or installation.", budget: 25, category: "Coding & Tech Help" },
  wifi: { description: "Wi-Fi or internet setup help needed. Router configuration and troubleshooting.", budget: 25, category: "Coding & Tech Help" },
  admin: { description: "Admin help needed for a small one-off task such as organising files or data entry.", budget: 30, category: "Business & Admin" },
  "keep someone company": { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  "keep company": { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  "someone company": { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  companionship: { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  "sit with": { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  "chat for an hour": { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  lonely: { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  visit: { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  "social support": { description: "Looking for someone friendly to keep company for around an hour. Details and expectations can be agreed in messages.", budget: 15, category: "Companionship & Errands" },
  handyman: { description: "Odd jobs and small repairs around the house. Basic tools helpful.", budget: 30, category: "Other" },
  "odd job": { description: "Odd jobs and small tasks around the home. Flexible with what needs doing.", budget: 25, category: "Other" },
  repair: { description: "Small repair job needed. Tools provided or welcome.", budget: 30, category: "Other" },
  mount: { description: "Mounting help needed. TV, shelves, or pictures.", budget: 25, category: "Other" },
};

function detectCategory(title: string): { category: Category; description: string; budget: number } | null {
  const lower = title.toLowerCase().replace(/\s+/g, " ").trim();
  let best: { category: Category; description: string; budget: number; keyLen: number } | null = null;
  for (const [keyword, suggestion] of Object.entries(SUGGESTIONS)) {
    const keyLower = keyword.toLowerCase();
    if (lower.includes(keyLower) || keyLower.includes(lower)) {
      if (!best || keyLower.length > best.keyLen) {
        best = { category: suggestion.category, description: suggestion.description, budget: suggestion.budget, keyLen: keyLower.length };
      }
    }
  }
  if (best) {
    const { keyLen: _k, ...result } = best;
    return result;
  }
  return null;
}

function suggestTitles(title: string) {
  const query = title.toLowerCase().replace(/\s+/g, " ").trim();
  if (query.length < 2) return [];

  return Object.keys(SUGGESTIONS)
    .filter((keyword) => keyword.includes(query) || query.includes(keyword))
    .sort((a, b) => Number(b.startsWith(query)) - Number(a.startsWith(query)) || a.length - b.length)
    .slice(0, 5);
}

function suggestBudget(category: Category, titleText: string, baseBudget: number, miles?: number) {
  const text = titleText.toLowerCase();
  let budget = baseBudget;
  if (category === "Moving / lifting") {
    if (/\b(boxes|few boxes|small move)\b/.test(text)) budget = Math.max(20, Math.min(budget, 25));
    if (/\b(sofa|wardrobe|bulky furniture|large item)\b/.test(text)) budget = Math.max(budget, 35);
    if (/\b(fridge|heavy|very heavy)\b/.test(text)) budget = Math.max(budget, 40);
    if (/\b(piano)\b/.test(text)) budget = Math.max(budget, 60);
  }
  if (category === "Delivery / collection" && /\b(parcel|small)\b/.test(text)) {
    budget = Math.min(Math.max(budget, 15), 25);
  }
  if (typeof miles === "number" && miles > 0) {
    const uplift =
      category === "Moving / lifting" ? Math.min(20, Math.max(0, miles - 3) * 1.25) :
      category === "Delivery / collection" ? Math.min(15, Math.max(0, miles - 2)) :
      0;
    budget += uplift;
  }
  return roundToFive(budget);
}

function getValidPreferredStartAt(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const local = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/);
  if (local) {
    const [, day, month, year, hour, minute] = local.map(Number);
    const date = new Date(year, month - 1, day, hour, minute);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ||
      date.getHours() !== hour || date.getMinutes() !== minute) return undefined;
    return date.toISOString();
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) return undefined;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export default function PostScreen() {
  const theme = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [title, setTitle] = useState("");
  const [detectedCategory, setDetectedCategory] = useState<Category>("Other");
  const [description, setDescription] = useState("");
  const [budgetOverride, setBudgetOverride] = useState<string | null>(null);
  const [locationPostcode, setLocationPostcode] = useState("");
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [fromPostcode, setFromPostcode] = useState("");
  const [toPostcode, setToPostcode] = useState("");
  const [urgency, setUrgency] = useState<Urgency>("Need now");
  const [preferredTime, setPreferredTime] = useState("");
  const [urgencySelected, setUrgencySelected] = useState(false);
  const [draftInput, setDraftInput] = useState("");
  const [draftStatus, setDraftStatus] = useState<{ type: "info" | "warning"; text: string } | null>(null);
  const [toolsSupplied, setToolsSupplied] = useState(true);
  const submitting = useRef<"idle" | "saving" | "posted">("idle");
  const [posting, setPosting] = useState(false);
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiSuggested, setAiSuggested] = useState(false);
  const [moderationWarning, setModerationWarning] = useState<string | null>(null);
  const [moderationBlock, setModerationBlock] = useState<string | null>(null);
  const [postError, setPostError] = useState<string | null>(null);
  const [postSuccess, setPostSuccess] = useState<string | null>(null);
  const [postedJobId, setPostedJobId] = useState<string | null>(null);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [categoryOverridden, setCategoryOverridden] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [travelEstimate, setTravelEstimate] = useState<{ miles: number; suggestedBudget: number } | null>(null);
  const [travelEstimateStatus, setTravelEstimateStatus] = useState<string | null>(null);
  const [titleSuggestionsVisible, setTitleSuggestionsVisible] = useState(false);
  const [activeTitleSuggestion, setActiveTitleSuggestion] = useState(0);
  const mountedRef = useRef(false);
  const locationRequestRef = useRef(0);
  const latestSuggestionRequestIdRef = useRef(0);
  const suggestionRequestInFlightRef = useRef<{ id: number; promise: Promise<void> } | null>(null);

  const showPostcodes = needsTravelPostcodes(detectedCategory, title, description);
  const titleSuggestions = useMemo(() => suggestTitles(title), [title]);
  const inferredBudget = useMemo(() => inferJobBudget(description), [description]);
  const budget = budgetOverride ?? inferredBudget;

  useFocusEffect(
    useCallback(() => {
      setPostSuccess(null);
      setPostError(null);
      if (submitting.current !== "saving") {
        submitting.current = "idle";
        setPostedJobId(null);
        setPosting(false);
      }
      setLocating(false);
      return () => { locationRequestRef.current += 1; };
    }, [])
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      latestSuggestionRequestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      setCurrentUserId(data.user?.id ?? null);
      setAuthChecked(true);
    }).catch(() => {
      if (!active) return;
      setCurrentUserId(null);
      setAuthChecked(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!title.trim()) {
      if (!categoryOverridden) setDetectedCategory("Other");
      return;
    }
    if (categoryOverridden) return;
    const detected = detectCategory(title);
    if (detected) {
      setDetectedCategory(detected.category);
    } else {
      setDetectedCategory("Other");
    }
  }, [title, categoryOverridden]);

  useEffect(() => {
    if ((title + description).trim().length < 8) {
      setModerationWarning(null);
      setModerationBlock(null);
      return;
    }
    const timer = setTimeout(() => {
      const safety = checkJobSafety({ title, description });
      if (safety.action === "block") {
        setModerationBlock(safety.reason || "This job is not allowed on FEN.");
        setModerationWarning(null);
        return;
      }
      setModerationBlock(null);
      if (safety.action === "warn") {
        setModerationWarning("FEN is for one-off local help, not professional service adverts or regulated trade work.");
        return;
      }
      const result = scoreBusinessAdRisk({ title, description });
      if (result.action === "warn" || result.action === "block") {
        setModerationWarning("This looks like a business/service advert. FEN is for one-off local jobs.");
      } else {
        setModerationWarning(null);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [title, description]);

  useEffect(() => {
    if (!showPostcodes) {
      setTravelEstimate(null);
      setTravelEstimateStatus(null);
      return;
    }
    if (!fromPostcode.trim() || !toPostcode.trim()) {
      setTravelEstimate(null);
      setTravelEstimateStatus(null);
      return;
    }

    let active = true;
    const timer = setTimeout(async () => {
      try {
        setTravelEstimateStatus("Checking travel estimate...");
        const [fromPoint, toPoint] = await Promise.all([
          geocodePostcodeArea(fromPostcode),
          geocodePostcodeArea(toPostcode),
        ]);
        if (!active) return;
        if (!fromPoint || !toPoint) {
          setTravelEstimate(null);
          setTravelEstimateStatus("Travel estimate unavailable until both postcode areas are valid.");
          return;
        }
        const miles = estimateMiles(fromPoint, toPoint);
        const detected = detectCategory(title);
        const baseBudget = parseBudget(budget) ?? detected?.budget ?? 20;
        setTravelEstimate({
          miles,
          suggestedBudget: suggestBudget(detectedCategory, title, baseBudget, miles),
        });
        setTravelEstimateStatus(null);
      } catch {
        if (!active) return;
        setTravelEstimate(null);
        setTravelEstimateStatus("Travel estimate unavailable until both postcode areas are known.");
      }
    }, 500);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [showPostcodes, fromPostcode, toPostcode, budget, title, detectedCategory]);

  const movingEstimate = travelEstimate
    ? {
        estimate: `~£${travelEstimate.suggestedBudget}`,
        distance: formatDistanceRange(travelEstimate.miles),
        time: formatTravelTimeRange(travelEstimate.miles),
      }
    : null;

  function handleTitleChange(text: string) {
    latestSuggestionRequestIdRef.current += 1;
    suggestionRequestInFlightRef.current = null;
    setAiSuggesting(false);
    setTitle(text);
    setTitleSuggestionsVisible(true);
    setAiSuggested(false);
  }

  function handleFillDraft() {
    const draft = buildJobDraft(draftInput);
    if (draft.status !== "ready") {
      setDraftStatus({
        type: "warning",
        text: draft.status === "private-details"
          ? "Remove exact addresses, flat numbers and contact details before filling the draft."
          : "Describe the task first, then try again.",
      });
      return;
    }

    latestSuggestionRequestIdRef.current += 1;
    suggestionRequestInFlightRef.current = null;
    setAiSuggesting(false);
    setAiSuggested(false);
    setTitleSuggestionsVisible(false);
    setActiveTitleSuggestion(0);
    setPostError(null);
    if (!title.trim()) {
      setTitle(draft.title);
      if (!categoryOverridden && draft.category) {
        setDetectedCategory(draft.category);
        setCategoryOverridden(true);
      }
    }
    if (!description.trim()) setDescription(draft.description);
    if (!budget.trim() && draft.budget && (description.trim() || budgetOverride !== null)) setBudgetOverride(draft.budget);
    if (!locationPostcode.trim() && draft.locationPostcode) handleLocationChange(draft.locationPostcode);
    if (!preferredTime.trim() && draft.preferredTime) setPreferredTime(draft.preferredTime);
    if (!urgencySelected) setUrgency("Flexible");
    setDraftInput("");
    setDraftStatus({
      type: "info",
      text: "Check the price and details below. Remove anything private before posting.",
    });
  }

  function handleLocationChange(value: string) {
    locationRequestRef.current += 1;
    setLocating(false);
    setLocationError(null);
    setLocationPostcode(value.toUpperCase());
  }

  async function handleUseLocation() {
    const request = ++locationRequestRef.current;
    const isCurrent = () => mountedRef.current && request === locationRequestRef.current;
    setLocationError(null);
    setLocating(true);
    try {
      let point;
      if (Platform.OS === "web") {
        point = await getCurrentGpsPoint();
      } else {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!isCurrent()) return;
        if (!permission.granted) {
          setLocationError("Location permission was not granted. You can enter the postcode area instead.");
          return;
        }
        const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        point = coords;
      }
      if (!isCurrent()) return;
      const area = point ? await reverseGeocodePostcodeArea(point) : null;
      if (!isCurrent()) return;
      if (area) setLocationPostcode(area);
      else setLocationError("Couldn't find your postcode area. Check that location is allowed, or enter the area manually.");
    } catch {
      if (isCurrent()) setLocationError("Location is unavailable. You can enter the postcode area instead.");
    } finally {
      if (isCurrent()) setLocating(false);
    }
  }

  function handleAiSuggest() {
    if (!title.trim()) {
      setPostError("Enter a title first so FEN can suggest details.");
      Alert.alert("Enter a title first", "FEN needs a job title to suggest a description and budget.");
      return;
    }
    if (
      suggestionRequestInFlightRef.current &&
      suggestionRequestInFlightRef.current.id === latestSuggestionRequestIdRef.current
    ) return;

    const requestId = ++latestSuggestionRequestIdRef.current;
    const requestedTitle = title.trim();
    const currentDescription = description;
    const currentBudget = budget;
    setPostError(null);
    setAiSuggesting(true);

    const request = (async () => {
      try {
        const suggestion = await requestJobSuggestion(
          { title: requestedTitle, category: detectedCategory },
          async ({ title: suggestionTitle }) => {
            const detected = detectCategory(suggestionTitle);
            if (!detected) return null;
            return {
              ...detected,
              budget: suggestBudget(
                detected.category,
                suggestionTitle,
                detected.budget,
                travelEstimate?.miles
              ),
            };
          }
        );
        if (!mountedRef.current || !isLatestSuggestionRequest(requestId, latestSuggestionRequestIdRef.current)) return;

        const applied = applyJobSuggestion(
          { description: currentDescription, budget: currentBudget },
          suggestion
        );
        setDescription(applied.description);
        if (applied.budget !== currentBudget) setBudgetOverride((value) => value ?? applied.budget);
        setDetectedCategory(suggestion.category);
        setCategoryOverridden(false);
        setAiSuggested(!currentDescription.trim() || !currentBudget.trim());
      } catch (error) {
        if (!mountedRef.current || !isLatestSuggestionRequest(requestId, latestSuggestionRequestIdRef.current)) return;
        const message = error instanceof Error ? error.message : "Suggestions are unavailable right now.";
        setAiSuggested(false);
        setPostError(message);
        Alert.alert("Suggestion unavailable", message);
      } finally {
        if (isLatestSuggestionRequest(requestId, latestSuggestionRequestIdRef.current)) {
          setAiSuggesting(false);
        }
        if (suggestionRequestInFlightRef.current?.id === requestId) {
          suggestionRequestInFlightRef.current = null;
        }
      }
    })();

    suggestionRequestInFlightRef.current = { id: requestId, promise: request };
  }

  function applyTitleSuggestion(suggestedTitle: string) {
    latestSuggestionRequestIdRef.current += 1;
    suggestionRequestInFlightRef.current = null;
    setAiSuggesting(false);
    const detected = detectCategory(suggestedTitle);
    setTitle(suggestedTitle);
    setTitleSuggestionsVisible(false);
    setActiveTitleSuggestion(0);
    if (!detected) return;
    setDescription(detected.description);
    if (budgetOverride === null) setBudgetOverride(budget.trim() || String(suggestBudget(detected.category, suggestedTitle, detected.budget, travelEstimate?.miles)));
    setDetectedCategory(detected.category);
    setCategoryOverridden(false);
    setAiSuggested(true);
  }

  async function handleAddPhotos() {
    const result = await launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      quality: 0.7,
      selectionLimit: Math.max(0, 3 - selectedImages.length),
    });
    if ((result as any).canceled || (result as any).status === "cancelled") {
      return;
    }
    const assets = result.assets;
    if (!assets?.length) return;
    const newUris = assets
      .filter((a) => {
        const sizeMB = (a.fileSize || 0) / (1024 * 1024);
        return sizeMB <= 5;
      })
      .map((a) => a.uri);
    setSelectedImages((prev) => [...prev, ...newUris].slice(0, 3));
  }

  function handleRemoveImage(index: number) {
    setSelectedImages((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSelectCategory(category: Category) {
    setDetectedCategory(category);
    setCategoryOverridden(true);
  }

  async function submitJob(parsedBudget: number) {
    if (submitting.current !== "idle" || posting || postedJobId) return;
    submitting.current = "saving";
    try {
      setPosting(true);
      setPostError(null);
      setPostSuccess(null);
      const postcodeValue = normalizePostcodeDistrict(locationPostcode);
      await doPost(postcodeValue, parsedBudget);
    } catch (err: any) {
      const message = err?.message || "Something went wrong.";
      if (submitting.current === "saving") submitting.current = "idle";
      setPostError(message);
      Alert.alert("Could not post", message);
    } finally {
      setPosting(false);
    }
  }

  async function doPost(postcodeValue: string, parsedBudget: number) {
    const job = await postJob({
      title: title.trim(),
      description: description.trim(),
      budget_gbp: parsedBudget,
      postcode: postcodeValue,
      category: detectedCategory,
      urgency,
      tools_supplied: toolsSupplied,
      preferred_start_at: getValidPreferredStartAt(preferredTime),
      ...(showPostcodes ? { collectionPostcode: fromPostcode, deliveryPostcode: toPostcode } : {}),
    });
    submitting.current = "posted";
    setPostedJobId(job.id);
    let photoCount = 0;
    if (selectedImages.length > 0) {
      try {
        const uploadedPhotos = await uploadJobPhotos(job.id, selectedImages);
        photoCount = uploadedPhotos.length;
      } catch (error: any) {
        const message = error?.message || "Photos could not be uploaded.";
        setPostError(`Job posted, but photos were not uploaded: ${message}`);
        Alert.alert("Job posted", `Your job is live, but photos were not uploaded: ${message}`);
        router.replace(`/app/job/${job.id}`);
        return;
      }
    }
    setPostSuccess(photoCount > 0 ? `Job posted with ${photoCount} photo${photoCount === 1 ? "" : "s"}. Opening the job now...` : "Job posted. Opening the job now...");
    Alert.alert("Job posted", photoCount > 0 ? `Your job is live with ${photoCount} photo${photoCount === 1 ? "" : "s"}.` : "Your job is now live for nearby workers to see.");
    router.replace(`/app/job/${job.id}`);
  }

  async function handlePost() {
    setPostError(null);
    if (!currentUserId) {
      setPostError("Sign in before posting a job.");
      Alert.alert("Sign in required", "Sign in before posting a job.");
      return;
    }
    if (!title.trim() || !description.trim() || !budget.trim()) {
      setPostError("Fill in title, description, and budget.");
      Alert.alert("Missing details", "Fill in title, description, and budget.");
      return;
    }
    if (!locationPostcode.trim()) {
      setPostError("Add the first part of the job postcode, for example DN11 or S80.");
      Alert.alert("Job area required", "Add the first part of the job postcode, for example DN11 or S80.");
      return;
    }
    if (!isValidPostcodeDistrict(locationPostcode)) {
      setPostError("Enter a valid postcode area, for example DN11, S80, or LS1.");
      Alert.alert("Check job area", "Enter a valid postcode area, for example DN11, S80, or LS1.");
      return;
    }
    if (hasPrivateDetails(title) || hasPrivateDetails(description)) {
      setPostError(privacyHint);
      Alert.alert("Check your public details", privacyHint);
      return;
    }
    if (preferredTime.trim() && !getValidPreferredStartAt(preferredTime)) {
      const hint = "Use day/month/year and a 24-hour time, such as 25/12/2030 14:30, or leave it blank.";
      setPostError(hint);
      Alert.alert("Check the preferred time", hint);
      return;
    }
    const parsedBudget = parseBudget(budget);
    if (parsedBudget === null) {
      setPostError(budgetHint);
      Alert.alert("Invalid budget", budgetHint);
      return;
    }
    if (moderationBlock) {
      setPostError(moderationBlock);
      Alert.alert("Post not allowed", moderationBlock);
      return;
    }
    if (showPostcodes) {
      if (!fromPostcode.trim() || !toPostcode.trim()) {
        setPostError("Moving jobs need from and to postcode areas so workers can estimate distance.");
        Alert.alert("Postcode areas required", "Moving jobs need from and to postcode areas so workers can estimate distance.");
        return;
      }
      if (!isValidPostcodeDistrict(fromPostcode) || !isValidPostcodeDistrict(toPostcode)) {
        setPostError("Use the first part of each postcode, for example DN11 or S80.");
        Alert.alert("Check postcode areas", "Use the first part of each postcode, for example DN11 or S80.");
        return;
      }
    }
    const safetyResult = checkJobSafety({ title, description });
    if (safetyResult.action === "block") {
      const message = safetyResult.reason || "This job is not allowed on FEN.";
      setPostError(message);
      Alert.alert("Post not allowed", message);
      return;
    }
    if (safetyResult.action === "warn") {
      const warning = "FEN is for one-off local help, not professional service adverts or regulated trade work.";
      setPostError(`${warning} Please rewrite it as a one-off help request.`);
      Alert.alert(
        "Rewrite needed",
        `${warning} Please rewrite it as a one-off help request.`
      );
      return;
    }
    const modResult = scoreBusinessAdRisk({ title, description });
    if (modResult.action === "block") {
      setPostError("This looks like business advertising. FEN is for local one-off jobs, not commercial promotion.");
      Alert.alert(
        "Post not allowed",
        "This looks like business advertising. FEN is for local one-off jobs, not commercial promotion."
      );
      return;
    }
    if (modResult.action === "warn") {
      setPostError("Your post may include service-advert wording. Please rewrite it as a one-off local job or help request.");
      confirmAction({
        title: "Check your post",
        message: "Your post may include service-advert wording. If this is genuinely a one-off help request, you can continue. Otherwise, rewrite it first.",
        confirmText: "Post anyway",
        cancelText: "Cancel",
        onConfirm: () => submitJob(parsedBudget),
      });
      return;
    }
    const spamResult = await checkRepeatPosting(title, description);
    if (spamResult.action === "block") {
      setPostError("This post appears to be a repeat or spam repost of a recent listing.");
      Alert.alert(
        "Post not allowed",
        "This post appears to be a repeat or spam repost of a recent listing."
      );
      return;
    }
    if (spamResult.action === "warn") {
      setPostError("This looks very similar to one of your recent posts. Only repost if this is genuinely a new job.");
      confirmAction({
        title: "Similar to recent posts",
        message: "This looks very similar to one of your recent posts. Please only repost if this is genuinely a new job.",
        confirmText: "Post anyway",
        cancelText: "Edit",
        onConfirm: () => submitJob(parsedBudget),
      });
      return;
    }
    await submitJob(parsedBudget);
  }

  const canPost = title.trim() && description.trim() && budget.trim() && isValidPostcodeDistrict(locationPostcode) && !moderationBlock && (!showPostcodes || (isValidPostcodeDistrict(fromPostcode) && isValidPostcodeDistrict(toPostcode))) && !locating && !posting && !postedJobId;

  if (!authChecked) {
    return <LoadingState text="Checking sign in..." fullScreen />;
  }

  if (!currentUserId) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <SignInRequired title="Sign in to post" text="You need to sign in before creating a job on FEN." />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <BrandedScene variant="outreach" />
      <Text style={styles.title}>Post a job</Text>
      <Text style={styles.subtitle}>Describe what you need, where and how much you’ll pay.</Text>
      <FeedbackNotice type="info" text="You can ask for a one-off local need too: ‘Does anyone have a drill I can borrow for one day? I can pay £10.’ Use Other for borrowing requests. Agree the item’s condition, safe use, collection, return time and responsibility for loss or damage in private before proceeding. FEN does not insure items or hold deposits." />
      <FeedbackNotice type="info" text="Clear task details help nearby FEN helpers decide if they can apply." />

      <View style={styles.categorySection}>
        <Text style={styles.label}>Describe your job (optional)</Text>
        <TextInput
          accessibilityLabel="Describe your job"
          placeholder="Can someone walk my dog tomorrow? I can pay 10 pounds."
          placeholderTextColor={theme.colors.placeholder}
          style={[styles.input, styles.textArea]}
          multiline
          textAlignVertical="top"
          maxLength={1200}
          value={draftInput}
          onChangeText={(text: string) => { setDraftInput(text); setDraftStatus(null); }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !draftInput.trim() || posting || !!postedJobId }}
          style={[styles.aiButton, (!draftInput.trim() || posting || !!postedJobId) && styles.disabledButton]}
          disabled={!draftInput.trim() || posting || !!postedJobId}
          onPress={handleFillDraft}
        >
          <Ionicons name="document-text-outline" size={16} color={theme.colors.accent} />
          <Text style={styles.aiButtonText}>Fill in draft</Text>
        </Pressable>
        {draftStatus && (
          <View accessibilityLiveRegion="polite">
            <FeedbackNotice type={draftStatus.type} text={draftStatus.text} />
          </View>
        )}
      </View>

      <TextInput
        accessibilityLabel="Job title"
        placeholder="Job title"
        placeholderTextColor={theme.colors.placeholder}
        style={styles.input}
        value={title}
        onFocus={() => setTitleSuggestionsVisible(true)}
        onBlur={() => setTitleSuggestionsVisible(false)}
        onChangeText={(text: string) => {
          handleTitleChange(text);
          setActiveTitleSuggestion(0);
        }}
        onKeyPress={({ nativeEvent }: { nativeEvent: { key: string } }) => {
          if (!titleSuggestionsVisible || titleSuggestions.length === 0) return;
          if (nativeEvent.key === "ArrowDown") {
            setActiveTitleSuggestion((current) => (current + 1) % titleSuggestions.length);
          } else if (nativeEvent.key === "ArrowUp") {
            setActiveTitleSuggestion((current) => (current - 1 + titleSuggestions.length) % titleSuggestions.length);
          } else if (nativeEvent.key === "Enter") {
            applyTitleSuggestion(titleSuggestions[activeTitleSuggestion]);
          } else if (nativeEvent.key === "Escape") {
            setTitleSuggestionsVisible(false);
          }
        }}
      />

      {titleSuggestionsVisible && titleSuggestions.length > 0 ? (
        <View style={styles.suggestionList}>
          {titleSuggestions.map((suggestion, index) => (
            <Pressable
              key={suggestion}
              style={[styles.suggestionItem, index === activeTitleSuggestion && styles.suggestionItemActive]}
              onPressIn={() => applyTitleSuggestion(suggestion)}
            >
              <Text style={styles.suggestionText}>{suggestion}</Text>
              <Text style={styles.suggestionCategory}>{SUGGESTIONS[suggestion].category}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {detectedCategory !== "Other" && (
        <View style={styles.catBadge}>
          <Ionicons name="pricetag" size={14} color={theme.colors.accent} />
          <Text style={styles.catBadgeText}>{detectedCategory}</Text>
        </View>
      )}

      <View style={styles.categorySection}>
        <Text style={styles.label}>Category</Text>
        <View style={styles.categoryRow}>
          {CATEGORY_OPTIONS.map((category) => (
            <Pressable
              key={category}
              accessibilityRole="radio"
              accessibilityState={{ checked: detectedCategory === category, disabled: posting }}
              style={[styles.categoryChip, detectedCategory === category && styles.categoryChipActive]}
              onPress={() => handleSelectCategory(category)}
              disabled={posting}
            >
              <Text style={[styles.categoryChipText, detectedCategory === category && styles.categoryChipTextActive]}>
                {category}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Pressable style={[styles.aiButton, aiSuggesting && styles.disabledButton]} onPress={handleAiSuggest} disabled={aiSuggesting}>
        {aiSuggesting ? (
          <ActivityIndicator size="small" color={theme.colors.accent} />
        ) : (
          <>
            <Ionicons name="sparkles" size={16} color={theme.colors.accent} />
            <Text style={styles.aiButtonText}>Suggest description &amp; budget</Text>
          </>
        )}
      </Pressable>

      <TextInput
        accessibilityLabel="Job description"
        placeholder="Description"
        placeholderTextColor={theme.colors.placeholder}
        style={[styles.input, styles.textArea, aiSuggested && styles.aiFilled]}
        multiline
        textAlignVertical="top"
        value={description}
        onChangeText={(text: string) => { setDescription(text); setAiSuggested(false); }}
      />

      {moderationWarning && (
        <FeedbackNotice type="warning" text={moderationWarning} />
      )}
      {moderationBlock && (
        <FeedbackNotice type="error" text={moderationBlock} />
      )}

      <Text style={styles.postcodeHint}>Total pay for this job, for example £7.50. You can change any suggestion.</Text>
      <TextInput accessibilityLabel="Budget in GBP" placeholder="Budget in GBP" placeholderTextColor={theme.colors.placeholder} style={[styles.input, aiSuggested && styles.aiFilled]} keyboardType="decimal-pad" value={budget} onChangeText={(text: string) => { setBudgetOverride(text); setAiSuggested(false); }} />
      {budgetOverride === null && inferredBudget ? (
        <Text style={styles.postcodeHint}>From your description. Check the price before posting.</Text>
      ) : null}

      <TextInput
        placeholder="Where is the job? First part of postcode only"
        placeholderTextColor={theme.colors.placeholder}
        style={styles.input}
        autoCapitalize="characters"
        value={locationPostcode}
        accessibilityLabel="Job postcode area"
        onChangeText={handleLocationChange}
      />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: locating || posting || !!postedJobId, busy: locating }} style={[styles.aiButton, (locating || posting || !!postedJobId) && styles.disabledButton]} onPress={handleUseLocation} disabled={locating || posting || !!postedJobId}>
        {locating ? <ActivityIndicator size="small" color={theme.colors.accent} /> : <Ionicons name="locate-outline" size={16} color={theme.colors.accent} />}
        <Text style={styles.aiButtonText}>{locating ? "Finding postcode area..." : "Use my location"}</Text>
      </Pressable>
      {locationError ? <View accessibilityLiveRegion="polite"><FeedbackNotice type="warning" text={locationError} /></View> : null}
      <Text style={styles.postcodeHint}>Use only the outward code, such as DN11, S80, or LS1. Exact addresses stay out of the public listing.</Text>
      <Text style={styles.postcodeHint}>Location lookup shares an approximate position with Postcodes.io. Check the area matches the job.</Text>

      {showPostcodes ? (
        <>
          <TextInput accessibilityLabel="Collection postcode area" placeholder="From postcode area" placeholderTextColor={theme.colors.placeholder} style={styles.input} autoCapitalize="characters" value={fromPostcode} onChangeText={setFromPostcode} />
          <TextInput accessibilityLabel="Delivery postcode area" placeholder="To postcode area" placeholderTextColor={theme.colors.placeholder} style={styles.input} autoCapitalize="characters" value={toPostcode} onChangeText={setToPostcode} />
          {movingEstimate ? (
            <View style={styles.estimateCard}>
              <Ionicons name="navigate" size={14} color={theme.colors.accent} />
              <Text style={styles.estimateText}>Suggested offer: {movingEstimate.estimate} · {movingEstimate.distance} · {movingEstimate.time}. Based on postcode areas, not an exact route.</Text>
            </View>
          ) : travelEstimateStatus ? (
            <Text style={styles.postcodeHint}>{travelEstimateStatus}</Text>
          ) : (
            <Text style={styles.postcodeHint}>Enter both postcode areas to see an estimated price. Exact addresses can be agreed in messages.</Text>
          )}
        </>
      ) : null}

      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={styles.label}>Urgency</Text>
          <View style={styles.pillRow}>
            {(["Need now", "Today", "Flexible"] as Urgency[]).map((u) => (
              <Pressable key={u} accessibilityRole="radio" accessibilityState={{ checked: urgency === u }} style={[urgency === u ? styles.pillActive : styles.pill]} onPress={() => { setUrgency(u); setUrgencySelected(true); }}>
                <Text style={urgency === u ? styles.pillActiveText : styles.pillText}>{u}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>

      <Text style={styles.postcodeHint}>Optional date and time, for example 25/12/2030 14:30.</Text>
      <TextInput accessibilityLabel="Preferred time (optional)" placeholder="Preferred time (optional)" placeholderTextColor={theme.colors.placeholder} style={styles.input} value={preferredTime} onChangeText={setPreferredTime} />

      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <Text style={styles.label}>Tools supplied</Text>
          <Text style={styles.small}>Turn on if the worker does not need to bring tools.</Text>
        </View>
        <Switch accessibilityLabel="Tools supplied" value={toolsSupplied} onValueChange={setToolsSupplied} thumbColor={theme.colors.accent} trackColor={{ false: theme.colors.borderStrong, true: theme.colors.accent }} />
      </View>

      {selectedImages.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.thumbScroll}>
          {selectedImages.map((uri, i) => (
            <View key={uri} style={styles.thumbWrap}>
              <Image source={{ uri }} style={styles.thumb} />
              <Pressable style={styles.thumbRemove} onPress={() => handleRemoveImage(i)}>
                <Ionicons name="close-circle" size={20} color={theme.colors.accent} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}

      {selectedImages.length < 3 && (
        <Pressable style={styles.addPhotosButton} onPress={handleAddPhotos} disabled={posting}>
          <Ionicons name="camera-outline" size={18} color={theme.colors.accent} />
          <Text style={styles.addPhotosText}>Add photos (optional)</Text>
        </Pressable>
      )}

      {postError && (
        <FeedbackNotice type="error" text={postError} />
      )}
      {postSuccess && (
        <FeedbackNotice type="success" text={postSuccess} />
      )}

      <Text style={styles.photoHint}>Check photos for addresses, faces and personal details. Avoid logos and adverts.</Text>
      {selectedImages.length > 0 ? (
        <Text style={styles.photoNotice}>Selected photos will upload when you post the job.</Text>
      ) : null}

      <View style={styles.notice}>
        <Text style={styles.noticeTitle}>Suggestions are guidance only</Text>
        <Text style={styles.noticeText}>Agree the job, price and payment with your helper. FEN does not handle payments.</Text>
      </View>

      <FeedbackNotice
        type="info"
        text="FEN is for local one-off jobs and immediate help requests. Business advertising or repeated service promotion is not allowed."
      />

      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !canPost, busy: posting }} style={[styles.primaryButton, !canPost && styles.disabledButton]} onPress={handlePost} disabled={!canPost}>
        {posting ? (
          <ActivityIndicator size="small" color={theme.colors.accentText} />
        ) : (
              <Text style={styles.primaryButtonText}>{postedJobId ? "Job posted" : "Post job"}</Text>
            )}
      </Pressable>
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
    maxWidth: 760,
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
  catBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignSelf: "flex-start",
    gap: 6,
  },
  catBadgeText: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  categorySection: {
    gap: 10,
  },
  categoryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  categoryChip: {
    backgroundColor: theme.colors.chipBg,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: "100%",
  },
  categoryChipActive: {
    backgroundColor: theme.colors.chipActiveBg,
    borderColor: theme.colors.accent,
  },
  categoryChipText: {
    color: theme.colors.muted,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: "700",
  },
  categoryChipTextActive: {
    color: theme.colors.text,
    fontWeight: "800",
  },
  aiButton: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    gap: 8,
  },
  aiButtonText: {
    color: theme.colors.accent,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 1,
  },
  aiFilled: {
    borderColor: theme.colors.borderStrong,
  },
  input: {
    backgroundColor: theme.colors.inputBg,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 15,
    color: theme.colors.text,
    fontSize: 16,
  },
  suggestionList: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    marginTop: -8,
    overflow: "hidden",
  },
  suggestionItem: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomColor: theme.colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  suggestionItemActive: {
    backgroundColor: theme.colors.surfaceAlt,
  },
  suggestionText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  suggestionCategory: {
    color: theme.colors.muted,
    fontSize: 12,
    marginTop: 2,
  },
  textArea: {
    minHeight: 110,
  },
  estimateCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  estimateText: {
    color: theme.colors.accent,
    fontSize: 14,
    fontWeight: "700",
    flex: 1,
    minWidth: 0,
  },
  postcodeHint: {
    color: theme.colors.subtle,
    fontSize: 13,
    fontStyle: "italic",
  },
  row: {
    gap: 10,
  },
  flex: {
    flex: 1,
  },
  label: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "700",
    marginBottom: 10,
  },
  small: {
    color: theme.colors.muted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  pill: {
    backgroundColor: theme.colors.chipBg,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  pillText: {
    color: theme.colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  pillActive: {
    backgroundColor: theme.colors.chipActiveBg,
    borderColor: theme.colors.accent,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  pillActiveText: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "800",
  },
  switchRow: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
  },
  notice: {
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  noticeTitle: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "800",
  },
  noticeText: {
    color: theme.colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  modWarning: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.colors.warningBg,
    borderWidth: 1,
    borderColor: theme.colors.warning,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  modWarningText: {
    color: theme.colors.warningText,
    fontSize: 13,
    flex: 1,
    lineHeight: 18,
  },
  warningText: {
    color: theme.colors.warningText,
    marginTop: 6,
    fontSize: 13,
  },
  blockText: {
    color: theme.colors.dangerText,
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.danger,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 18,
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
    fontWeight: "700",
  },
  policyNotice: {
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  photoHint: {
    color: theme.colors.subtle,
    fontSize: 13,
    fontStyle: "italic",
    marginTop: -6,
  },
  photoNotice: {
    color: theme.colors.dangerText,
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.danger,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 18,
  },
  thumbScroll: {
    flexDirection: "row",
    gap: 10,
  },
  thumbWrap: {
    position: "relative",
    width: 80,
    height: 80,
    borderRadius: 12,
    overflow: "visible",
  },
  thumb: {
    width: 80,
    height: 80,
    borderRadius: 12,
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  thumbRemove: {
    position: "absolute",
    top: -8,
    right: -8,
    backgroundColor: theme.colors.bg,
    borderRadius: 10,
  },
  addPhotosButton: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.borderStrong,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 12,
    gap: 8,
  },
  addPhotosText: {
    color: theme.colors.accent,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  policyText: {
    color: theme.colors.subtle,
    fontSize: 13,
    lineHeight: 19,
  },
  primaryButton: {
    backgroundColor: theme.colors.accent,
    borderRadius: 16,
    paddingVertical: 16,
    marginTop: 4,
  },
  disabledButton: {
    opacity: 0.5,
  },
  primaryButtonText: {
    color: theme.colors.accentText,
    textAlign: "center",
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "800",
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
    fontSize: 15,
    marginTop: 12,
  },
  });
}
