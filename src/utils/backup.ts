/**
 * Backup / restore for all Solari data.
 *
 * Import used to wipe local storage before even looking at the file, so any
 * JSON file (even `{}`) erased all progress. Now a file is validated first,
 * the user confirms, and the swap is rolled back if it fails part-way.
 */

export const BACKUP_META_KEY = "__solariBackup";

/** Keys that must hold valid JSON for a backup to be considered sound. */
const CORE_JSON_KEYS: Record<string, "array" | "any"> = {
  userName: "any",
  startDateStr: "any",
  cycleLength: "any",
  studyDays: "array",
  milestones: "array",
  "saved-exams": "array",
};
/** At least one of these must be present, otherwise it isn't Solari data. */
const IDENTITY_KEYS = ["userName", "startDateStr", "saved-exams", "milestones"];

export type BackupSummary = {
  name: string | null;
  examCount: number;
  keyCount: number;
  exportedAt: string | null;
};

export type ParsedBackup =
  | { ok: true; data: Record<string, string>; summary: BackupSummary }
  | { ok: false; error: string };

export function collectBackup(appVersion: string): Record<string, string> {
  const data: Record<string, string> = {
    [BACKUP_META_KEY]: JSON.stringify({
      version: 1,
      appVersion,
      exportedAt: new Date().toISOString(),
    }),
  };
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key !== BACKUP_META_KEY)
      data[key] = localStorage.getItem(key) ?? "";
  }
  return data;
}

export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: "That file isn't valid JSON, so it can't be a Solari backup.",
    };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return { ok: false, error: "That file doesn't look like a Solari backup." };

  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.some(([, v]) => typeof v !== "string"))
    return {
      ok: false,
      error:
        "That file doesn't look like a Solari backup (unexpected data format).",
    };

  const all = Object.fromEntries(entries) as Record<string, string>;
  if (!IDENTITY_KEYS.some((k) => k in all))
    return { ok: false, error: "No Solari data was found in that file." };

  for (const [key, kind] of Object.entries(CORE_JSON_KEYS)) {
    if (!(key in all)) continue;
    try {
      const v = JSON.parse(all[key]);
      if (kind === "array" && !Array.isArray(v)) throw new Error();
    } catch {
      return {
        ok: false,
        error: `The backup is damaged: "${key}" couldn't be read.`,
      };
    }
  }

  let meta: { exportedAt?: string } | null = null;
  try {
    meta = all[BACKUP_META_KEY] ? JSON.parse(all[BACKUP_META_KEY]) : null;
  } catch {}

  // keys starting with "__" are backup metadata, not app data
  const data = Object.fromEntries(
    Object.entries(all).filter(([k]) => !k.startsWith("__")),
  );
  let name: string | null = null;
  try {
    name = data.userName ? JSON.parse(data.userName) : null;
  } catch {}
  let examCount = 0;
  try {
    examCount = data["saved-exams"]
      ? JSON.parse(data["saved-exams"]).length
      : 0;
  } catch {}

  return {
    ok: true,
    data,
    summary: {
      name: typeof name === "string" ? name : null,
      examCount,
      keyCount: Object.keys(data).length,
      exportedAt: meta?.exportedAt ?? null,
    },
  };
}

/**
 * Replaces all local data with `data`. If anything fails part-way the
 * previous data is restored, so a failed import never leaves the app empty.
 */
export function applyBackup(data: Record<string, string>): {
  ok: boolean;
  error?: string;
} {
  const snapshot: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k !== null) snapshot.push([k, localStorage.getItem(k) ?? ""]);
  }
  try {
    localStorage.clear();
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    return { ok: true };
  } catch {
    try {
      localStorage.clear();
      for (const [k, v] of snapshot) localStorage.setItem(k, v);
    } catch {}
    return {
      ok: false,
      error:
        "Couldn't import the backup (storage is full or unavailable). Your existing data was left untouched.",
    };
  }
}
