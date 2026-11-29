/**
 * Skipped ("excused") days.
 *
 * A skipped day behaves like a rest day for the streak, completion stats and
 * the "you should be resting" prompt, but it deliberately does NOT affect
 * the subject rotation: that is derived from weekday rest days only, so
 * skipping a day never silently changes the subject of any later day.
 */
import { loadJSON, saveJSON } from "./storage";
import { toISODate } from "./milestones";

const KEY = "skipped-days";
let cache: Set<string> | null = null;

function load(): Set<string> {
  if (!cache) {
    const raw = loadJSON<unknown>(KEY, []);
    cache = new Set(
      Array.isArray(raw)
        ? raw.filter((s): s is string => typeof s === "string")
        : [],
    );
  }
  return cache;
}

export function isSkipped(date: Date): boolean {
  return load().has(toISODate(date));
}

/** Marks or unmarks a day. Returns false if it could not be saved. */
export function setSkipped(date: Date, skipped: boolean): boolean {
  const set = load();
  const key = toISODate(date);
  const had = set.has(key);
  if (skipped) set.add(key);
  else set.delete(key);
  const ok = saveJSON(KEY, [...set].sort());
  if (!ok) {
    // keep memory and storage consistent
    if (had) set.add(key);
    else set.delete(key);
  }
  return ok;
}

/** True when the day needs no study (weekday rest day or skipped). */
export function isExcused(
  date: Date,
  studyDays: number[],
  isRestDay: (d: Date, studyDays: number[]) => boolean,
): boolean {
  return isRestDay(date, studyDays) || isSkipped(date);
}
