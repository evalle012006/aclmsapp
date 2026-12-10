// Shared formatting helpers. Previously copy-pasted (with slightly different
// zero handling) into home, loans, payments and withdrawals.

export function peso(amount?: number | null): string {
  if (amount == null || Number.isNaN(amount)) return "—";
  return `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type DateStyle = "short" | "long" | "month" | "weekday";

export function formatDate(value?: string | null, style: DateStyle = "short"): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  switch (style) {
    case "long":
      return d.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
    case "month":
      return d.toLocaleDateString("en-PH", { year: "numeric", month: "long" });
    case "weekday":
      return d.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });
    default:
      return d.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
  }
}

// Same calendar day in the device's local time (clients are in the Philippines).
export function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// "daily" | "weekly" as stored. The same loanTerms number means days for a
// daily-collection loan and weeks for a weekly one.
export function paymentLabel(occurence?: string): string {
  return occurence === "weekly" ? "Weekly payment" : "Daily payment";
}

export function termUnit(occurence?: string, plural = true): string {
  const unit = occurence === "weekly" ? "week" : "day";
  return plural ? `${unit}s` : unit;
}

export function formatTerm(loanTerms?: number | null, occurence?: string): string {
  if (loanTerms == null) return "—";
  return `${loanTerms} ${termUnit(occurence)}`;
}

const LOAN_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  pending: "Waiting for release",
  completed: "Fully paid",
  closed: "Closed early",
};

export function loanStatusLabel(status?: string): string {
  if (!status) return "";
  return LOAN_STATUS_LABELS[status.toLowerCase()] ?? status.charAt(0).toUpperCase() + status.slice(1);
}

// Show only the last 4 characters of an ID number.
export function maskId(value?: string | null): string {
  if (!value) return "";
  const v = String(value);
  if (v.length <= 4) return v;
  return `${"•".repeat(Math.min(v.length - 4, 8))}${v.slice(-4)}`;
}
