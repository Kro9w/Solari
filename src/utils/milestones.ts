/**
 * Milestone + exam-date helpers.
 *
 * Nothing here is hardcoded to a particular year: the exam year is chosen
 * during onboarding and every default is derived from it. The exam is
 * assumed to fall in September, defaulting to the first Monday and Tuesday
 * of that month. The app cannot know the official schedule, so users are
 * told to keep these dates updated.
 */

export type MilestoneData = {
  id: string;
  label: string;
  /** ISO date (YYYY-MM-DD) of the first day. "" = not set yet.
   *  Older saved data may hold free text such as "June 05 - August 04". */
  dateStr: string;
  /** ISO date of the last day, for multi-day milestones. */
  endDateStr?: string;
  color: string;
  bg: string;
};

export const EXAM_MONTH = 8; // September (0-indexed)
/** Furthest the exam year can be set: this year + 6. */
export const MAX_YEARS_AHEAD = 6;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const pad = (n: number) => String(n).padStart(2, "0");

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parses YYYY-MM-DD as a *local* date (avoids the UTC off-by-one). */
export function parseDateStr(s: string | undefined): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}

export function daysUntil(target: Date): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const t = new Date(target);
  t.setHours(0, 0, 0, 0);
  return Math.round((t.getTime() - now.getTime()) / 86400000);
}

export function currentYear(): number {
  return new Date().getFullYear();
}

/**
 * Earliest and latest selectable exam year. The earliest is the first year
 * whose September exam hasn't already passed — no past years are offered.
 */
export function examYearBounds(): { min: number; max: number } {
  return { min: suggestedExamYear(), max: currentYear() + MAX_YEARS_AHEAD };
}

export function firstMondayOfSeptember(year: number): Date {
  const first = new Date(year, EXAM_MONTH, 1);
  const offset = (1 - first.getDay() + 7) % 7; // Monday = 1
  return new Date(year, EXAM_MONTH, 1 + offset);
}

/** Default exam window: first Monday and Tuesday of September. */
export function defaultExamDates(year: number): {
  start: string;
  end: string;
} {
  const mon = firstMondayOfSeptember(year);
  const tue = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 1);
  return { start: toISODate(mon), end: toISODate(tue) };
}

/**
 * Sensible year to pre-select: this year, unless this year's default
 * exam date has already passed.
 */
export function suggestedExamYear(): number {
  const y = currentYear();
  return daysUntil(firstMondayOfSeptember(y)) >= 0 ? y : y + 1;
}

export function buildDefaultMilestones(examYear: number): MilestoneData[] {
  const { start, end } = defaultExamDates(examYear);
  return [
    {
      id: "exam",
      label: "CBLEL Exam",
      dateStr: start,
      endDateStr: end,
      color: "var(--accent)",
      bg: "var(--accent-bg)",
    },
  ];
}

// ── reading a milestone ──────────────────────────────────────

export type MilestoneStatus = {
  state: "unset" | "upcoming" | "today" | "ongoing" | "done" | "text";
  /** days until the first day (null when not applicable) */
  days: number | null;
  /** short label for badges and counters: "12d", "Today", "Done"... */
  label: string;
};

export function milestoneStatus(m: {
  dateStr: string;
  endDateStr?: string;
}): MilestoneStatus {
  if (!m.dateStr) return { state: "unset", days: null, label: "Set date" };
  const start = parseDateStr(m.dateStr);
  // legacy free-text value such as "June 05 - August 04"
  if (!start) return { state: "text", days: null, label: "Ongoing" };
  const end = parseDateStr(m.endDateStr) ?? start;
  const toStart = daysUntil(start);
  const toEnd = daysUntil(end);
  if (toStart > 0)
    return { state: "upcoming", days: toStart, label: `${toStart}d` };
  if (toEnd < 0) return { state: "done", days: toStart, label: "Done" };
  if (toStart === 0) return { state: "today", days: 0, label: "Today" };
  return { state: "ongoing", days: toStart, label: "Ongoing" };
}

/** "Sep 6, 2027" · "Sep 6–7, 2027" · "Aug 30 – Sep 2, 2027" */
export function formatMilestoneDate(
  m: { dateStr: string; endDateStr?: string },
  withYear = true,
): string {
  if (!m.dateStr) return "Date not set";
  const a = parseDateStr(m.dateStr);
  if (!a) return m.dateStr; // legacy free text
  const b = parseDateStr(m.endDateStr);
  const yr = (d: Date) => (withYear ? `, ${d.getFullYear()}` : "");
  if (!b || toISODate(a) === toISODate(b))
    return `${MONTHS[a.getMonth()]} ${a.getDate()}${yr(a)}`;
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth())
    return `${MONTHS[a.getMonth()]} ${a.getDate()}–${b.getDate()}${yr(b)}`;
  const left = `${MONTHS[a.getMonth()]} ${a.getDate()}${
    a.getFullYear() !== b.getFullYear() ? yr(a) : ""
  }`;
  return `${left} – ${MONTHS[b.getMonth()]} ${b.getDate()}${yr(b)}`;
}

/** "about 10 months" · "about 4.5 years" · "12 days" */
export function describeTimeAway(target: Date): string {
  const d = daysUntil(target);
  if (d < 0) return "already passed";
  if (d < 60) return `${d} day${d === 1 ? "" : "s"}`;
  if (d < 730) return `about ${Math.round(d / 30.44)} months`;
  const y = Math.round((d / 365.25) * 2) / 2;
  return `about ${y} years`;
}

/**
 * The registration window used to be hardcoded (and later an empty
 * placeholder). Drop it unless the user entered a real date themselves.
 */
export function dropStaleRegistration(list: MilestoneData[]): MilestoneData[] {
  return list.filter(
    (m) => m.id !== "registration" || !!parseDateStr(m.dateStr),
  );
}
