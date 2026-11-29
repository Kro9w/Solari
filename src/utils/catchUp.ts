/**
 * Catch-up: what is still open from the past week.
 *
 * Two kinds of "behind":
 *  - tasks you added to a past day and never ticked → can be moved to today
 *  - study days where no exam or quiz was logged   → can be excused (skipped)
 *
 * Recurring/prescription checklist items are intentionally not included:
 * they repeat every day, so an unfinished one isn't something to carry over.
 */
import { loadJSON, saveJSON } from "./storage";
import { isSkipped } from "./skipDays";
import { parseDateStr, toISODate } from "./milestones";

export const CATCH_UP_DAYS = 7;

export type OpenTask = {
  /** the day the task was originally planned for (YYYY-MM-DD) */
  date: string;
  task: {
    id: string;
    label: string;
    time?: string;
    note?: string;
    tag: "custom";
    custom: true;
  };
};

// per-day storage keys (same format the rest of the app uses)
const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
export const checksKey = (d: Date) => `checks-${ymd(d)}`;
export const customKey = (d: Date) => `custom-${ymd(d)}`;
const scoreKey = (d: Date) => `score-${ymd(d)}`;
const quizKey = (d: Date) => `quiz-completed-${ymd(d)}`;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Past days (not today), newest first, no earlier than the start date. */
function pastDays(today: Date, startDate: Date, days: number): Date[] {
  const t = startOfDay(today);
  const s = startOfDay(startDate);
  const out: Date[] = [];
  for (let i = 1; i <= days; i++) {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() - i);
    if (d >= s) out.push(d);
  }
  return out;
}

export function openTasks(
  today: Date,
  startDate: Date,
  days = CATCH_UP_DAYS,
): OpenTask[] {
  const result: OpenTask[] = [];
  for (const d of pastDays(today, startDate, days)) {
    const custom = loadJSON<OpenTask["task"][]>(customKey(d), []);
    if (!Array.isArray(custom) || custom.length === 0) continue;
    const checks = loadJSON<Record<string, boolean>>(checksKey(d), {});
    for (const task of custom) {
      if (task && typeof task.id === "string" && !checks[task.id])
        result.push({ date: toISODate(d), task });
    }
  }
  return result;
}

/**
 * Moves a task to today. The copy is written first, so a failed save can
 * never lose the task; the original is only removed once the copy exists.
 */
export function moveTaskToToday(item: OpenTask, today: Date): boolean {
  const from = parseDateStr(item.date);
  if (!from) return false;

  const when = from.toLocaleDateString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const note = item.task.note
    ? `Moved from ${when} · ${item.task.note}`
    : `Moved from ${when}`;
  const moved = {
    ...item.task,
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    note,
  };

  const todayList = loadJSON<unknown[]>(customKey(today), []);
  if (
    !saveJSON(customKey(today), [
      ...(Array.isArray(todayList) ? todayList : []),
      moved,
    ])
  )
    return false;

  const oldList = loadJSON<OpenTask["task"][]>(customKey(from), []);
  saveJSON(
    customKey(from),
    oldList.filter((t) => t.id !== item.task.id),
  );
  return true;
}

/** Past study days with no exam or quiz logged, that aren't already excused. */
export function missedStudyDays(
  today: Date,
  startDate: Date,
  studyDays: number[],
  days = CATCH_UP_DAYS,
): Date[] {
  return pastDays(today, startDate, days).filter((d) => {
    if (!studyDays.includes(d.getDay())) return false; // weekday rest day
    if (isSkipped(d)) return false;
    const score = loadJSON<number | null>(scoreKey(d), null);
    const quiz = loadJSON<boolean | null>(quizKey(d), null);
    return score === null && quiz === null;
  });
}
