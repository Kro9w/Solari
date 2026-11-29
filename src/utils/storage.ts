export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

/** Fired on `window` when a write to local storage fails. */
export const STORAGE_ERROR_EVENT = "solari:storage-error";

let lastStorageAlert = 0;
/** Tell the UI a save failed (throttled so a burst of writes shows one alert). */
export function reportStorageFailure(key: string) {
  const now = Date.now();
  if (now - lastStorageAlert < 15000) return;
  lastStorageAlert = now;
  window.dispatchEvent(
    new CustomEvent(STORAGE_ERROR_EVENT, { detail: { key } }),
  );
}

/** Returns false (and alerts the user) when the value could not be stored. */
export function saveJSON(key: string, val: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(val));
    return true;
  } catch {
    reportStorageFailure(key);
    return false;
  }
}

/** Approximate bytes used by this app's local storage (UTF-16 → 2 bytes/char). */
export function storageUsageBytes(): number {
  let chars = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k !== null)
        chars += k.length + (localStorage.getItem(k)?.length ?? 0);
    }
  } catch {}
  return chars * 2;
}

export function updateRecentlySeenQuestions(stems: string[]) {
  const MAX_HISTORY = 200;
  try {
    let recent = loadJSON<string[]>("recentlySeenQuestions", []);
    // Prepend new stems
    recent = [...stems, ...recent];
    // Keep unique
    recent = Array.from(new Set(recent));
    // Trim
    if (recent.length > MAX_HISTORY) {
      recent = recent.slice(0, MAX_HISTORY);
    }
    saveJSON("recentlySeenQuestions", recent);
  } catch {}
}
