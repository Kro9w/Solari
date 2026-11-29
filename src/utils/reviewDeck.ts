/**
 * Review deck: questions you missed (or weren't sure about) come back on a
 * Leitner schedule until you answer them confidently.
 *
 *   box:      0   1   2    3    4   → mastered (removed)
 *   interval: 1d  3d  7d   14d  30d
 *
 * - answered wrong            → back to box 0, due tomorrow
 * - right, but flagged unsure → stays in its box, due again after that box's interval
 * - right and sure            → moves up a box; after box 4 the card is retired
 *
 * Cards store the full question (stem + options), so they can be re-asked
 * without the original question file. The deck is capped so it can never
 * grow without bound in local storage.
 */
import { loadJSON, saveJSON } from "./storage";
import { toISODate, parseDateStr } from "./milestones";

export type DeckOption = { letter: string; text: string; correct: boolean };

export type ReviewCard = {
  id: string;
  stem: string;
  options: DeckOption[];
  explanation?: string;
  box: number;
  /** YYYY-MM-DD */
  due: string;
  lapses: number;
};

export type DeckInput = {
  stem: string;
  options: DeckOption[];
  explanation?: string;
  /** "wrong" starts at box 0; "unsure" (answered right but flagged) at box 1 */
  kind: "wrong" | "unsure";
};

export type ReviewOutcome = "wrong" | "unsure" | "right";

export const INTERVALS = [1, 3, 7, 14, 30];
export const MAX_CARDS = 500;
/** Cards shown per review session. */
export const REVIEW_BATCH = 20;

const KEY = "review-deck";

/** Small stable hash of the normalized stem (FNV-1a) used as the card id. */
export function cardId(stem: string): string {
  const s = stem.trim().toLowerCase().replace(/\s+/g, " ");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function addDays(date: Date, days: number): string {
  const d = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
  );
  return toISODate(d);
}

function validCard(c: any): c is ReviewCard {
  return (
    c &&
    typeof c.id === "string" &&
    typeof c.stem === "string" &&
    Array.isArray(c.options) &&
    c.options.length >= 2 &&
    typeof c.box === "number" &&
    typeof c.due === "string"
  );
}

export function loadDeck(): ReviewCard[] {
  const raw = loadJSON<unknown>(KEY, []);
  return Array.isArray(raw) ? raw.filter(validCard) : [];
}

function saveDeck(cards: ReviewCard[]): boolean {
  // keep the deck bounded: drop the most-learned cards first
  let list = cards;
  if (list.length > MAX_CARDS) {
    list = [...list]
      .sort((a, b) => a.box - b.box || a.due.localeCompare(b.due))
      .slice(0, MAX_CARDS);
  }
  return saveJSON(KEY, list);
}

/**
 * Adds missed / unsure questions. Existing cards are never duplicated:
 * a repeated miss resets the card to box 0; an "unsure" on a card already
 * in the deck changes nothing. Returns how many cards were added or reset.
 */
export function addToDeck(inputs: DeckInput[], today = new Date()): number {
  if (inputs.length === 0) return 0;
  const deck = loadDeck();
  const byId = new Map(deck.map((c) => [c.id, c]));
  let changed = 0;

  for (const input of inputs) {
    const id = cardId(input.stem);
    const existing = byId.get(id);
    if (existing) {
      if (input.kind === "wrong") {
        existing.box = 0;
        existing.due = addDays(today, INTERVALS[0]);
        existing.lapses += 1;
        changed++;
      }
      continue;
    }
    const box = input.kind === "wrong" ? 0 : 1;
    const card: ReviewCard = {
      id,
      stem: input.stem,
      options: input.options.map(({ letter, text, correct }) => ({
        letter,
        text,
        correct,
      })),
      explanation: input.explanation,
      box,
      due: addDays(today, INTERVALS[box]),
      lapses: 0,
    };
    byId.set(id, card);
    deck.push(card);
    changed++;
  }
  if (changed > 0) saveDeck(deck);
  return changed;
}

/** Cards due on or before `today`, oldest and least-learned first. */
export function dueCards(today = new Date()): ReviewCard[] {
  const t = toISODate(today);
  return loadDeck()
    .filter((c) => c.due <= t)
    .sort((a, b) => a.due.localeCompare(b.due) || a.box - b.box);
}

export function deckStats(today = new Date()): {
  total: number;
  due: number;
  nextDue: string | null;
} {
  const deck = loadDeck();
  const t = toISODate(today);
  const due = deck.filter((c) => c.due <= t).length;
  const upcoming = deck
    .filter((c) => c.due > t)
    .map((c) => c.due)
    .sort()[0];
  return { total: deck.length, due, nextDue: upcoming ?? null };
}

/** Schedules one card after an answer. Returns null when it is retired. */
export function gradeCard(
  card: ReviewCard,
  outcome: ReviewOutcome,
  today = new Date(),
): ReviewCard | null {
  if (outcome === "wrong") {
    return {
      ...card,
      box: 0,
      due: addDays(today, INTERVALS[0]),
      lapses: card.lapses + 1,
    };
  }
  if (outcome === "unsure") {
    return { ...card, due: addDays(today, INTERVALS[card.box] ?? 1) };
  }
  const next = card.box + 1;
  if (next >= INTERVALS.length) return null; // mastered
  return { ...card, box: next, due: addDays(today, INTERVALS[next]) };
}

/** Applies a finished review session. Returns counts for the results screen. */
export function applyReview(
  results: { id: string; outcome: ReviewOutcome }[],
  today = new Date(),
): { advanced: number; mastered: number; relearn: number; held: number } {
  const deck = loadDeck();
  const outcomes = new Map(results.map((r) => [r.id, r.outcome]));
  const summary = { advanced: 0, mastered: 0, relearn: 0, held: 0 };
  const next: ReviewCard[] = [];

  for (const card of deck) {
    const outcome = outcomes.get(card.id);
    if (!outcome) {
      next.push(card);
      continue;
    }
    const graded = gradeCard(card, outcome, today);
    if (graded === null) summary.mastered++;
    else {
      next.push(graded);
      if (outcome === "wrong") summary.relearn++;
      else if (outcome === "unsure") summary.held++;
      else summary.advanced++;
    }
  }
  saveDeck(next);
  return summary;
}

/** "tomorrow" · "in 3 days" · "Nov 20" */
export function describeDue(iso: string, today = new Date()): string {
  const target = parseDateStr(iso);
  if (!target) return iso;
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((target.getTime() - t0.getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return `in ${days} days`;
  return target.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}
