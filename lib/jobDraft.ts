import type { JobCategory } from "./categories";

const FULL_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/gi;
const DISTRICT = /\b[A-Z]{1,2}\d[A-Z\d]?\b/g;
const DISTRICT_WITH_CONTEXT = /\b(?:in|near|at|around|from|to|postcode(?: area)?(?: is)?)\s+([a-z]{1,2}\d[a-z\d]?)\b/gi;
const PRIVATE_DETAILS = /\b(?:flat|apartment|unit|door|room)\s+(?:no\.?\s*)?\d+\b|\b\d{1,5}[a-z]?\s+(?:[a-z][a-z'-]*\s+){1,4}(?:road|street|lane|avenue|drive|close|way|court|place|crescent|grove|terrace|row)\b|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:\+44\s?\(?0?\)?|0)(?:[\s().-]*\d){9,10}\b/i;
export function hasPrivateDetails(text: string) {
  return PRIVATE_DETAILS.test(text) || new RegExp(FULL_POSTCODE.source, "i").test(text);
}

export const privacyHint = "Remove phone numbers, email addresses, street addresses and full postcodes. Use just the postcode area, such as DN11.";

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, "one hundred": 100, hundred: 100,
};

const CATEGORY_RULES: [JobCategory, RegExp][] = [
  ["Other", /\b(?:borrow|borrowing)\b/i],
  ["Dog Walking", /\b(?:walk\b.{0,28}\b(?:dog|puppy)|(?:dog|puppy) walk(?:ing)?)\b/i],
  ["Shopping & Errands", /\b(?:bins?|shopping|groceries|pop to the shops?|pick up (?:some |my )?milk|keep an eye out for|look out for)\b/i],
  ["Garden & Outdoor", /\b(?:gardening|mow|cut (?:my |the )?grass|lawn|weeding|hedge)\b/i],
  ["Moving / lifting", /\b(?:move|lift|carry)\b.{0,45}\b(?:sofa|bed|fridge|wardrobe|boxes|furniture)\b/i],
  ["Delivery / collection", /\b(?:deliver|delivery|collect|pick up|drop off)\b/i],
  ["Cleaning", /\b(?:clean|cleaning|hoover|vacuum)\b/i],
  ["Assembly", /\b(?:assemble|assembly|flat[- ]pack)\b/i],
  ["Decorating & Basic DIY", /\b(?:paint|painting|decorate|decorating|diy)\b/i],
  ["Coding & Tech Help", /\b(?:computer|laptop|wi[- ]?fi|coding)\b/i],
];

export function inferJobBudget(text: string) {
  const amount = String.raw`\d+(?:\.\d{1,2})?`;
  const word = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join("|");
  const valuePattern = `${amount}|(?:${word})(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?`;
  const currency = new RegExp(`(?:\\u00a3|\\bGBP)\\s*(${amount})(?!\\d|[.,]\\d)|\\b(${valuePattern})\\s*(?:pounds?|quid|GBP)\\b`, "gi");
  const matches = [...text.matchAll(currency)];
  const plain = new RegExp(`\\b(?:i(?:\\s+(?:can|will)|['\\u2019]ll)\\s+pay(?:\\s+you)?|(?:my\\s+)?budget(?:\\s+is|\\s*[:=])|can\\s+pay(?:\\s+you)?)\\s+(${valuePattern})\\b(?!\\d|[.,]\\d)`, "gi");
  const candidates = matches.map(([match, prefix, suffix], index) => ({ match, amount: prefix || suffix, start: matches[index].index ?? 0 }));
  for (const found of text.matchAll(/\ba\s+(?:fiver|tenner)\b/gi)) {
    candidates.push({ match: found[0], amount: /tenner/i.test(found[0]) ? "10" : "5", start: found.index ?? 0 });
  }
  for (const found of text.matchAll(plain)) {
    const [phrase, raw] = found;
    const start = (found.index ?? 0) + phrase.length - raw.length;
    if (!candidates.some((candidate) => start >= candidate.start && start < candidate.start + candidate.match.length)) {
      candidates.push({ match: raw, amount: raw, start });
    }
  }
  if (candidates.length !== 1) return "";
  const { match, amount: rawAmount, start } = candidates[0];
  const before = text.slice(0, start);
  const after = text.slice(start + match.length);
  // A recurring offer may be a rate, not the total for the job.
  const repeat = /\b(?:daily|weekly|fortnightly|monthly|hourly|every\s+(?:(?:other|\d+|two|three|four)\s+)?(?:days?|weeks?|fortnights?|months?|hours?|mornings?|evenings?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?))\b/i;
  if (/^\s*(?:(?:per|an?|each)\s+|\/\s*)(?:h|hrs?|hours?|days?|weeks?|months?|fortnights?|miles?|visits?|times?|trips?|jobs?|walks?)\b/i.test(after)) return "";
  // A second amount in pence or a spoken fraction changes the price.
  if (/^\s*(?:and\s+)?(?:\d+\s*(?:p\b|pence\b)|(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|a half)\b|point\b)/i.test(after)) return "";
  const explicitTotal = /^\s*(?:in\s+)?total\b/i.test(after)
    || /\btotal\s+budget\s*(?:is|[:=])?\s*$/i.test(before);
  if (repeat.test(text) && !explicitTotal) return "";
  if (/\b(?:fiver|tenner)\b/i.test(match) && !/^\s*[.!?]?\s*$/.test(after)) return "";
  if (/[+\-\d.]\s*$/.test(before) || /\b(?:about|around|roughly|maybe|between|under|over|up to|at least|at most|not|instead of|\d\s+(?:to|or|and))\s*$/i.test(before)) return "";
  if (!/\b(?:offer(?:ing)?|budget|pay|for|paying)(?:\s*(?:is|of|you|someone|:|=))*\s*$/i.test(before)) return "";
  if (/\b(?:no|not|cannot|can't|won't|don't|cant|wont|dont)\b[^.!?;]*$/i.test(before)) return "";
  if (/^\s*(?:[-\u2013\u2014]|[.,]\d|(?:each|minutes?|hours?|days?|miles?|euros?|dollars?)\b)/i.test(after)) return "";
  if (new RegExp(`^\\s*(?:to|or|and|actually)\\s+(?:\\u00a3\\s*)?(?:${valuePattern})\\b`, "i").test(after)) return "";
  const raw = rawAmount.toLowerCase().replace(/-/g, " ");
  const compound = raw.match(/^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (\w+)$/);
  const value = compound ? NUMBER_WORDS[compound[1]] + NUMBER_WORDS[compound[2]] : (NUMBER_WORDS[raw] ?? Number(raw));
  // Leave very small spoken amounts for manual confirmation.
  return Number.isFinite(value) && value >= 2.5 && value <= 99999999.99 ? String(value) : "";
}

function getPreferredTime(text: string, now: Date) {
  const matches = [...text.matchAll(/\b(today|tomorrow)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi)];
  if (matches.length !== 1) return "";
  const [match, day, hours, minutes = "0", period] = matches[0];
  const start = matches[0].index ?? 0;
  const before = text.slice(0, start);
  const after = text.slice(start + match.length);
  if (/\b(?:not|maybe|around|about|before|after)\s*$/i.test(before)) return "";
  if (/^\s*(?:or\b|to\b|[-\u2013\u2014])/.test(after)) return "";
  if (+hours < 1 || +hours > 12 || +minutes > 59) return "";
  const date = new Date(now);
  if (day.toLowerCase() === "tomorrow") date.setDate(date.getDate() + 1);
  const hour = (+hours % 12) + (period.toLowerCase() === "pm" ? 12 : 0);
  date.setHours(hour, +minutes, 0, 0);
  if (date <= now || date.getHours() !== hour || date.getMinutes() !== +minutes) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(hour)}:${pad(+minutes)}`;
}

export function buildJobDraft(input: string, now = new Date()) {
  const description = input.trim().replace(/\s+/g, " ").replace(FULL_POSTCODE, (_match, area: string) => area.toUpperCase());
  if (PRIVATE_DETAILS.test(description)) return { status: "private-details" } as const;

  const firstSentence = description.split(/[.!?](?:\s|$)/)[0];
  const task = firstSentence
    .replace(/^(?:hi[, ]+)?(?:(?:can|could|would) (?:somebody|someone|anyone|you)|i\s+(?:need|want)(?:\s+(?:somebody|someone)\s+to)?|i(?:'|\u2019)d like(?:\s+(?:somebody|someone)\s+to)?|looking for someone to)\s+/i, "")
    .replace(/^please\s+/i, "")
    .split(/[,;]?\s+\b(?:today|tomorrow|tonight|this (?:morning|afternoon|evening|weekend)|i can pay|i will pay|i['\u2019]ll pay|(?:in|near|at) [A-Z]{1,2}\d[A-Z\d]?\b)|\s+for\s+(?:\u00a3|a (?:fiver|tenner)\b)/i)[0]
    .trim();
  if (!/\p{L}/u.test(task) || task.length < 4) return { status: "empty" } as const;

  const title = (task.length > 70 ? task.slice(0, 71).replace(/\s+\S*$/, "").slice(0, 70) : task).replace(/[,;:]+$/, "");
  const areas = [...new Set([
    ...(description.match(DISTRICT) ?? []),
    ...Array.from(description.matchAll(DISTRICT_WITH_CONTEXT), (match) => match[1].toUpperCase()),
  ])];
  return {
    status: "ready",
    title: title.charAt(0).toUpperCase() + title.slice(1),
    description,
    budget: inferJobBudget(description),
    category: CATEGORY_RULES.find(([, pattern]) => pattern.test(task))?.[0],
    locationPostcode: areas.length === 1 ? areas[0] : "",
    preferredTime: getPreferredTime(description, now),
  } as const;
}
