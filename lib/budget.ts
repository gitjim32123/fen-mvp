// The jobs column is numeric(10,2). Never round a person's offer to fit.
export const budgetHint = "Enter a price from £0.01 to £99,999,999.99, for example £7.50. Leave out thousands separators.";

export function parseBudget(input: string): number | null {
  const match = input.trim().match(/^£?\s*(\d{1,8})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const pence = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return pence > 0 ? pence / 100 : null;
}
