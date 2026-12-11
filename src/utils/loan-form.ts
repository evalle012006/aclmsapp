// Bridge to lms's shared loan-engine (synced into src/lib/loan-engine).
import * as engine from "@/lib/loan-engine";
import { resolveLoanCycle as rlc } from "@/lib/loan-cycle";
import { resolveWeeklyScheduleType as rws } from "@/lib/weekly-schedule";
import moment from "moment";

export const L: any = engine;
export const resolveLoanCycle: (loans: any[]) => number = rlc as any;
export const resolveWeeklyScheduleType: (group: any, fallback?: string) => "standard" | "accelerated" | null = rws as any;

export type ClientType = "pending" | "advance" | "active" | "offset";

// Same labels as the web's CLIENT_TYPES.
export const CLIENT_TYPES: { value: ClientType; label: string }[] = [
  { value: "pending", label: "Prospect" },
  { value: "advance", label: "Reloan" },
  { value: "active", label: "Pending" },
  { value: "offset", label: "Balik" },
];

// The web shows a calendar limited to minDate..maxDate with weekends turned off
// (DatePicker2's isWeekday); the app lists those same days.
export function releaseDays(minDate: Date, maxDate: Date): string[] {
  const out: string[] = [];
  const d = moment(minDate).startOf("day");
  const end = moment(maxDate).startOf("day");
  while (d.isSameOrBefore(end)) {
    if (d.day() !== 0 && d.day() !== 6) out.push(d.format("YYYY-MM-DD"));
    d.add(1, "day");
  }
  return out;
}
