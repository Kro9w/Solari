import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useLayoutEffect,
} from "react";
import {
  buildChecklist,
  isRestDay,
  getSubjectForDate,
  getDaysUntil,
  DEFAULT_SUBJECTS,
} from "./App";
import type { MilestoneData } from "./App";
import { isSkipped, setSkipped } from "./utils/skipDays";
import { openTasks, missedStudyDays } from "./utils/catchUp";
import { deckStats } from "./utils/reviewDeck";
import {
  milestoneStatus,
  formatMilestoneDate,
  parseDateStr,
} from "./utils/milestones";

// ── quotes compiled by me hehe
const QUOTES = [
  {
    text: "The struggle itself toward the heights is enough to fill a man's heart.",
    author: "Albert Camus",
  },
  {
    text: "He who has a why to live can bear almost any how.",
    author: "Friedrich Nietzsche",
  },
  {
    text: "You have power over your mind—not outside events. Realize this, and you will find strength.",
    author: "Marcus Aurelius",
  },
  {
    text: "You do not rise to the level of your goals. You fall to the level of your systems.",
    author: "James Clear",
  },
  {
    text: "You are in danger of living a life so comfortable and soft that you will die without ever realizing your true potential.",
    author: "David Goggins",
  },
  {
    text: "Today is victory over yourself of yesterday; tomorrow is your victory over lesser men.",
    author: "Miyamoto Musashi",
  },
  {
    text: "Desire is a contract you make with yourself to be unhappy until you get what you want.",
    author: "Naval Ravikant",
  },
  {
    text: "Clarity about what matters provides clarity about what does not.",
    author: "Cal Newport",
  },
  { text: "Discipline equals freedom.", author: "Jocko Willink" },
  {
    text: "We suffer more often in imagination than in reality.",
    author: "Seneca",
  },
  {
    text: "Do not pray for an easy life. Pray for the strength to endure a difficult one.",
    author: "Bruce Lee",
  },
  {
    text: "The man who moves a mountain begins by carrying away small stones.",
    author: "Confucius",
  },
  {
    text: "Hard choices, easy life. Easy choices, hard life.",
    author: "Jerzy Gregorek",
  },
  {
    text: "It is not that we have a short time to live, but that we waste a lot of it.",
    author: "Seneca",
  },
  {
    text: "The first and greatest victory is to conquer self.",
    author: "Plato",
  },
  {
    text: "Suffer the pain of discipline or suffer the pain of regret.",
    author: "Jim Rohn",
  },
  {
    text: "Don't count the days. Make the days count.",
    author: "Muhammad Ali",
  },
  {
    text: "The impediment to action advances action. What stands in the way becomes the way.",
    author: "Marcus Aurelius",
  },
  {
    text: "Excellence is not a gift but a skill that takes practice.",
    author: "Plato",
  },
  {
    text: "A man is what he thinks about all day long.",
    author: "Ralph Waldo Emerson",
  },
  {
    text: "The successful warrior is the average man, with laser-like focus.",
    author: "Bruce Lee",
  },
  {
    text: "Motivation gets you started. Habit keeps you going.",
    author: "Jim Ryun",
  },
  {
    text: "Champions aren't made in gyms. Champions are made from something deep inside them.",
    author: "Muhammad Ali",
  },
  {
    text: "Small disciplines repeated with consistency every day lead to great achievements gained slowly over time.",
    author: "John C. Maxwell",
  },
  {
    text: "The quality of your practice is the quality of your performance.",
    author: "Robin Sharma",
  },
];

function getDailyQuote() {
  const idx = Math.floor(Date.now() / 86400000) % QUOTES.length;
  return QUOTES[idx];
}

// ── storage helpers
function loadSavedExams() {
  try {
    const s = localStorage.getItem("saved-exams");
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
}

function checksKey(d: Date) {
  return `checks-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function customKey(d: Date) {
  return `custom-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function deletedKey(d: Date) {
  return `deleted-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function scoreKey(d: Date) {
  return `score-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
export function quizCompletedKey(d: Date) {
  return `quiz-completed-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = [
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

// ── day-completion logic (AT LEAST 50% of tasks done)
function isDayCompleted(
  d: Date,
  startDateStr: string,
  subjects: typeof DEFAULT_SUBJECTS,
  cycleLength: number,
  studyDays: number[],
): boolean {
  if (isRestDay(d, studyDays) || isSkipped(d)) return true;
  // A day is considered complete if there is an exam score or quiz logged for it
  const score = loadJSON<number | null>(scoreKey(d), null);
  const quiz = loadJSON<boolean | null>(quizCompletedKey(d), null);
  return score !== null || quiz !== null;
}

function computeStreak(
  startDateStr: string,
  subjects: typeof DEFAULT_SUBJECTS,
  cycleLength: number,
  studyDays: number[],
): number {
  let streak = 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(today);
  const startDate = new Date(startDateStr);
  startDate.setHours(0, 0, 0, 0);

  while (d >= startDate) {
    if (isRestDay(d, studyDays) || isSkipped(d)) {
      d.setDate(d.getDate() - 1);
      continue;
    }
    if (!isDayCompleted(d, startDateStr, subjects, cycleLength, studyDays))
      break;
    streak++;
    d.setDate(d.getDate() - 1);
    if (streak > 300) break;
  }
  return streak;
}

function computeStudyStats(
  startDateStr: string,
  subjects: typeof DEFAULT_SUBJECTS,
  cycleLength: number,
  studyDays: number[],
): { completed: number; total: number; actualCompleted: number } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(startDateStr);
  d.setHours(0, 0, 0, 0);
  let total = 0,
    completed = 0,
    actualCompleted = 0;
  while (d <= today) {
    if (!isRestDay(d, studyDays) && !isSkipped(d)) {
      total++;
      // Using exam completion for both now
      if (isDayCompleted(d, startDateStr, subjects, cycleLength, studyDays)) {
        completed++;
        actualCompleted++;
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return { completed, total, actualCompleted };
}

function getWeekDates(offset: number): Date[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(today);
  d.setDate(today.getDate() + offset * 7);
  const day = d.getDay();
  const monday = new Date(d);
  monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return Array.from({ length: 7 }, (_, i) => {
    const dd = new Date(monday);
    dd.setDate(monday.getDate() + i);
    return dd;
  });
}

// ── helpers for the redesigned dashboard ───────────────────────

function getRecentScores(
  studyDays: number[],
  days: number,
): { date: string; score: number }[] {
  const results: { date: string; score: number }[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const dd = new Date(d);
    dd.setDate(d.getDate() - i);
    if (!isRestDay(dd, studyDays)) {
      const s = loadJSON<number | null>(scoreKey(dd), null);
      if (s !== null)
        results.push({
          date: `${MONTH_SHORT[dd.getMonth()]} ${dd.getDate()}`,
          score: s,
        });
    }
  }
  return results;
}

function bandColor(score: number): string {
  if (score >= 90) return "var(--green)";
  if (score >= 75) return "var(--blue)";
  if (score >= 50) return "var(--accent)";
  return "var(--red)";
}
function bandBg(score: number): string {
  if (score >= 90) return "var(--green-bg)";
  if (score >= 75) return "var(--blue-bg)";
  if (score >= 50) return "var(--accent-bg)";
  return "var(--red-bg)";
}
function subjectFill(score: number): string {
  if (score >= 75) return "var(--green)";
  if (score >= 50) return "var(--accent)";
  return "var(--red)";
}

function dayProgress(
  d: Date,
  startDateStr: string,
  subjects: typeof DEFAULT_SUBJECTS,
  cycleLength: number,
  studyDays: number[],
): number {
  const deletedTasks: string[] = loadJSON(deletedKey(d), []);
  const builtIds = buildChecklist(
    d,
    startDateStr,
    subjects,
    cycleLength,
    studyDays,
  )
    .map((i) => i.id)
    .filter((id) => !deletedTasks.includes(id));
  const custom: { id: string }[] = loadJSON(customKey(d), []);
  const allIds = [...builtIds, ...custom.map((t) => t.id)];
  const checks = loadJSON<Record<string, boolean>>(checksKey(d), {});
  const done = allIds.filter((id) => checks[id]).length;
  return allIds.length > 0 ? done / allIds.length : 0;
}

function useWidth(active: boolean): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver((entries) =>
      setW(Math.floor(entries[0].contentRect.width)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [active]);
  return [ref, w];
}

// ── tick ring: a countdown where the full circle = 366 days ─────
// 122 ticks × 3 days = 366 days. Lit ticks are the days still to go,
// so the arc shrinks toward 12 o'clock as the exam approaches. A major
// tick every 10 ticks marks 30 days. Beyond 366 days the ring stays full.
const RING_DAYS = 366;
const RING_TICKS = 122;
const DAYS_PER_TICK = RING_DAYS / RING_TICKS; // 3

function TickRing({
  daysLeft,
  children,
}: {
  daysLeft: number;
  children: React.ReactNode;
}) {
  const clamped = Math.max(0, Math.min(RING_DAYS, daysLeft));
  const lit = Math.ceil(clamped / DAYS_PER_TICK);
  // the tick at the leading edge of the remaining arc (only while counting down)
  const edge = daysLeft > 0 && daysLeft < RING_DAYS ? lit - 1 : -1;
  return (
    <div
      className="dx-ring"
      role="img"
      aria-label={`${Math.max(0, daysLeft)} days to go`}
      title="Full circle = 366 days · each tick = 3 days"
    >
      <svg viewBox="0 0 240 240" aria-hidden="true">
        {Array.from({ length: RING_TICKS }).map((_, i) => {
          const a = (i / RING_TICKS) * Math.PI * 2 - Math.PI / 2;
          const major = i % 10 === 0;
          const isEdge = i === edge;
          const r1 = major ? 100 : 104;
          const r2 = isEdge ? 120 : 114;
          return (
            <line
              key={i}
              className="dx-tick"
              style={{ animationDelay: `${Math.min(i, 60) * 8}ms` }}
              x1={120 + Math.cos(a) * r1}
              y1={120 + Math.sin(a) * r1}
              x2={120 + Math.cos(a) * r2}
              y2={120 + Math.sin(a) * r2}
              stroke={
                isEdge
                  ? "var(--sienna)"
                  : i < lit
                    ? "var(--accent)"
                    : "var(--cream-border)"
              }
              strokeWidth={major || isEdge ? 2 : 1}
              strokeLinecap="round"
            />
          );
        })}
      </svg>
      <div className="dx-ring-center">{children}</div>
    </div>
  );
}

// ── score trend (responsive, interactive) ─────────────────────
function TrendChart({
  scores,
  onEmptyAction,
}: {
  scores: { date: string; score: number }[];
  onEmptyAction: () => void;
}) {
  const n = scores.length;
  const [wrapRef, w] = useWidth(n > 0);
  const [active, setActive] = useState<number | null>(null);

  if (n === 0)
    return (
      <div className="dx-empty">
        <div className="dx-empty-title">No scores yet</div>
        <p>Finish a mock exam and your trend will appear here.</p>
        <button className="dash-btn-ghost" onClick={onEmptyAction}>
          Go to practice
        </button>
      </div>
    );

  const H = w > 0 && w < 480 ? 190 : 230;
  const PAD = { top: 14, right: 40, bottom: 28, left: 28 };
  const innerW = Math.max(10, w - PAD.left - PAD.right);
  const innerH = H - PAD.top - PAD.bottom;
  const minScore = Math.min(...scores.map((s) => s.score));
  const lo = Math.max(0, Math.min(70, Math.floor((minScore - 5) / 10) * 10));
  const yOf = (v: number) => PAD.top + (1 - (v - lo) / (100 - lo)) * innerH;
  const xOf = (i: number) =>
    n === 1 ? PAD.left + innerW / 2 : PAD.left + (i / (n - 1)) * innerW;
  const pts = scores.map((s, i) => ({ ...s, x: xOf(i), y: yOf(s.score) }));
  const line = pts
    .map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const area =
    n > 1
      ? `${line} L${pts[n - 1].x.toFixed(1)} ${PAD.top + innerH} L${pts[0].x.toFixed(1)} ${PAD.top + innerH} Z`
      : "";
  const grid = [0, 25, 50, 75, 100].filter((v) => v >= lo);

  const idx = active ?? n - 1;
  const cur = scores[idx];
  const prev = idx > 0 ? scores[idx - 1] : null;
  const delta = prev ? cur.score - prev.score : null;

  const pick = (clientX: number, el: SVGSVGElement) => {
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left - PAD.left;
    const i = n === 1 ? 0 : Math.round((x / innerW) * (n - 1));
    setActive(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div>
      <div className="dx-readout" aria-live="polite">
        <div>
          <div className="dx-readout-date">
            {cur.date}
            {active === null && " · latest"}
          </div>
          <div
            className="dx-readout-value"
            style={{ color: bandColor(cur.score) }}
          >
            {cur.score}
            <span>/100</span>
          </div>
        </div>
        {delta !== null && (
          <div
            className="dash-badge"
            style={{
              background: delta >= 0 ? "var(--green-bg)" : "var(--red-bg)",
              color: delta >= 0 ? "var(--green)" : "var(--red)",
            }}
          >
            {delta >= 0 ? "+" : "−"}
            {Math.abs(delta)} vs previous
          </div>
        )}
      </div>

      <div ref={wrapRef} style={{ width: "100%" }}>
        {w > 0 && (
          <svg
            width={w}
            height={H}
            tabIndex={0}
            role="img"
            aria-label={`Score trend, ${n} exams. Use left and right arrow keys to inspect.`}
            style={{ display: "block", touchAction: "pan-y", outline: "none" }}
            onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
            onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                setActive(Math.max(0, idx - 1));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setActive(Math.min(n - 1, idx + 1));
              }
            }}
          >
            <defs>
              <linearGradient id="dxArea" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--accent)"
                  stopOpacity="0.14"
                />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {grid.map((v) => {
              const pass = v === 75;
              const danger = v === 50;
              return (
                <g key={v}>
                  <line
                    x1={PAD.left}
                    x2={PAD.left + innerW}
                    y1={yOf(v)}
                    y2={yOf(v)}
                    stroke={
                      pass
                        ? "var(--green)"
                        : danger
                          ? "var(--red)"
                          : "var(--cream-border)"
                    }
                    strokeWidth={pass || danger ? 1 : 0.75}
                    strokeDasharray={pass || danger ? "4 4" : undefined}
                    opacity={pass || danger ? 0.55 : 1}
                  />
                  <text
                    x={PAD.left - 6}
                    y={yOf(v) + 3}
                    textAnchor="end"
                    fontSize="9"
                    fill="var(--ink-faint)"
                  >
                    {v}
                  </text>
                  {(pass || danger) && (
                    <text
                      x={PAD.left + innerW + 6}
                      y={yOf(v) + 3}
                      fontSize="9"
                      letterSpacing="0.05em"
                      fill={pass ? "var(--green)" : "var(--red)"}
                    >
                      {pass ? "PASS" : "RISK"}
                    </text>
                  )}
                </g>
              );
            })}

            {area && <path d={area} fill="url(#dxArea)" />}
            {n > 1 && (
              <path
                d={line}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* active guide */}
            <line
              x1={pts[idx].x}
              x2={pts[idx].x}
              y1={PAD.top}
              y2={PAD.top + innerH}
              stroke="var(--ink-faint)"
              strokeWidth="1"
              strokeDasharray="2 3"
              opacity={active === null ? 0 : 0.7}
            />

            {pts.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={i === idx ? 5 : n > 40 ? 2 : 3}
                fill={i === idx ? bandColor(p.score) : "var(--cream)"}
                stroke={bandColor(p.score)}
                strokeWidth="1.5"
              />
            ))}

            <text
              x={pts[0].x}
              y={H - 8}
              textAnchor={n === 1 ? "middle" : "start"}
              fontSize="9"
              fill="var(--ink-faint)"
            >
              {pts[0].date}
            </text>
            {n > 1 && (
              <text
                x={pts[n - 1].x}
                y={H - 8}
                textAnchor="end"
                fontSize="9"
                fill="var(--ink-faint)"
              >
                {pts[n - 1].date}
              </text>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}

// ── week list ──────────────────────────────────────────────────
function WeekList({
  weekOffset,
  startDateStr,
  subjects,
  cycleLength,
  studyDays,
}: {
  weekOffset: number;
  startDateStr: string;
  subjects: typeof DEFAULT_SUBJECTS;
  cycleLength: number;
  studyDays: number[];
}) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = getWeekDates(weekOffset);
  return (
    <div>
      {days.map((d) => {
        const isToday = d.toDateString() === today.toDateString();
        const weekdayRest = isRestDay(d, studyDays);
        const skipped = !weekdayRest && isSkipped(d);
        const rest = weekdayRest || skipped;
        const { short } = getSubjectForDate(
          d,
          startDateStr,
          subjects,
          cycleLength,
          studyDays,
        );
        const score = loadJSON<number | null>(scoreKey(d), null);
        const prog = rest
          ? 0
          : dayProgress(d, startDateStr, subjects, cycleLength, studyDays);
        return (
          <div
            key={d.toISOString()}
            className={`dx-day${isToday ? " today" : ""}${d < today && !isToday ? " past" : ""}`}
          >
            <div className="dx-day-date">
              <span>{DAY_SHORT[d.getDay()]}</span>
              <strong>{d.getDate()}</strong>
            </div>
            <div className="dx-day-main">
              {rest ? (
                <span className="dx-day-rest">
                  {skipped ? "Skipped" : "Rest day"}
                </span>
              ) : (
                <>
                  <span
                    className="dash-badge"
                    style={{
                      background: "var(--blue-bg)",
                      color: "var(--blue)",
                    }}
                  >
                    {short}
                  </span>
                  <div
                    className="dx-day-track"
                    aria-label={`${Math.round(prog * 100)}% of tasks done`}
                  >
                    <div
                      style={{
                        width: `${prog * 100}%`,
                        background:
                          prog === 1 ? "var(--green)" : "var(--accent)",
                      }}
                    />
                  </div>
                </>
              )}
            </div>
            <div className="dx-day-score">
              {score !== null ? (
                <span
                  className="dash-badge"
                  style={{ background: bandBg(score), color: bandColor(score) }}
                >
                  {score}
                </span>
              ) : (
                <span style={{ color: "var(--ink-faint)" }}>—</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── main component ─────────────────────────────────────────────
export default function Dashboard({
  userName,
  startDateStr,
  subjects,
  milestones,
  cycleLength,
  studyDays,
  onNavigateToPractice,
  onNavigateToChecklist,
}: {
  userName: string;
  startDateStr: string;
  subjects: typeof DEFAULT_SUBJECTS;
  milestones: MilestoneData[];
  cycleLength: number;
  studyDays: number[];
  onNavigateToPractice: () => void;
  onNavigateToChecklist?: () => void;
}) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [skipTick, setSkipTick] = useState(0);
  const [range, setRange] = useState<30 | 90>(30);
  const [subjectStats, setSubjectStats] = useState<
    {
      short: string;
      name: string;
      weight: number;
      score: number | null;
      count: number;
    }[]
  >([]);
  const [scores, setScores] = useState<{ date: string; score: number }[]>([]);
  const [streak, setStreak] = useState(0);
  const [studyStats, setStudyStats] = useState({
    completed: 0,
    total: 0,
    actualCompleted: 0,
  });

  useEffect(() => {
    const exams = loadSavedExams();
    const agg: Record<string, { total: number; count: number }> = {};
    subjects.forEach((s) => (agg[s.short] = { total: 0, count: 0 }));
    exams.forEach((e: any) => {
      const code = e.examCode?.split("_")[0];
      if (code && agg[code]) {
        agg[code].total += e.score;
        agg[code].count += 1;
      }
    });
    setSubjectStats(
      subjects.map((s) => ({
        short: s.short,
        name: s.name,
        weight: (s as any).weight || 0,
        score:
          agg[s.short].count > 0
            ? Math.round(agg[s.short].total / agg[s.short].count)
            : null,
        count: agg[s.short].count,
      })),
    );
  }, [subjects]);

  useEffect(() => {
    setScores(getRecentScores(studyDays, range));
  }, [studyDays, range]);

  useEffect(() => {
    setStreak(computeStreak(startDateStr, subjects, cycleLength, studyDays));
    setStudyStats(
      computeStudyStats(startDateStr, subjects, cycleLength, studyDays),
    );
  }, [startDateStr, subjects, cycleLength, studyDays, skipTick]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDate = new Date(startDateStr);
  startDate.setHours(0, 0, 0, 0);
  const examMs = milestones.find((m) => m.id === "exam");
  const examDate = parseDateStr(examMs?.dateStr);
  const daysToBoard = examDate ? getDaysUntil(examDate) : null;

  const completionRate =
    studyStats.total > 0
      ? Math.round((studyStats.actualCompleted / studyStats.total) * 100)
      : 0;
  const latestScore =
    scores.length > 0 ? scores[scores.length - 1].score : null;
  const avgScore =
    scores.length > 0
      ? Math.round(scores.reduce((a, s) => a + s.score, 0) / scores.length)
      : null;
  const bestScore =
    scores.length > 0 ? Math.max(...scores.map((s) => s.score)) : null;

  const covered = subjectStats.filter((s) => s.score !== null);
  const weightSum = covered.reduce((a, s) => a + s.weight, 0);
  const weightedAvg =
    covered.length === 0
      ? null
      : weightSum > 0
        ? Math.round(
            covered.reduce((a, s) => a + (s.score as number) * s.weight, 0) /
              weightSum,
          )
        : Math.round(
            covered.reduce((a, s) => a + (s.score as number), 0) /
              covered.length,
          );
  const ranked = [...subjectStats].sort((a, b) => {
    if (a.score === null && b.score === null) return 0;
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return a.score - b.score;
  });
  const lowest = covered.length
    ? [...covered].sort((a, b) => (a.score as number) - (b.score as number))[0]
    : null;

  const weekdayRest = isRestDay(today, studyDays);
  const skippedToday = !weekdayRest && isSkipped(today);
  const restToday = weekdayRest || skippedToday;
  // review cards due, and what's still open from the past week
  const deck = useMemo(() => deckStats(), []);
  const behind = useMemo(
    () =>
      openTasks(today, startDate).length +
      missedStudyDays(today, startDate, studyDays).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [skipTick, startDateStr, studyDays],
  );
  function toggleSkipToday() {
    setSkipped(today, !skippedToday);
    setSkipTick((t) => t + 1);
  }
  const { subject: currentSubject } = getSubjectForDate(
    today,
    startDateStr,
    subjects,
    cycleLength,
    studyDays,
  );
  const doneToday = isDayCompleted(
    today,
    startDateStr,
    subjects,
    cycleLength,
    studyDays,
  );
  const quote = getDailyQuote();
  const weekLabel =
    weekOffset === 0
      ? "This week"
      : weekOffset === -1
        ? "Last week"
        : weekOffset === 1
          ? "Next week"
          : `Week ${weekOffset > 0 ? "+" : ""}${weekOffset}`;
  const fmt = (d: Date, withYear = false) =>
    d.toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
    });
  const nextMilestoneId = milestones.find((m) => {
    const st = milestoneStatus(m);
    return (
      st.state === "upcoming" || st.state === "today" || st.state === "ongoing"
    );
  })?.id;

  return (
    <div className="dx-shell">
      {/* ── today ── */}
      <section className="dx-hero">
        <div className="dx-hero-text">
          <div className="sinag-eyebrow">
            Today ·{" "}
            {today.toLocaleDateString("en-PH", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </div>
          <h1 className="sinag-heading dx-hero-title">
            {weekdayRest
              ? "Rest day"
              : skippedToday
                ? "Day skipped"
                : currentSubject}
          </h1>
          <p className="dx-hero-sub">
            {weekdayRest
              ? `Nothing scheduled, ${userName}. Recover — your streak is safe.`
              : skippedToday
                ? "Marked as skipped. Your streak and completion rate aren't affected."
                : doneToday
                  ? "Today's exam is logged. Anything more is bonus."
                  : "No exam logged yet. One mock or quiz today keeps your streak alive."}
          </p>
          <div className="dx-hero-actions">
            <button
              className={
                doneToday || restToday ? "dash-btn-ghost" : "dx-btn-primary"
              }
              onClick={onNavigateToPractice}
            >
              {doneToday || restToday ? "Open practice" : "Start practice →"}
            </button>
            {deck.due > 0 && (
              <button className="dash-btn-ghost" onClick={onNavigateToPractice}>
                Review {deck.due} due
              </button>
            )}
            {!weekdayRest && (skippedToday || !doneToday) && (
              <button className="dx-link-btn" onClick={toggleSkipToday}>
                {skippedToday ? "Undo skip" : "Skip today"}
              </button>
            )}
          </div>
          {behind > 0 && onNavigateToChecklist && (
            <button
              className="dx-link-btn dx-hero-behind"
              onClick={onNavigateToChecklist}
            >
              {behind} thing{behind === 1 ? "" : "s"} open from the past week ·
              Catch up →
            </button>
          )}
          <div className="dx-hero-meta" style={{ marginTop: 14 }}>
            Prep began {fmt(startDate, true)}
          </div>
        </div>

        <TickRing daysLeft={daysToBoard ?? RING_DAYS}>
          <div className="dx-ring-value">
            {daysToBoard === null ? "—" : Math.max(0, daysToBoard)}
          </div>
          <div className="dx-ring-label">days to CBLEL</div>
          <div className="dx-ring-date">
            {examMs ? formatMilestoneDate(examMs) : "Set your exam date"}
          </div>
        </TickRing>
      </section>

      {/* ── stat strip ── */}
      <section className="dx-stats" aria-label="Key numbers">
        <div
          className={`dx-stat${!doneToday && !restToday ? " clickable" : ""}`}
          onClick={!doneToday && !restToday ? onNavigateToPractice : undefined}
          role={!doneToday && !restToday ? "button" : undefined}
          tabIndex={!doneToday && !restToday ? 0 : undefined}
        >
          <div className="dx-stat-label">Study streak</div>
          <div
            className="dx-stat-value"
            style={{ opacity: doneToday || restToday ? 1 : 0.45 }}
          >
            {doneToday || restToday ? streak : 0}
            <span>d</span>
          </div>
          <div className="dx-stat-sub">
            {doneToday || restToday
              ? streak > 0
                ? "Keep going"
                : "Start today"
              : "Log an exam to keep it"}
          </div>
        </div>
        <div className="dx-stat">
          <div className="dx-stat-label">Days completed</div>
          <div className="dx-stat-value">
            {studyStats.completed}
            <span>/{studyStats.total}</span>
          </div>
          <div className="dx-stat-sub">{completionRate}% full completion</div>
        </div>
        <div className="dx-stat">
          <div className="dx-stat-label">Latest score</div>
          <div
            className="dx-stat-value"
            style={{
              color: latestScore !== null ? bandColor(latestScore) : undefined,
            }}
          >
            {latestScore ?? "—"}
          </div>
          <div className="dx-stat-sub">
            {avgScore !== null
              ? `avg ${avgScore} · best ${bestScore}`
              : "No scores yet"}
          </div>
        </div>
        <div className="dx-stat">
          <div className="dx-stat-label">Weighted average</div>
          <div
            className="dx-stat-value"
            style={{
              color:
                weightedAvg !== null ? subjectFill(weightedAvg) : undefined,
            }}
          >
            {weightedAvg ?? "—"}
          </div>
          <div className="dx-stat-sub">
            {covered.length}/{subjects.length} subjects covered
          </div>
        </div>
      </section>

      {/* ── trend + week ── */}
      <div className="dx-grid">
        <section>
          <div className="dx-section-head">
            <div className="sinag-section-label">Mock exam scores</div>
            <div className="dx-pills" role="group" aria-label="Range">
              {([30, 90] as const).map((r) => (
                <button
                  key={r}
                  className={range === r ? "active" : ""}
                  onClick={() => setRange(r)}
                >
                  {r}D
                </button>
              ))}
            </div>
          </div>
          <div className="dx-panel">
            <TrendChart scores={scores} onEmptyAction={onNavigateToPractice} />
            {scores.length > 0 && (
              <div className="dx-panel-foot">
                <span>
                  Avg <strong>{avgScore}</strong>
                </span>
                <span>
                  Best <strong>{bestScore}</strong>
                </span>
                <span>
                  Exams <strong>{scores.length}</strong>
                </span>
              </div>
            )}
          </div>
        </section>

        <section>
          <div className="dx-section-head">
            <div className="sinag-section-label">{weekLabel}</div>
            <div className="dx-week-nav">
              <button
                className="icon-btn"
                aria-label="Previous week"
                onClick={() => setWeekOffset((w) => w - 1)}
              >
                ←
              </button>
              {weekOffset !== 0 && (
                <button
                  className="dash-btn-ghost dx-today-btn"
                  onClick={() => setWeekOffset(0)}
                >
                  Today
                </button>
              )}
              <button
                className="icon-btn"
                aria-label="Next week"
                onClick={() => setWeekOffset((w) => w + 1)}
              >
                →
              </button>
            </div>
          </div>
          <div className="dx-panel dx-panel-flush">
            <WeekList
              weekOffset={weekOffset}
              startDateStr={startDateStr}
              subjects={subjects}
              cycleLength={cycleLength}
              studyDays={studyDays}
            />
          </div>
        </section>
      </div>

      {/* ── subjects + milestones ── */}
      <div className="dx-grid">
        <section>
          <div className="dx-section-head">
            <div className="sinag-section-label">Subject performance</div>
            <div className="dx-legend">
              <i /> 75 pass mark
            </div>
          </div>
          <div className="dx-panel">
            {covered.length === 0 ? (
              <div className="dx-empty">
                <div className="dx-empty-title">Nothing to rank yet</div>
                <p>
                  Save an exam result and each subject will be scored against
                  the 75 pass mark.
                </p>
                <button
                  className="dash-btn-ghost"
                  onClick={onNavigateToPractice}
                >
                  Take an exam
                </button>
              </div>
            ) : (
              <>
                {lowest && (
                  <div
                    className={`dash-focus-callout${(lowest.score as number) < 50 ? " danger" : ""}`}
                    style={{ marginBottom: 20 }}
                  >
                    <strong>Focus: {lowest.short}.</strong>{" "}
                    {(lowest.score as number) < 50
                      ? `It sits at ${lowest.score}%, below the 50% risk line. Review it before your next mock.`
                      : (lowest.score as number) < 75
                        ? `Lowest at ${lowest.score}%. Give it extra time to reach the 75 pass mark.`
                        : `Even your weakest subject clears 75 (${lowest.score}%). Keep it steady.`}
                  </div>
                )}
                <div className="dx-subjects">
                  {ranked.map((s) => (
                    <div key={s.short} className="dx-subject">
                      <div className="dx-subject-top">
                        <div className="dx-subject-name">
                          <strong>{s.short}</strong>
                          <span>{s.name}</span>
                        </div>
                        <div
                          className="dx-subject-score"
                          style={{
                            color:
                              s.score !== null
                                ? subjectFill(s.score)
                                : "var(--ink-faint)",
                          }}
                        >
                          {s.score ?? "—"}
                        </div>
                      </div>
                      <div className="dx-subject-track">
                        {s.score !== null && (
                          <div
                            className="dx-subject-fill"
                            style={{
                              width: `${s.score}%`,
                              background: subjectFill(s.score),
                            }}
                          />
                        )}
                        <span className="dx-subject-mark" />
                      </div>
                      <div className="dx-subject-meta">
                        {s.count > 0
                          ? `${s.count} exam${s.count > 1 ? "s" : ""}`
                          : "No exams yet"}
                        {s.weight > 0 && ` · ${s.weight}% of board`}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>

        <section>
          <div className="dx-section-head">
            <div className="sinag-section-label">Milestones</div>
          </div>
          <div className="dx-panel dx-panel-flush">
            {milestones.map((m) => {
              const st = milestoneStatus(m);
              const done = st.state === "done";
              const unset = st.state === "unset";
              return (
                <div
                  key={m.id}
                  className={`dx-milestone${done ? " done" : ""}`}
                >
                  <span
                    className="dx-milestone-dot"
                    style={{
                      background:
                        done || unset ? "var(--cream-border)" : m.color,
                    }}
                  />
                  <div className="dx-milestone-main">
                    <div className="dx-milestone-label">
                      {m.label}
                      {m.id === nextMilestoneId && (
                        <span className="dash-badge dash-badge-moderate">
                          Next
                        </span>
                      )}
                    </div>
                    <div className="dx-milestone-date">
                      {unset
                        ? "Not set · add it under Milestones"
                        : formatMilestoneDate(m)}
                    </div>
                  </div>
                  <div
                    className="dx-milestone-count"
                    style={{
                      color: done || unset ? "var(--ink-faint)" : m.color,
                      fontSize: unset
                        ? "calc(14px * var(--scale, 1))"
                        : undefined,
                    }}
                  >
                    {done ? "✓" : st.label}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* ── quote ── */}
      <figure className="dx-quote">
        <blockquote>“{quote.text}”</blockquote>
        <figcaption>— {quote.author}</figcaption>
      </figure>
    </div>
  );
}
