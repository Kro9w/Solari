import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { loadSubjects } from "./App";
import { quizCompletedKey } from "./Dashboard";
import {
  loadJSON,
  saveJSON,
  reportStorageFailure,
  updateRecentlySeenQuestions,
} from "./utils/storage";
import { ShelvingInteractive } from "./components/ShelvingInteractive";
import {
  addToDeck,
  applyReview,
  deckStats,
  describeDue,
  dueCards,
  REVIEW_BATCH,
  type DeckInput,
  type ReviewOutcome,
} from "./utils/reviewDeck";
import { Bookmark } from "lucide-react";
import {
  QuestionCard,
  OptionCard,
  Explanation,
  ModalShell,
  ModalButton,
  examNavBtn,
  fs,
  EASE,
  type OptionState,
} from "./components/QuestionUI";
import { generateVariations } from "./components/CallNumberGenerator";

// ── types
export type SessionType =
  "exam" | "quiz" | "custom" | "classification" | "shelving" | "review";

export type Option = { letter: string; text: string; correct: boolean };
export type Question = {
  number: number;
  stem: string;
  options: Option[];
  explanation?: string;
  /** set on questions served from the review deck */
  cardId?: string;
};
type SessionMode = "immediate" | "end";
type ExamPhase = "load" | "configure" | "exam" | "review" | "history";

type WrongItem = {
  number: number;
  stem: string;
  chosen: string | undefined;
  chosenText?: string;
  correctLetter: string;
  correctText: string;
  explanation?: string;
};

type SavedExam = {
  id: string; // e.g. "LOM_1-2026-04-25T14:32"
  examCode: string; // e.g. "LOM_1"
  date: string; // ISO string
  score: number; // 0-100
  correct: number;
  total: number;
  timeTaken: number; // seconds
  mode: SessionMode;
  wrong: WrongItem[];
  sessionType?: SessionType;
  /** wrong-answer details were removed to free storage space */
  trimmed?: boolean;
  /** questions flagged "not sure" during the session */
  unsure?: number;
  /** correct answers that were NOT flagged as guesses */
  confident?: number;
};

// ── subject short codes
const SUBJECT_SHORTS: Record<string, string> = {
  LOM: "LOM",
  RBU: "RBU",
  CC: "CC",
  IA: "IA",
  CM: "CM",
  IT: "IT",
};

// ── item parser
function parseExamCode(raw: string): string {
  const metadata = parseExamMetadata(raw);
  return metadata?.code || "";
}

export function parseExamMetadata(
  raw: string,
): { code: string; durationSeconds?: number } | null {
  const firstLine =
    raw
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 0) || "";

  // Match old format (e.g. LOM_1) or new format (e.g. LOM_FLEX_150)
  const match = firstLine.match(/^([A-Z]{2,6}_[A-Z0-9]+)(?:_(\d{1,3}))?$/i);
  if (!match) return null;

  const code = match[1].toUpperCase();
  let durationSeconds: number | undefined = undefined;

  if (match[2]) {
    const minutes = parseInt(match[2], 10);
    const validMinutes = Math.min(minutes, 150);
    durationSeconds = validMinutes * 60;
  }

  return { code, durationSeconds };
}

export function parseQuestions(raw: string): Question[] {
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const questions: Question[] = [];
  let current: (Partial<Question> & { options: Option[] }) | null = null;

  const questionReOld = /^(\d+)[.)]\s+(.+)$/;
  const questionReNew = /^Q\.\s+(.+)$/i;
  const optionReOld = /^(\*?)([A-Da-d])[.)]\s+(.+)$/;
  const optionReNew = /^(\*?)O\.\s+(.+)$/i;
  const explanationRe = /^Y:\s+(.+)$/i;
  const examCodeRe = /^[A-Z]{2,6}_[A-Z0-9]+(_\d{1,3})?$/i;

  let questionCounter = 1;

  for (const line of lines) {
    if (examCodeRe.test(line)) continue;

    const qMatchOld = line.match(questionReOld);
    const qMatchNew = line.match(questionReNew);
    const oMatchOld = line.match(optionReOld);
    const oMatchNew = line.match(optionReNew);
    const yMatch = line.match(explanationRe);

    if (qMatchOld || qMatchNew) {
      if (current && current.stem && current.options.length > 0)
        questions.push(current as Question);

      const stemText = qMatchOld ? qMatchOld[2] : qMatchNew ? qMatchNew[1] : "";

      const questionNumber = questionCounter++;

      current = { number: questionNumber, stem: stemText, options: [] };
    } else if ((oMatchOld || oMatchNew) && current) {
      const isCorrect = oMatchOld
        ? oMatchOld[1] === "*"
        : oMatchNew![1] === "*";
      const text = oMatchOld ? oMatchOld[3].trim() : oMatchNew![2].trim();

      let letter = "A";
      if (oMatchOld) {
        letter = oMatchOld[2].toUpperCase();
      } else {
        const letters = ["A", "B", "C", "D"];
        letter = letters[current.options.length] || "?";
      }

      current.options.push({
        letter,
        text,
        correct: isCorrect,
      });
    } else if (yMatch && current) {
      current.explanation = yMatch[1].trim();
    } else if (
      current &&
      !qMatchOld &&
      !qMatchNew &&
      !oMatchOld &&
      !oMatchNew &&
      !yMatch &&
      line.length > 0
    ) {
      if (current.explanation) {
        current.explanation += " " + line;
      } else {
        current.stem += " " + line;
      }
    }
  }
  if (current && current.stem && current.options.length > 0)
    questions.push(current as Question);
  return questions;
}

// ── logic helpers
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function processQuestionsSubset(
  allQuestions: Question[],
  count: number,
): Question[] {
  const recent = loadJSON<string[]>("recentlySeenQuestions", []);

  // Shuffle everything completely randomly
  const shuffled = shuffleArray(allQuestions);
  shuffled.sort((a, b) => {
    const aSeen = recent.includes(a.stem);
    const bSeen = recent.includes(b.stem);
    if (!aSeen && bSeen) return -1;
    if (aSeen && !bSeen) return 1;
    return 0;
  });
  const subset = shuffled.slice(0, count);

  updateRecentlySeenQuestions(subset.map((q) => q.stem));

  return subset.map((q, idx) => {
    // Options are always shuffled.
    const processedOptions = shuffleArray(q.options);

    const finalOptions = processedOptions.map((opt, oIdx) => {
      const letters = ["A", "B", "C", "D", "E", "F"];
      return { ...opt, letter: letters[oIdx] || "?" };
    });

    return { ...q, number: idx + 1, options: finalOptions };
  });
}

// ── storage helpers
const EXAMS_KEY = "saved-exams";
function scoreKey(date: Date) {
  return `score-${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}
/** Reads saved exams. `corruptRaw` holds the stored text if it couldn't be parsed. */
function readSavedExams(): { exams: SavedExam[]; corruptRaw: string | null } {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(EXAMS_KEY);
    if (raw === null) return { exams: [], corruptRaw: null };
    const all = JSON.parse(raw);
    if (!Array.isArray(all)) throw new Error("not an array");
    // Ignore records from the retired P2P feature
    return {
      exams: (all as SavedExam[]).filter(
        (e) => (e.sessionType as string) !== "p2p",
      ),
      corruptRaw: null,
    };
  } catch {
    return { exams: [], corruptRaw: raw };
  }
}
function loadSavedExams(): SavedExam[] {
  return readSavedExams().exams;
}

/**
 * Saves a result at the top of the history. If storage is full, the
 * wrong-answer text of the OLDEST exams is dropped one at a time (their
 * scores are kept) until it fits. Returns how many exams were trimmed.
 */
function appendSavedExam(exam: SavedExam): { saved: boolean; trimmed: number } {
  const { exams, corruptRaw } = readSavedExams();
  if (corruptRaw !== null) {
    // never overwrite unreadable history without keeping a copy of it
    try {
      localStorage.setItem(`${EXAMS_KEY}.corrupt-backup`, corruptRaw);
    } catch {}
  }
  const next = [exam, ...exams]; // newest first
  let trimmed = 0;
  let oldest = next.length - 1;
  for (;;) {
    try {
      localStorage.setItem(EXAMS_KEY, JSON.stringify(next));
      return { saved: true, trimmed };
    } catch {
      while (oldest > 0 && next[oldest].wrong.length === 0) oldest--;
      if (oldest <= 0) {
        reportStorageFailure(EXAMS_KEY);
        return { saved: false, trimmed };
      }
      next[oldest] = { ...next[oldest], wrong: [], trimmed: true };
      trimmed++;
      oldest--;
    }
  }
}

function formatDurationLabel(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (h > 0 && m > 0) return `${h}-hour and ${m}-minute`;
  if (h > 0) return `${h}-hour`;
  if (m > 0) return `${m}-minute`;
  return `${secs}-second`;
}

// ── format helpers
function formatTime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatDateDisplay(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function scoreColor(pct: number): string {
  return pct >= 90
    ? "var(--green)"
    : pct >= 75
      ? "var(--blue)"
      : pct >= 50
        ? "var(--accent)"
        : "var(--red)";
}
function scoreBg(pct: number): string {
  return pct >= 90
    ? "var(--green-bg)"
    : pct >= 75
      ? "var(--blue-bg)"
      : pct >= 50
        ? "var(--accent-bg)"
        : "var(--red-bg)";
}
function scoreLabel(pct: number): string {
  return pct >= 90
    ? "Topnotcher 🎯"
    : pct >= 75
      ? "Passing ✓"
      : pct >= 50
        ? "Keep pushing"
        : "Review needed";
}

// Custom slider helper component used by the settings UI
interface CustomSliderProps {
  min: number;
  max: number;
  value: number;
  onChange: (val: number) => void;
}

function CustomSlider({ min, max, value, onChange }: CustomSliderProps) {
  const percentage = ((value - min) / (max - min)) * 100;

  return (
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) =>
        onChange(parseInt((e.target as HTMLInputElement).value, 10))
      }
      style={{
        width: "100%",
        cursor: "pointer",
        accentColor: "var(--accent)",
        WebkitAppearance: "none",
        appearance: "none",
        height: "6px",
        borderRadius: "3px",
        background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${percentage}%, var(--cream) ${percentage}%, var(--cream-dark) 100%)`,
      }}
    />
  );
}

// ── wrong answer review block (shared by review + history)
function WrongReview({ wrong }: { wrong: WrongItem[] }) {
  if (wrong.length === 0)
    return (
      <div style={{ textAlign: "center", padding: "24px 0" }}>
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: fs(26),
            color: "var(--green)",
            marginBottom: 6,
          }}
        >
          Perfect score.
        </div>
        <div style={{ fontSize: fs(14), color: "var(--ink-muted)" }}>
          Every single answer was correct.
        </div>
      </div>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {wrong.map((w, idx) => (
        <div
          key={idx}
          style={{
            background: "var(--cream-dark)",
            border: "1px solid var(--cream-border)",
            borderRadius: 10,
            padding: 24,
          }}
        >
          <div
            style={{
              fontSize: fs(14),
              color: "var(--ink-muted)",
              fontWeight: 500,
              marginBottom: 12,
            }}
          >
            Question {w.number}
          </div>
          <div
            style={{
              fontSize: fs(16),
              color: "var(--ink)",
              lineHeight: 1.5,
              whiteSpace: "pre-wrap",
              marginBottom: 16,
            }}
          >
            {w.stem}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {w.chosen && w.chosen !== w.correctLetter && (
              <OptionCard
                letter={w.chosen}
                text={w.chosenText || "Your answer"}
                state="wrong"
                disabled
                trailing="Your answer"
              />
            )}
            <OptionCard
              letter={w.correctLetter}
              text={w.correctText}
              state="correct"
              disabled
              trailing="Correct"
            />
            {w.explanation && <Explanation>{w.explanation}</Explanation>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── previous exams view
function PreviousExams({ filterType }: { filterType: "exam" | "quiz" }) {
  const [allExams, setAllExams] = useState<SavedExam[]>(loadSavedExams);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const exams = allExams.filter((e) =>
    filterType === "exam"
      ? e.sessionType === "exam" || e.sessionType === "custom"
      : e.sessionType === "quiz",
  );

  function deleteExam(id: string) {
    const next = allExams.filter((e) => e.id !== id);
    setAllExams(next);
    try {
      localStorage.setItem(EXAMS_KEY, JSON.stringify(next));
    } catch {}
    setConfirmDelete(null);
    setExpanded(null);
  }

  const allSubjects = loadSubjects();

  if (exams.length === 0)
    return (
      <div style={{ padding: "32px 24px", textAlign: "center" }}>
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "calc(18px * var(--scale, 1))",
            color: "var(--ink)",
            marginBottom: 8,
          }}
        >
          {filterType === "exam"
            ? "No exams saved yet."
            : "No quizzes saved yet."}
        </div>
        <div
          style={{
            fontSize: "calc(13px * var(--scale, 1))",
            color: "var(--ink-muted)",
          }}
        >
          After finishing {filterType === "exam" ? "an exam" : "a quiz"}, save
          it to see it here.
        </div>
      </div>
    );

  return (
    <div
      style={{
        padding: "20px 24px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div
        style={{
          fontSize: "calc(12px * var(--scale, 1))",
          color: "var(--ink-muted)",
          marginBottom: 4,
        }}
      >
        {exams.length} {filterType === "exam" ? "exam" : "quiz"}
        {exams.length !== 1 ? (filterType === "exam" ? "s" : "zes") : ""} saved
      </div>
      {exams.map((exam) => {
        const isOpen = expanded === exam.id;
        const isConfirm = confirmDelete === exam.id;

        const matchedSubject = allSubjects.find((s) =>
          exam.examCode.toUpperCase().startsWith(s.short),
        );
        let displayName = matchedSubject
          ? `${matchedSubject.name} · ${exam.examCode}`
          : exam.examCode;
        if (exam.sessionType === "custom") {
          displayName = `Custom Exam · ${exam.examCode}`;
        } else if (exam.sessionType === "quiz") {
          displayName = matchedSubject
            ? `${matchedSubject.name} · Quiz`
            : `${exam.examCode}`;
        }

        return (
          <div
            key={exam.id}
            style={{
              background: "var(--cream)",
              border: "1px solid var(--cream-border)",
              borderRadius: "var(--radius)",
              overflow: "hidden",
            }}
          >
            {/* header row */}
            <div
              onClick={() => setExpanded(isOpen ? null : exam.id)}
              style={{
                padding: "12px 16px",
                display: "flex",
                alignItems: "center",
                gap: 12,
                cursor: "pointer",
              }}
            >
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginBottom: 3,
                  }}
                >
                  <span
                    style={{
                      fontSize: "calc(13px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                    }}
                  >
                    {displayName}
                  </span>
                  <span
                    style={{
                      fontSize: "calc(10px * var(--scale, 1))",
                      padding: "1px 6px",
                      borderRadius: 3,
                      background: scoreBg(exam.score),
                      color: scoreColor(exam.score),
                      fontWeight: 500,
                    }}
                  >
                    {scoreLabel(exam.score)}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: "calc(11px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  {formatDateDisplay(exam.date)} · {formatTime(exam.timeTaken)}{" "}
                  taken
                </div>
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div
                  style={{
                    fontFamily: "var(--font-display)",
                    fontSize: "calc(22px * var(--scale, 1))",
                    color: scoreColor(exam.score),
                    lineHeight: 1,
                  }}
                >
                  {exam.score}
                </div>
                <div
                  style={{
                    fontSize: "calc(10px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  {exam.correct}/{exam.total}
                </div>
              </div>
              <div
                style={{
                  fontSize: "calc(12px * var(--scale, 1))",
                  color: "var(--ink-faint)",
                  marginLeft: 4,
                }}
              >
                {isOpen ? "▲" : "▼"}
              </div>
            </div>

            {/* expanded content */}
            {isOpen && (
              <div
                style={{
                  borderTop: "1px solid var(--cream-border)",
                  padding: "14px 16px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    marginBottom: 14,
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      fontSize: "calc(11px * var(--scale, 1))",
                      padding: "3px 10px",
                      borderRadius: "var(--radius-sm)",
                      background: "var(--cream-dark)",
                      color: "var(--ink-muted)",
                    }}
                  >
                    Mode:{" "}
                    {exam.mode === "immediate"
                      ? "Immediate feedback"
                      : "Full exam"}
                  </div>
                  <div
                    style={{
                      fontSize: "calc(11px * var(--scale, 1))",
                      padding: "3px 10px",
                      borderRadius: "var(--radius-sm)",
                      background: "var(--cream-dark)",
                      color: "var(--ink-muted)",
                    }}
                  >
                    {exam.trimmed
                      ? exam.total - exam.correct
                      : exam.wrong.length}{" "}
                    wrong
                  </div>
                  <div
                    style={{
                      fontSize: "calc(11px * var(--scale, 1))",
                      padding: "3px 10px",
                      borderRadius: "var(--radius-sm)",
                      background: "var(--cream-dark)",
                      color: "var(--ink-muted)",
                    }}
                  >
                    Time: {formatTime(exam.timeTaken)}
                  </div>
                </div>

                {exam.wrong.length > 0 && (
                  <>
                    <div
                      style={{
                        fontSize: "calc(12px * var(--scale, 1))",
                        fontWeight: 500,
                        color: "var(--ink)",
                        marginBottom: 10,
                      }}
                    >
                      Incorrect answers — {exam.wrong.length}
                    </div>
                    <WrongReview wrong={exam.wrong} />
                  </>
                )}
                {exam.wrong.length === 0 && exam.trimmed && (
                  <div
                    style={{
                      fontSize: "calc(13px * var(--scale, 1))",
                      color: "var(--ink-faint)",
                      fontStyle: "italic",
                    }}
                  >
                    Wrong-answer details were removed to free up storage space.
                  </div>
                )}
                {exam.wrong.length === 0 && !exam.trimmed && (
                  <div
                    style={{
                      fontSize: "calc(13px * var(--scale, 1))",
                      color: "#3D6B4F",
                      fontStyle: "italic",
                    }}
                  >
                    All answers correct.
                  </div>
                )}

                <div
                  style={{
                    marginTop: 14,
                    display: "flex",
                    justifyContent: "flex-end",
                  }}
                >
                  {isConfirm ? (
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      <span
                        style={{
                          fontSize: "calc(12px * var(--scale, 1))",
                          color: "var(--ink-muted)",
                        }}
                      >
                        Delete this record?
                      </span>
                      <button
                        onClick={() => deleteExam(exam.id)}
                        style={{
                          ...smallBtn,
                          background: "var(--red-bg)",
                          color: "var(--red)",
                          border: "1px solid var(--red)",
                        }}
                      >
                        Yes, delete
                      </button>
                      <button
                        onClick={() => setConfirmDelete(null)}
                        style={smallBtn}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(exam.id)}
                      style={{ ...smallBtn, color: "var(--ink-faint)" }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── main component
export default function MockExam({
  isRestDay,
  onExamActiveChange,
}: {
  isRestDay: boolean;
  onExamActiveChange?: (isActive: boolean) => void;
}) {
  const [view, setView] = useState<
    "exam" | "history-exams" | "history-quizzes" | "shelving"
  >("exam");
  const [phase, setPhase] = useState<ExamPhase>("load");
  const [sessionType, setSessionType] = useState<SessionType>("exam");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [examCode, setExamCode] = useState("");
  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState("");
  const [mode, setMode] = useState<SessionMode>("end");
  const [dragOver, setDragOver] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [showClassifications, setShowClassifications] = useState(false);
  const [classificationType, setClassificationType] = useState<
    "DDC" | "LCC" | "MARC" | null
  >(null);
  const [classificationCount, setClassificationCount] = useState(15);
  const [showShelving, setShowShelving] = useState(false);
  const [shelvingType, setShelvingType] = useState<"DDC" | "LCC" | null>(null);
  const [shelvingCount, setShelvingCount] = useState(5);
  const [shelvingItems, setShelvingItems] = useState<{
    original: string[];
    shuffled: string[];
  } | null>(null);
  const [showUploadErrorModal, setShowUploadErrorModal] = useState<
    string | null
  >(null);
  const [subjectSelector, setSubjectSelector] = useState<{
    show: boolean;
    count: number;
  }>({ show: false, count: 0 });
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // rest day modal state
  const [restModalAction, setRestModalAction] = useState<(() => void) | null>(
    null,
  );

  // exam state
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [unsure, setUnsure] = useState<number[]>([]);
  const [deckAdded, setDeckAdded] = useState(0);
  const [reviewSummary, setReviewSummary] = useState<{
    advanced: number;
    mastered: number;
    relearn: number;
    held: number;
  } | null>(null);
  // refreshed whenever you return to the menu or finish a session
  const deckInfo = useMemo(() => deckStats(), [phase]);
  const [showBookmarksModal, setShowBookmarksModal] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  useEffect(() => {
    if (onExamActiveChange) onExamActiveChange(phase === "exam");
  }, [phase, onExamActiveChange]);

  // timer
  const [elapsed, setElapsed] = useState(0);
  const [saveStatus, setSaveStatus] = useState<{
    kind: "error" | "note";
    text: string;
  } | null>(null);
  const [examStartTime, setExamStartTime] = useState<Date | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [customDuration, setCustomDuration] = useState<number | null>(null);

  const examDuration =
    sessionType === "review"
      ? Infinity // untimed: the clock counts up instead
      : sessionType === "quiz"
        ? 900
        : sessionType === "custom" && customDuration
          ? customDuration
          : 3600;

  // saved result (for save prompt)
  const [pendingExam, setPendingExam] = useState<SavedExam | null>(null);
  const [saved, setSaved] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // stop timer on unmount
  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  // The timer is derived from the wall clock, not from counting ticks:
  // setInterval is throttled or paused when the window is in the background
  // or the computer sleeps, which used to make exams run longer than their
  // limit. Each tick just re-reads the clock.
  const startedAtRef = useRef<number | null>(null);
  const syncRef = useRef<() => void>(() => {});

  function secondsRunning(): number {
    if (startedAtRef.current === null) return elapsed;
    return Math.min(
      examDuration,
      Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)),
    );
  }

  function syncElapsed() {
    if (startedAtRef.current === null) return;
    const secs = secondsRunning();
    setElapsed((prev) => (prev === secs ? prev : secs));
    if (secs >= examDuration && timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }
  syncRef.current = syncElapsed;

  function startTimer() {
    stopTimer();
    startedAtRef.current = Date.now();
    setElapsed(0);
    setExamStartTime(new Date());
    timerRef.current = setInterval(() => syncRef.current(), 500);
  }

  function stopTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    startedAtRef.current = null;
  }

  // catch up immediately when the window wakes up or regains focus
  useEffect(() => {
    if (phase !== "exam") return;
    const onWake = () => syncRef.current();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [phase]);

  // watch elapsed to auto-finish when time runs out
  useEffect(() => {
    if (elapsed >= examDuration && phase === "exam") {
      finishExam(elapsed);
    }
  }, [elapsed, phase, examDuration]);

  // ── file loading
  function proceedAction(action: () => void) {
    if (isRestDay) {
      setRestModalAction(() => action);
    } else {
      action();
    }
  }

  function handleFile(file: File) {
    if (!file.name.endsWith(".txt")) {
      setShowUploadErrorModal("Please upload a .txt file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const metadata = parseExamMetadata(text);
      const code = metadata?.code;
      const parsed = parseQuestions(text);

      if (!code) {
        setShowUploadErrorModal(
          "Invalid format: Missing or invalid exam code. Ensure the file contains a subject code at the top (e.g., LOM_1).",
        );
        return;
      }
      if (parsed.length !== 100) {
        setShowUploadErrorModal(
          `Invalid format: A custom mock exam must contain exactly 100 questions. Found ${parsed.length} questions.`,
        );
        return;
      }

      const shuffledParsed = processQuestionsSubset(parsed, parsed.length);
      setQuestions(shuffledParsed);
      setExamCode(code);
      setCustomDuration(metadata?.durationSeconds ?? null);
      setFileName(file.name);
      setParseError("");
      setSessionType("custom");
      setPhase("configure");
    };
    reader.readAsText(file);
  }

  function onFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }
  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, []);

  async function fetchBuiltIn(
    subjectShort: string,
    count: number,
    isQuiz: boolean = false,
  ) {
    try {
      setParseError("");
      const res = await fetch(`QBank_${subjectShort}.txt`);
      if (!res.ok) {
        setParseError(
          `Could not load QBank_${subjectShort}.txt. Make sure the file exists in the public directory.`,
        );
        return;
      }
      const text = await res.text();
      let code = parseExamCode(text);
      if (!code) code = `${subjectShort}_1`; // Fallback code

      const parsedAll = parseQuestions(text);
      if (parsedAll.length === 0) {
        setParseError(
          "Under construction. Questions for this subject will be added in a future update.",
        );
        return;
      }

      const subset = processQuestionsSubset(parsedAll, count);

      setQuestions(subset);
      setExamCode(code);
      setFileName(`QBank_${subjectShort}.txt`);
      setSessionType(isQuiz ? "quiz" : "exam");
      setPhase("configure");
      setSubjectSelector({ show: false, count: 0 });
    } catch (err) {
      setParseError("Error fetching question bank: " + String(err));
    }
  }

  // ── exam logic
  function startExam() {
    setCurrent(0);
    setAnswers({});
    setRevealed({});
    setBookmarks([]);
    setUnsure([]);
    setDeckAdded(0);
    setReviewSummary(null);
    setPendingExam(null);
    setSaved(false);
    setSaveStatus(null);
    setPhase("exam");
    startTimer();
  }

  /** Starts an untimed, immediate-feedback session from the cards due today. */
  function startReview() {
    const due = dueCards(new Date()).slice(0, REVIEW_BATCH);
    if (due.length === 0) return;
    const qs: Question[] = due.map((c, i) => ({
      number: i + 1,
      stem: c.stem,
      explanation: c.explanation,
      cardId: c.id,
      options: shuffleArray(c.options).map((o, j) => ({
        ...o,
        letter: String.fromCharCode(65 + j),
      })),
    }));
    setQuestions(qs);
    setExamCode("Review deck");
    setFileName("");
    setSessionType("review");
    setMode("immediate");
    setCurrent(0);
    setAnswers({});
    setRevealed({});
    setBookmarks([]);
    setUnsure([]);
    setDeckAdded(0);
    setReviewSummary(null);
    setPendingExam(null);
    setSaved(false);
    setSaveStatus(null);
    setPhase("exam");
    startTimer();
  }

  function choose(letter: string) {
    if (answers[current] !== undefined && mode === "immediate") return;
    setAnswers((prev) => ({ ...prev, [current]: letter }));
    if (mode === "immediate")
      setRevealed((prev) => ({ ...prev, [current]: true }));
  }

  function next() {
    if (current < questions.length - 1) setCurrent((c) => c + 1);
    else setShowFinishConfirm(true);
  }
  function prev() {
    if (current > 0) setCurrent((c) => c - 1);
  }

  function finishExam(timeTaken: number) {
    stopTimer();
    setElapsed(timeTaken);
    // compute results using current answers state directly
    const currentAnswers = answers;
    const correct = questions.filter((q, i) => {
      const chosen = currentAnswers[i];
      return chosen && q.options.find((o) => o.letter === chosen)?.correct;
    }).length;
    const score = Math.round((correct / questions.length) * 100);
    const isRight = (i: number) => {
      const c = currentAnswers[i];
      return !!c && !!questions[i].options.find((o) => o.letter === c)?.correct;
    };

    // Review-deck sessions only reschedule cards: no score, no daily-streak credit.
    if (sessionType === "review") {
      const results = questions.flatMap((q, i) => {
        if (!currentAnswers[i] || !q.cardId) return [];
        const outcome: ReviewOutcome = !isRight(i)
          ? "wrong"
          : unsure.includes(i)
            ? "unsure"
            : "right";
        return [{ id: q.cardId, outcome }];
      });
      setReviewSummary(applyReview(results));
      setPendingExam(null);
      setPhase("review");
      return;
    }

    // Missed and "not sure" questions go into the spaced-repetition deck.
    const deckInputs: DeckInput[] = [];
    questions.forEach((q, i) => {
      const base = {
        stem: q.stem,
        options: q.options,
        explanation: q.explanation,
      };
      if (currentAnswers[i] && !isRight(i))
        deckInputs.push({ ...base, kind: "wrong" });
      else if (unsure.includes(i)) deckInputs.push({ ...base, kind: "unsure" });
    });
    setDeckAdded(addToDeck(deckInputs));
    const unsureRightCount = unsure.filter((i) => isRight(i)).length;

    // Log differently based on session type
    if (sessionType === "exam" || sessionType === "custom") {
      saveJSON(scoreKey(new Date()), score);
    } else {
      saveJSON(quizCompletedKey(new Date()), true);
    }

    const wrong: WrongItem[] = questions
      .map((q, i) => {
        const chosen = currentAnswers[i];
        const chosenOpt = q.options.find((o) => o.letter === chosen);
        const correctOpt = q.options.find((o) => o.correct);
        const isWrong =
          !chosen || !q.options.find((o) => o.letter === chosen)?.correct;
        if (!isWrong) return null;
        return {
          number: q.number,
          stem: q.stem,
          chosen,
          chosenText: chosenOpt?.text,
          correctLetter: correctOpt?.letter || "",
          correctText: correctOpt?.text || "",
          explanation: q.explanation,
        };
      })
      .filter(Boolean) as WrongItem[];

    const examRecord: SavedExam = {
      id: `${examCode || "EXAM"}-${Date.now()}`,
      examCode: examCode || fileName.replace(".txt", ""),
      date: new Date().toISOString(),
      score,
      correct,
      total: questions.length,
      timeTaken,
      mode,
      wrong,
      sessionType,
      ...(unsure.length > 0
        ? { unsure: unsure.length, confident: correct - unsureRightCount }
        : {}),
    };

    setPendingExam(examRecord);
    setPhase("review");
  }

  function saveExam() {
    if (!pendingExam) return;
    const result = appendSavedExam(pendingExam);
    if (!result.saved) {
      setSaveStatus({
        kind: "error",
        text: "Couldn't save: storage is full or unavailable. Export a backup from Settings, then free up space.",
      });
      return;
    }
    setSaved(true);
    setSaveStatus(
      result.trimmed > 0
        ? {
            kind: "note",
            text: `Saved. To make room, wrong-answer details were removed from ${result.trimmed} older exam${result.trimmed === 1 ? "" : "s"} (their scores were kept).`,
          }
        : null,
    );
  }

  function reset() {
    stopTimer();
    setPhase("load");
    setQuestions([]);
    setFileName("");
    setExamCode("");
    setAnswers({});
    setRevealed({});
    setElapsed(0);
    setPendingExam(null);
    setSaved(false);
    setSaveStatus(null);
    setUnsure([]);
    setBookmarks([]);
    setDeckAdded(0);
    setReviewSummary(null);
  }

  async function fetchClassification(
    type: "DDC" | "LCC" | "MARC",
    difficulty: "Easy" | "Hard" | "Tags" | "Subfields" | "Both",
    count: number,
  ) {
    try {
      setParseError("");
      const filename = `${type}.txt`;
      const res = await fetch(filename);
      if (!res.ok) {
        setParseError(
          `Could not load ${filename}. Make sure the file exists in the public directory.`,
        );
        return;
      }
      const text = await res.text();

      const items: { code: string; description: string }[] = [];
      const marcTags: { code: string; description: string }[] = [];
      const marcSubfields: {
        tagCode: string;
        tagDesc: string;
        code: string;
        description: string;
      }[] = [];

      const lines = text.split("\n").map((l) => l.trim());

      let inEasyHeader = false;
      let currentMarcTag: { code: string; description: string } | null = null;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];

        if (type === "MARC") {
          // Parse MARC tags e.g. "100 = Main Entry – Personal Name"
          const tagMatch = line.match(/^(\d{3})\s*=\s*(.+)$/);
          if (tagMatch) {
            currentMarcTag = {
              code: tagMatch[1].trim(),
              description: tagMatch[2].trim(),
            };
            marcTags.push(currentMarcTag);
          } else if (line.startsWith("$") && currentMarcTag) {
            // Parse MARC subfields e.g. "$a = Personal name"
            const subMatch = line.match(/^(\$[a-z0-9])\s*=\s*(.+)$/);
            if (subMatch) {
              marcSubfields.push({
                tagCode: currentMarcTag.code,
                tagDesc: currentMarcTag.description,
                code: subMatch[1].trim(),
                description: subMatch[2].trim(),
              });
            }
          }
        } else if (type === "DDC") {
          if (line.startsWith("###")) {
            // It's a 100-division header
            inEasyHeader = true;
            if (difficulty === "Easy") {
              const match = line.match(/###\s*([0-9]+)\s*—\s*(.+)/);
              if (match) {
                items.push({
                  code: match[1].trim(),
                  description: match[2].trim(),
                });
              }
            }
          } else if (line.startsWith("##") && !line.startsWith("###")) {
            inEasyHeader = false;
          }
        } else if (type === "LCC") {
          if (line.startsWith("##") && !line.startsWith("###")) {
            inEasyHeader = true;
            if (difficulty === "Easy") {
              const match = line.match(/##\s*([A-Z]+)\s*—\s*(.+)/);
              if (match) {
                items.push({
                  code: match[1].trim(),
                  description: match[2].trim(),
                });
              }
            }
          } else if (line.startsWith("#")) {
            inEasyHeader = false;
          }
        }

        // If hard mode, parse everything from the markdown tables
        if (
          difficulty === "Hard" &&
          line.startsWith("|") &&
          !line.includes("---") &&
          !line.toLowerCase().includes("description")
        ) {
          const parts = line.split("|").map((p) => p.trim());
          if (parts.length >= 3) {
            const code = parts[1];
            const description = parts[2];
            if (
              code &&
              description &&
              !description.toLowerCase().includes("no longer used") &&
              !description.toLowerCase().includes("unassigned")
            ) {
              items.push({ code, description });
            }
          }
        }
      }

      const generatedQuestions: Question[] = [];

      if (type === "MARC") {
        if (marcTags.length < 4) {
          setParseError(
            `Not enough MARC tags in ${type}.txt to generate questions.`,
          );
          return;
        }

        // Generate MARC questions
        for (let i = 0; i < count; i++) {
          let qType: "Tags" | "Subfields" = "Tags";
          if (difficulty === "Both") {
            qType = Math.random() > 0.5 ? "Tags" : "Subfields";
          } else if (difficulty === "Subfields") {
            qType = "Subfields";
          }

          // If Subfields mode is chosen but there are no subfields at all, fallback to Tags
          if (qType === "Subfields" && marcSubfields.length === 0) {
            qType = "Tags";
          }

          let stem = "";
          let correctText = "";
          let explanation = "";
          const wrongOptions: string[] = [];

          if (qType === "Tags") {
            const isAskCode = Math.random() > 0.5;
            const target =
              marcTags[Math.floor(Math.random() * marcTags.length)];

            if (isAskCode) {
              stem = `Which MARC tag is used for "${target.description}"?`;
              correctText = target.code;
              explanation = `MARC tag ${target.code} represents ${target.description}.`;
              const wrongItems = shuffleArray(
                marcTags.filter((t) => t.code !== target.code),
              ).slice(0, 3);
              wrongOptions.push(...wrongItems.map((w) => w.code));
            } else {
              stem = `What does MARC tag "${target.code}" represent?`;
              correctText = target.description;
              explanation = `MARC tag ${target.code} represents ${target.description}.`;
              const wrongItems = shuffleArray(
                marcTags.filter((t) => t.code !== target.code),
              ).slice(0, 3);
              wrongOptions.push(...wrongItems.map((w) => w.description));
            }
          } else {
            // Subfields mode
            const target =
              marcSubfields[Math.floor(Math.random() * marcSubfields.length)];
            const isAskCode = Math.random() > 0.5;

            if (isAskCode) {
              stem = `Under MARC tag ${target.tagCode} (${target.tagDesc}), which subfield code is used for "${target.description}"?`;
              correctText = target.code;
              explanation = `Under MARC tag ${target.tagCode}, the subfield code for "${target.description}" is ${target.code}.`;

              let others = marcSubfields.filter(
                (s) => s.tagCode === target.tagCode && s.code !== target.code,
              );
              if (others.length < 3) {
                const extras = marcSubfields.filter(
                  (s) => s.tagCode !== target.tagCode && s.code !== target.code,
                );
                others = others.concat(shuffleArray(extras));
              }
              const wrongItems = shuffleArray(others).slice(0, 3);
              // Ensure uniqueness in options
              const uniqueWrongs = Array.from(
                new Set(wrongItems.map((w) => w.code)),
              );
              while (uniqueWrongs.length < 3) {
                const extras = shuffleArray(
                  marcSubfields.filter(
                    (s) =>
                      s.code !== target.code && !uniqueWrongs.includes(s.code),
                  ),
                );
                if (extras.length > 0) uniqueWrongs.push(extras[0].code);
                else break; // Fallback safety
              }
              wrongOptions.push(...uniqueWrongs.slice(0, 3));
            } else {
              stem = `Under MARC tag ${target.tagCode} (${target.tagDesc}), what does subfield code "${target.code}" represent?`;
              correctText = target.description;
              explanation = `Under MARC tag ${target.tagCode}, subfield code ${target.code} represents "${target.description}".`;

              let others = marcSubfields.filter(
                (s) =>
                  s.tagCode === target.tagCode &&
                  s.description !== target.description,
              );
              if (others.length < 3) {
                const extras = marcSubfields.filter(
                  (s) =>
                    s.tagCode !== target.tagCode &&
                    s.description !== target.description,
                );
                others = others.concat(shuffleArray(extras));
              }
              const wrongItems = shuffleArray(others).slice(0, 3);
              // Ensure uniqueness in options
              const uniqueWrongs = Array.from(
                new Set(wrongItems.map((w) => w.description)),
              );
              while (uniqueWrongs.length < 3) {
                const extras = shuffleArray(
                  marcSubfields.filter(
                    (s) =>
                      s.description !== target.description &&
                      !uniqueWrongs.includes(s.description),
                  ),
                );
                if (extras.length > 0) uniqueWrongs.push(extras[0].description);
                else break; // Fallback safety
              }
              wrongOptions.push(...uniqueWrongs.slice(0, 3));
            }
          }

          while (wrongOptions.length < 3) {
            wrongOptions.push(`Distractor ${wrongOptions.length + 1}`);
          }

          const options: Option[] = [
            { letter: "A", text: correctText, correct: true },
          ];
          wrongOptions.slice(0, 3).forEach((wText, idx) => {
            options.push({
              letter: String.fromCharCode(66 + idx),
              text: wText,
              correct: false,
            });
          });

          const shuffledOptions = shuffleArray(options).map((opt, idx) => ({
            ...opt,
            letter: String.fromCharCode(65 + idx),
          }));

          generatedQuestions.push({
            number: i + 1,
            stem,
            options: shuffledOptions,
            explanation,
          });
        }
      } else {
        if (items.length < 4) {
          setParseError(
            `Not enough items in ${type}.txt to generate questions.`,
          );
          return;
        }

        // Shuffle items to select questions for DDC/LCC
        const shuffledItems = shuffleArray(items);
        const limit = Math.min(count, shuffledItems.length);

        for (let i = 0; i < limit; i++) {
          const item = shuffledItems[i];
          const isAskCode = Math.random() > 0.5;

          let stem = "";
          let correctText = "";

          if (isAskCode) {
            stem = `What is the ${type} subclass for "${item.description}"?`;
            correctText = item.code;
          } else {
            stem = `What subject does the ${type} subclass "${item.code}" represent?`;
            correctText = item.description;
          }

          const options: Option[] = [
            { letter: "A", text: correctText, correct: true },
          ];

          // Pick 3 random wrong options
          const wrongItems = shuffleArray(
            items.filter((x) => x.code !== item.code),
          ).slice(0, 3);
          wrongItems.forEach((w, idx) => {
            options.push({
              letter: String.fromCharCode(66 + idx), // B, C, D
              text: isAskCode ? w.code : w.description,
              correct: false,
            });
          });

          // Shuffle options
          const shuffledOptions = shuffleArray(options).map((opt, idx) => ({
            ...opt,
            letter: String.fromCharCode(65 + idx), // A, B, C, D
          }));

          generatedQuestions.push({
            number: i + 1,
            stem,
            options: shuffledOptions,
            explanation: `The ${type} classification for "${item.description}" is ${item.code}.`,
          });
        }
      }

      setQuestions(generatedQuestions);
      setExamCode(`${type} ${difficulty} Quiz`);
      setFileName(filename);
      setSessionType("classification");

      // Setup immediately and skip configure phase
      setMode("immediate");
      setShowClassifications(false);
      setClassificationType(null);
      setCurrent(0);
      setAnswers({});
      setRevealed({});
      setBookmarks([]);
      setUnsure([]);
      setDeckAdded(0);
      setReviewSummary(null);
      setPendingExam(null);
      setSaved(false);
      setSaveStatus(null);
      setPhase("exam");
      startTimer();
    } catch (err) {
      setParseError("Error fetching classification data: " + String(err));
    }
  }

  // ── computed
  const answeredCount = Object.keys(answers).length;
  const correctCount = questions.filter((q, i) => {
    const c = answers[i];
    return c && q.options.find((o) => o.letter === c)?.correct;
  }).length;
  const scorePercent =
    questions.length > 0
      ? Math.round((correctCount / questions.length) * 100)
      : 0;
  const wrongItems: WrongItem[] = questions
    .map((q, i) => {
      const chosen = answers[i];
      const chosenOpt = q.options.find((o) => o.letter === chosen);
      const correctOpt = q.options.find((o) => o.correct);
      if (chosen && q.options.find((o) => o.letter === chosen)?.correct)
        return null;
      return {
        number: q.number,
        stem: q.stem,
        chosen,
        chosenText: chosenOpt?.text,
        correctLetter: correctOpt?.letter || "",
        correctText: correctOpt?.text || "",
        explanation: q.explanation,
      };
    })
    .filter(Boolean) as WrongItem[];

  const isCorrectAt = (i: number) => {
    const c = answers[i];
    return !!c && !!questions[i]?.options.find((o) => o.letter === c)?.correct;
  };
  const unsureCount = unsure.filter((i) => i < questions.length).length;
  const unsureRight = unsure.filter((i) => isCorrectAt(i)).length;
  const confidentPercent =
    questions.length > 0
      ? Math.round(((correctCount - unsureRight) / questions.length) * 100)
      : 0;
  // answered correctly but flagged as a guess
  const unsureRightItems: WrongItem[] = unsure
    .filter((i) => i < questions.length && isCorrectAt(i))
    .sort((a, b) => a - b)
    .map((i) => {
      const q = questions[i];
      const co = q.options.find((o) => o.correct);
      return {
        number: q.number,
        stem: q.stem,
        chosen: co?.letter,
        chosenText: co?.text,
        correctLetter: co?.letter || "",
        correctText: co?.text || "",
        explanation: q.explanation,
      };
    });
  const isReviewSession = sessionType === "review";

  const q = questions[current];
  const chosenLetter = answers[current];
  const isRevealed =
    mode === "immediate" ? !!revealed[current] : phase === "review";
  const timedOut = elapsed >= examDuration;

  // LLE TOS weighting logic
  const allSubjects = loadSubjects();

  const matchedSubject = allSubjects.find((s) =>
    examCode.toUpperCase().startsWith(s.short),
  );
  const weightedContribution =
    matchedSubject && matchedSubject.weight
      ? (scorePercent / 100) * matchedSubject.weight
      : null;

  // ── tab bar
  const tabBar = (
    <div
      style={{
        display: "flex",
        gap: 4,
        borderBottom: "1px solid var(--cream-border)",
        padding: "0 24px",
        overflowX: "auto",
        flexShrink: 0,
      }}
    >
      {(["exam", "history-exams", "history-quizzes"] as const).map((t) => (
        <button
          key={t}
          onClick={() => setView(t)}
          style={{
            fontFamily: "var(--font-body)",
            fontSize: "calc(12px * var(--scale, 1))",
            padding: "12px 18px",
            background: "none",
            border: "none",
            borderBottom:
              view === t ? "2px solid var(--accent)" : "2px solid transparent",
            color: view === t ? "var(--ink)" : "var(--ink-faint)",
            cursor: "pointer",
            fontWeight: 600,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            transition: "color 0.2s ease, border-color 0.2s ease",
            whiteSpace: "nowrap",
          }}
        >
          {t === "history-exams"
            ? "Previous Exams"
            : t === "history-quizzes"
              ? "Previous Quizzes"
              : "Exam"}
        </button>
      ))}
    </div>
  );

  // ── upload error modal (global to component for "load" phase logic which handles file selection)
  const uploadErrorModal = showUploadErrorModal && (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(0, 0, 0, 0.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        padding: "24px",
      }}
    >
      <div
        style={{
          background: "var(--cream)",
          border: "1px solid var(--cream-border)",
          borderRadius: "var(--radius)",
          padding: "24px",
          width: "100%",
          maxWidth: 320,
        }}
      >
        <h3
          style={{
            margin: "0 0 8px 0",
            fontSize: "calc(16px * var(--scale, 1))",
            fontWeight: 600,
            color: "#8B3A3A",
          }}
        >
          Upload Error
        </h3>
        <p
          style={{
            margin: "0 0 20px 0",
            fontSize: "calc(13px * var(--scale, 1))",
            color: "var(--ink-muted)",
            lineHeight: 1.4,
          }}
        >
          {showUploadErrorModal}
        </p>
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <button
            onClick={() => setShowUploadErrorModal(null)}
            style={{
              padding: "8px 16px",
              background: "var(--cream-dark)",
              border: "1px solid var(--cream-border)",
              borderRadius: "var(--radius-sm)",
              color: "var(--ink)",
              fontSize: "calc(13px * var(--scale, 1))",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );

  // ── render wrapper
  const renderWithTabBar = (
    content: React.ReactNode,
    showTabBar: boolean = true,
  ) => (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {showTabBar && tabBar}
      {content}
    </div>
  );

  // ── render: shelving
  if (view === "shelving" && shelvingItems) {
    return renderWithTabBar(
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          padding: "24px 50px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            marginBottom: 24,
            gap: 12,
          }}
        >
          <button
            onClick={() => {
              setView("exam");
              setShelvingItems(null);
            }}
            style={{
              ...examNavBtn,
              padding: "6px 12px",
              fontSize: fs(12),
              fontWeight: 600,
              letterSpacing: "0.02em",
            }}
          >
            ← Back
          </button>
          <div>
            <div
              style={{
                fontSize: fs(11),
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "var(--accent)",
                fontWeight: 600,
                marginBottom: 6,
              }}
            >
              {shelvingType} · Arrange the sequence
            </div>
            <div
              style={{
                fontSize: fs(30),
                fontFamily: "var(--font-display)",
                color: "var(--ink)",
                lineHeight: 1.1,
              }}
            >
              Shelving Practice
            </div>
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          <ShelvingInteractive
            key={`${shelvingType}-${shelvingItems.original.join(",")}`}
            items={shelvingItems.shuffled}
            originalItems={shelvingItems.original}
            showCorrectAnswerOnFail={true}
            onConfirm={(correct) => {
              // Practice mode only, no score logging required
            }}
            onRetry={() => {
              const seedIndex = Math.floor(
                Math.random() * shelvingItems.original.length,
              );
              const seed = shelvingItems.original[seedIndex];
              const selected = generateVariations(
                seed,
                shelvingCount,
                shelvingType as "DDC" | "LCC",
              );
              setShelvingItems({
                original: selected,
                shuffled: shuffleArray(selected),
              });
            }}
          />
        </div>
      </div>,
    );
  }

  // ── render: history
  if (view === "history-exams" || view === "history-quizzes")
    return renderWithTabBar(
      <div style={{ flex: 1, overflowY: "auto" }}>
        <PreviousExams
          filterType={view === "history-exams" ? "exam" : "quiz"}
        />
      </div>,
    );

  const percentage: number = ((shelvingCount - 1) / (10 - 1)) * 100;

  // ── render: load
  if (phase === "load" && view === "exam")
    return renderWithTabBar(
      <>
        {uploadErrorModal}
        <div
          style={{
            padding: "24px",
            maxWidth: 560,
            margin: "0 auto",
            width: "100%",
          }}
        >
          <div style={{ marginBottom: 24 }}>
            <div
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "calc(20px * var(--scale, 1))",
                color: "var(--ink)",
                marginBottom: 4,
              }}
            >
              Practice
            </div>
            <div
              style={{
                fontSize: "calc(13px * var(--scale, 1))",
                color: "var(--ink-muted)",
              }}
            >
              {subjectSelector.show
                ? "Select a subject to begin."
                : "Choose a mode to begin your session."}
            </div>
          </div>

          {parseError && (
            <div
              style={{
                fontSize: "calc(12px * var(--scale, 1))",
                color: "#8B3A3A",
                background: "#F5E8E8",
                padding: "8px 12px",
                borderRadius: "var(--radius-sm)",
                marginBottom: 16,
              }}
            >
              {parseError}
            </div>
          )}

          {subjectSelector.show ? (
            <div>
              <button
                onClick={() => {
                  setSubjectSelector({ show: false, count: 0 });
                  setParseError("");
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--ink-muted)",
                  fontSize: "calc(13px * var(--scale, 1))",
                  cursor: "pointer",
                  marginBottom: 16,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                ← Back to modes
              </button>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
                {allSubjects.map((subj) => (
                  <button
                    key={subj.short}
                    onClick={() =>
                      fetchBuiltIn(
                        subj.short,
                        subjectSelector.count,
                        subjectSelector.count === 15,
                      )
                    }
                    style={{
                      padding: "16px 20px",
                      background: "var(--cream)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius)",
                      cursor: "pointer",
                      textAlign: "left",
                      fontFamily: "var(--font-body)",
                      transition: "background 0.15s, border 0.15s",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "calc(15px * var(--scale, 1))",
                        fontWeight: 500,
                        color: "var(--ink)",
                        marginBottom: 4,
                      }}
                    >
                      {subj.short}
                    </div>
                    <div
                      style={{
                        fontSize: "calc(12px * var(--scale, 1))",
                        color: "var(--ink-muted)",
                        lineHeight: 1.4,
                      }}
                    >
                      {subj.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : showClassifications ? (
            <div>
              <button
                onClick={() => {
                  if (classificationType === "MARC") {
                    setClassificationType(null);
                    setShowClassifications(false);
                  } else if (classificationType) {
                    setClassificationType(null);
                  } else {
                    setShowClassifications(false);
                  }
                  setParseError("");
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--ink-muted)",
                  fontSize: "calc(13px * var(--scale, 1))",
                  cursor: "pointer",
                  marginBottom: 16,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                ←{" "}
                {classificationType && classificationType !== "MARC"
                  ? "Back to Classifications"
                  : "Back to modes"}
              </button>

              {!classificationType ? (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <button
                    onClick={() => setClassificationType("DDC")}
                    style={{
                      padding: "16px 20px",
                      background: "var(--cream)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius)",
                      cursor: "pointer",
                      textAlign: "left",
                      fontFamily: "var(--font-body)",
                      transition: "background 0.15s, border 0.15s",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: "calc(15px * var(--scale, 1))",
                          fontWeight: 500,
                          color: "var(--ink)",
                          marginBottom: 4,
                        }}
                      >
                        Dewey Decimal Classification
                      </div>
                      <div
                        style={{
                          fontSize: "calc(12px * var(--scale, 1))",
                          color: "var(--ink-muted)",
                          lineHeight: 1.4,
                        }}
                      >
                        Practice DDC numbers and their corresponding subjects.
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: "calc(18px * var(--scale, 1))",
                        color: "var(--ink-faint)",
                      }}
                    >
                      →
                    </div>
                  </button>

                  <button
                    onClick={() => setClassificationType("LCC")}
                    style={{
                      padding: "16px 20px",
                      background: "var(--cream)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius)",
                      cursor: "pointer",
                      textAlign: "left",
                      fontFamily: "var(--font-body)",
                      transition: "background 0.15s, border 0.15s",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: "calc(15px * var(--scale, 1))",
                          fontWeight: 500,
                          color: "var(--ink)",
                          marginBottom: 4,
                        }}
                      >
                        Library of Congress Classification
                      </div>
                      <div
                        style={{
                          fontSize: "calc(12px * var(--scale, 1))",
                          color: "var(--ink-muted)",
                          lineHeight: 1.4,
                        }}
                      >
                        Practice LCC subclasses and their corresponding
                        subjects.
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: "calc(18px * var(--scale, 1))",
                        color: "var(--ink-faint)",
                      }}
                    >
                      →
                    </div>
                  </button>
                </div>
              ) : (
                <>
                  <div style={{ marginBottom: 20 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginBottom: 8,
                        fontSize: "calc(13px * var(--scale, 1))",
                        fontWeight: 500,
                        color: "var(--ink)",
                      }}
                    >
                      <span>Number of Questions</span>
                      <span style={{ color: "var(--accent)" }}>
                        {classificationCount}
                      </span>
                    </div>
                    <CustomSlider
                      min={1}
                      max={50}
                      value={classificationCount}
                      onChange={setClassificationCount}
                    />
                  </div>

                  <div
                    style={{
                      fontSize: "calc(13px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 12,
                    }}
                  >
                    Select{" "}
                    {classificationType === "MARC" ? "Mode" : "Difficulty"}
                  </div>
                  {classificationType === "MARC" ? (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                      }}
                    >
                      <button
                        onClick={() =>
                          proceedAction(() =>
                            fetchClassification(
                              classificationType,
                              "Tags",
                              classificationCount,
                            ),
                          )
                        }
                        style={{
                          padding: "16px 20px",
                          background: "var(--cream)",
                          border: "1px solid var(--cream-border)",
                          borderRadius: "var(--radius)",
                          cursor: "pointer",
                          textAlign: "left",
                          fontFamily: "var(--font-body)",
                          transition: "background 0.15s, border 0.15s",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "calc(15px * var(--scale, 1))",
                            fontWeight: 500,
                            color: "var(--ink)",
                            marginBottom: 4,
                          }}
                        >
                          MARC Tags
                        </div>
                        <div
                          style={{
                            fontSize: "calc(12px * var(--scale, 1))",
                            color: "var(--ink-muted)",
                            lineHeight: 1.4,
                          }}
                        >
                          Practice identifying tags and their meanings.
                        </div>
                      </button>
                      <button
                        onClick={() =>
                          proceedAction(() =>
                            fetchClassification(
                              classificationType,
                              "Subfields",
                              classificationCount,
                            ),
                          )
                        }
                        style={{
                          padding: "16px 20px",
                          background: "var(--cream)",
                          border: "1px solid var(--cream-border)",
                          borderRadius: "var(--radius)",
                          cursor: "pointer",
                          textAlign: "left",
                          fontFamily: "var(--font-body)",
                          transition: "background 0.15s, border 0.15s",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "calc(15px * var(--scale, 1))",
                            fontWeight: 500,
                            color: "var(--ink)",
                            marginBottom: 4,
                          }}
                        >
                          Subfields
                        </div>
                        <div
                          style={{
                            fontSize: "calc(12px * var(--scale, 1))",
                            color: "var(--ink-muted)",
                            lineHeight: 1.4,
                          }}
                        >
                          Practice identifying subfields given a tag.
                        </div>
                      </button>
                      <button
                        onClick={() =>
                          proceedAction(() =>
                            fetchClassification(
                              classificationType,
                              "Both",
                              classificationCount,
                            ),
                          )
                        }
                        style={{
                          padding: "16px 20px",
                          background: "var(--cream)",
                          border: "1px solid var(--cream-border)",
                          borderRadius: "var(--radius)",
                          cursor: "pointer",
                          textAlign: "left",
                          fontFamily: "var(--font-body)",
                          transition: "background 0.15s, border 0.15s",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "calc(15px * var(--scale, 1))",
                            fontWeight: 500,
                            color: "var(--ink)",
                            marginBottom: 4,
                          }}
                        >
                          Both
                        </div>
                        <div
                          style={{
                            fontSize: "calc(12px * var(--scale, 1))",
                            color: "var(--ink-muted)",
                            lineHeight: 1.4,
                          }}
                        >
                          A mix of tags and subfield questions.
                        </div>
                      </button>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                      }}
                    >
                      <button
                        onClick={() =>
                          proceedAction(() =>
                            fetchClassification(
                              classificationType,
                              "Easy",
                              classificationCount,
                            ),
                          )
                        }
                        style={{
                          padding: "16px 20px",
                          background: "var(--cream)",
                          border: "1px solid var(--cream-border)",
                          borderRadius: "var(--radius)",
                          cursor: "pointer",
                          textAlign: "left",
                          fontFamily: "var(--font-body)",
                          transition: "background 0.15s, border 0.15s",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "calc(15px * var(--scale, 1))",
                            fontWeight: 500,
                            color: "var(--ink)",
                            marginBottom: 4,
                          }}
                        >
                          Easy
                        </div>
                        <div
                          style={{
                            fontSize: "calc(12px * var(--scale, 1))",
                            color: "var(--ink-muted)",
                            lineHeight: 1.4,
                          }}
                        >
                          {classificationType === "DDC"
                            ? "100 Divisions"
                            : "21 Main Classes/Letters"}
                        </div>
                      </button>

                      <button
                        onClick={() =>
                          proceedAction(() =>
                            fetchClassification(
                              classificationType,
                              "Hard",
                              classificationCount,
                            ),
                          )
                        }
                        style={{
                          padding: "16px 20px",
                          background: "var(--cream)",
                          border: "1px solid var(--cream-border)",
                          borderRadius: "var(--radius)",
                          cursor: "pointer",
                          textAlign: "left",
                          fontFamily: "var(--font-body)",
                          transition: "background 0.15s, border 0.15s",
                        }}
                      >
                        <div
                          style={{
                            fontSize: "calc(15px * var(--scale, 1))",
                            fontWeight: 500,
                            color: "var(--ink)",
                            marginBottom: 4,
                          }}
                        >
                          Hard
                        </div>
                        <div
                          style={{
                            fontSize: "calc(12px * var(--scale, 1))",
                            color: "var(--ink-muted)",
                            lineHeight: 1.4,
                          }}
                        >
                          {classificationType === "DDC"
                            ? "1000 Divisions"
                            : "250 Subclasses"}
                        </div>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : showShelving ? (
            <div>
              <button
                onClick={() => setShowShelving(false)}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--ink-muted)",
                  fontSize: "calc(13px * var(--scale, 1))",
                  cursor: "pointer",
                  marginBottom: 16,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                ← Back to modes
              </button>

              {!shelvingType ? (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 12 }}
                >
                  <button
                    onClick={() => setShelvingType("DDC")}
                    style={{
                      padding: "16px 20px",
                      background: "var(--cream)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius)",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontFamily: "var(--font-body)",
                      transition: "background 0.15s, border 0.15s",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: "calc(15px * var(--scale, 1))",
                          fontWeight: 500,
                          color: "var(--ink)",
                          marginBottom: 4,
                        }}
                      >
                        Dewey Decimal Classification
                      </div>
                      <div
                        style={{
                          fontSize: "calc(12px * var(--scale, 1))",
                          color: "var(--ink-muted)",
                          textAlign: "left",
                        }}
                      >
                        Practice sorting DDC call numbers.
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: "calc(18px * var(--scale, 1))",
                        color: "var(--ink-faint)",
                      }}
                    >
                      →
                    </div>
                  </button>

                  <button
                    onClick={() => setShelvingType("LCC")}
                    style={{
                      padding: "16px 20px",
                      background: "var(--cream)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius)",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      fontFamily: "var(--font-body)",
                      transition: "background 0.15s, border 0.15s",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: "calc(15px * var(--scale, 1))",
                          fontWeight: 500,
                          color: "var(--ink)",
                          marginBottom: 4,
                        }}
                      >
                        Library of Congress Classification
                      </div>
                      <div
                        style={{
                          fontSize: "calc(12px * var(--scale, 1))",
                          color: "var(--ink-muted)",
                          textAlign: "left",
                        }}
                      >
                        Practice sorting LCC call numbers.
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: "calc(18px * var(--scale, 1))",
                        color: "var(--ink-faint)",
                      }}
                    >
                      →
                    </div>
                  </button>
                </div>
              ) : (
                <div
                  style={{ display: "flex", flexDirection: "column", gap: 16 }}
                >
                  <div
                    style={{
                      background: "var(--cream)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius)",
                      padding: "16px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginBottom: 8,
                        fontSize: "calc(13px * var(--scale, 1))",
                        fontWeight: 500,
                        color: "var(--ink)",
                      }}
                    >
                      <span>Number of items to sort</span>
                      <span style={{ color: "var(--accent)" }}>
                        {shelvingCount}
                      </span>
                    </div>
                    <CustomSlider
                      min={1}
                      max={10}
                      value={shelvingCount}
                      onChange={setShelvingCount}
                    />
                  </div>

                  <button
                    onClick={() =>
                      proceedAction(async () => {
                        try {
                          const res = await fetch(
                            `${shelvingType}_Shelving.txt`,
                          );
                          const text = await res.text();
                          const lines = text.split("\n").filter(Boolean);
                          if (lines.length === 0) {
                            setParseError(
                              `No items in ${shelvingType}_Shelving.txt`,
                            );
                            return;
                          }
                          const seedIndex = Math.floor(
                            Math.random() * lines.length,
                          );
                          const seed = lines[seedIndex];
                          const selected = generateVariations(
                            seed,
                            shelvingCount,
                            shelvingType as "DDC" | "LCC",
                          );

                          setShelvingItems({
                            original: selected,
                            shuffled: shuffleArray(selected),
                          });
                          setView("shelving");
                        } catch (e) {
                          setParseError(
                            `Failed to load ${shelvingType} shelving data.`,
                          );
                        }
                      })
                    }
                    style={{
                      flex: 1,
                      padding: "10px 0",
                      fontSize: "calc(13px * var(--scale, 1))",
                      fontWeight: 500,
                      background: "var(--ink)",
                      color: "var(--cream)",
                      border: "none",
                      borderRadius: "var(--radius-sm)",
                      cursor: "pointer",
                      fontFamily: "var(--font-body)",
                    }}
                  >
                    Start Practice
                  </button>
                </div>
              )}
            </div>
          ) : !showCustom ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {deckInfo.total > 0 && (
                <button
                  onClick={startReview}
                  disabled={deckInfo.due === 0}
                  style={{
                    padding: "16px 20px",
                    background:
                      deckInfo.due > 0 ? "var(--accent-bg)" : "var(--cream)",
                    border: `1px solid ${deckInfo.due > 0 ? "var(--accent)" : "var(--cream-border)"}`,
                    borderRadius: "var(--radius)",
                    cursor: deckInfo.due > 0 ? "pointer" : "default",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontFamily: "var(--font-body)",
                    transition: "background 0.15s, border 0.15s",
                    opacity: deckInfo.due > 0 ? 1 : 0.75,
                  }}
                >
                  <div style={{ textAlign: "left" }}>
                    <div
                      style={{
                        fontSize: "calc(15px * var(--scale, 1))",
                        fontWeight: 500,
                        color: "var(--ink)",
                        marginBottom: 4,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      Review deck
                      {deckInfo.due > 0 && (
                        <span className="dash-badge dash-badge-moderate">
                          {deckInfo.due} due
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: "calc(12px * var(--scale, 1))",
                        color: "var(--ink-muted)",
                      }}
                    >
                      {deckInfo.due > 0
                        ? `Questions you missed or weren't sure about · ${deckInfo.total} in your deck`
                        : `All caught up · next review ${deckInfo.nextDue ? describeDue(deckInfo.nextDue) : "—"} · ${deckInfo.total} in your deck`}
                    </div>
                  </div>
                  {deckInfo.due > 0 && (
                    <span style={{ color: "var(--accent)" }}>→</span>
                  )}
                </button>
              )}
              <button
                onClick={() =>
                  proceedAction(() =>
                    setSubjectSelector({ show: true, count: 15 }),
                  )
                }
                style={{
                  padding: "16px 20px",
                  background: "var(--cream)",
                  border: "1px solid var(--cream-border)",
                  borderRadius: "var(--radius)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-body)",
                  transition: "background 0.15s, border 0.15s",
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div
                    style={{
                      fontSize: "calc(15px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 4,
                    }}
                  >
                    Quiz
                  </div>
                  <div
                    style={{
                      fontSize: "calc(12px * var(--scale, 1))",
                      color: "var(--ink-muted)",
                    }}
                  >
                    15 randomized items from your chosen subject.
                  </div>
                </div>
                <div
                  style={{
                    fontSize: "calc(18px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  →
                </div>
              </button>

              <button
                onClick={() =>
                  proceedAction(() =>
                    setSubjectSelector({ show: true, count: 100 }),
                  )
                }
                style={{
                  padding: "16px 20px",
                  background: "var(--cream)",
                  border: "1px solid var(--cream-border)",
                  borderRadius: "var(--radius)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-body)",
                  transition: "background 0.15s, border 0.15s",
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div
                    style={{
                      fontSize: "calc(15px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 4,
                    }}
                  >
                    Mock Exam
                  </div>
                  <div
                    style={{
                      fontSize: "calc(12px * var(--scale, 1))",
                      color: "var(--ink-muted)",
                    }}
                  >
                    100 randomized items to simulate the real thing.
                  </div>
                </div>
                <div
                  style={{
                    fontSize: "calc(18px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  →
                </div>
              </button>

              <div
                style={{
                  height: 1,
                  background: "var(--cream-border)",
                  margin: "12px 0",
                }}
              />

              <button
                onClick={() =>
                  proceedAction(() => {
                    setShowClassifications(true);
                    setParseError("");
                  })
                }
                style={{
                  padding: "16px 20px",
                  background: "var(--cream)",
                  border: "1px solid var(--cream-border)",
                  borderRadius: "var(--radius)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-body)",
                  transition: "background 0.15s, border 0.15s",
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div
                    style={{
                      fontSize: "calc(15px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 4,
                    }}
                  >
                    Classifications
                  </div>
                  <div
                    style={{
                      fontSize: "calc(12px * var(--scale, 1))",
                      color: "var(--ink-muted)",
                    }}
                  >
                    Practice your knowledge on DDC, LCC.
                  </div>
                </div>
                <div
                  style={{
                    fontSize: "calc(18px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  →
                </div>
              </button>

              <button
                onClick={() =>
                  proceedAction(() => {
                    setShowShelving(true);
                    setShelvingType(null);
                    setParseError("");
                  })
                }
                style={{
                  padding: "16px 20px",
                  background: "var(--cream)",
                  border: "1px solid var(--cream-border)",
                  borderRadius: "var(--radius)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-body)",
                  transition: "background 0.15s, border 0.15s",
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div
                    style={{
                      fontSize: "calc(15px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 4,
                    }}
                  >
                    Shelving Practice
                  </div>
                  <div
                    style={{
                      fontSize: "calc(12px * var(--scale, 1))",
                      color: "var(--ink-muted)",
                    }}
                  >
                    Practice correct call number sequence shelving.
                  </div>
                </div>
                <div
                  style={{
                    fontSize: "calc(18px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  →
                </div>
              </button>

              <button
                onClick={() =>
                  proceedAction(() => {
                    setShowClassifications(true);
                    setClassificationType("MARC");
                    setParseError("");
                  })
                }
                style={{
                  padding: "16px 20px",
                  background: "var(--cream)",
                  border: "1px solid var(--cream-border)",
                  borderRadius: "var(--radius)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-body)",
                  transition: "background 0.15s, border 0.15s",
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div
                    style={{
                      fontSize: "calc(15px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 4,
                    }}
                  >
                    MARC Practice
                  </div>
                  <div
                    style={{
                      fontSize: "calc(12px * var(--scale, 1))",
                      color: "var(--ink-muted)",
                    }}
                  >
                    Practice MARC tags and subfields.
                  </div>
                </div>
                <div
                  style={{
                    fontSize: "calc(18px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  →
                </div>
              </button>

              <div
                style={{
                  height: 1,
                  background: "var(--cream-border)",
                  margin: "12px 0",
                }}
              />

              <button
                onClick={() =>
                  proceedAction(() => {
                    setShowCustom(true);
                    setParseError("");
                  })
                }
                style={{
                  padding: "16px 20px",
                  background: "var(--cream-dark)",
                  border: "1px dashed var(--cream-border)",
                  borderRadius: "var(--radius)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-body)",
                  transition: "background 0.15s, border 0.15s",
                }}
              >
                <div style={{ textAlign: "left" }}>
                  <div
                    style={{
                      fontSize: "calc(14px * var(--scale, 1))",
                      fontWeight: 500,
                      color: "var(--ink)",
                      marginBottom: 4,
                    }}
                  >
                    Custom Upload
                  </div>
                  <div
                    style={{
                      fontSize: "calc(12px * var(--scale, 1))",
                      color: "var(--ink-faint)",
                    }}
                  >
                    Load your own .txt file with custom questions.
                  </div>
                </div>
                <div
                  style={{
                    fontSize: "calc(18px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  +
                </div>
              </button>
            </div>
          ) : (
            <div>
              <button
                onClick={() => {
                  setShowCustom(false);
                  setParseError("");
                }}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--ink-muted)",
                  fontSize: "calc(13px * var(--scale, 1))",
                  cursor: "pointer",
                  marginBottom: 16,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                ← Back to modes
              </button>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: `2px dashed ${dragOver ? "var(--accent)" : "var(--cream-border)"}`,
                  borderRadius: "var(--radius)",
                  padding: "36px 24px",
                  textAlign: "center",
                  cursor: "pointer",
                  background: dragOver
                    ? "var(--accent-bg)"
                    : "var(--cream-dark)",
                  transition: "all 0.15s",
                  marginBottom: 12,
                }}
              >
                <div
                  style={{
                    fontSize: "calc(28px * var(--scale, 1))",
                    marginBottom: 10,
                  }}
                >
                  📄
                </div>
                <div
                  style={{
                    fontSize: "calc(14px * var(--scale, 1))",
                    fontWeight: 500,
                    color: "var(--ink)",
                    marginBottom: 4,
                  }}
                >
                  Drop your .txt file here
                </div>
                <div
                  style={{
                    fontSize: "calc(12px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                  }}
                >
                  or click to browse
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt"
                  onChange={onFileInput}
                  style={{ display: "none" }}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  marginBottom: 12,
                }}
              >
                <button
                  onClick={() => {
                    navigator.clipboard
                      .writeText(`Please create 100 multiple-choice questions for the subject based on the attached files. Use exactly this format:
First line must be the exam code (e.g. LOM_1).
Then for each question:
Q. [The question text]
O. [Incorrect option]
*O. [Correct option with an asterisk at the start]
O. [Incorrect option]
O. [Incorrect option]
Y: [Explanation for the answer]

Do not use numbers for questions or letters for choices. Always use Q., O., *O., and Y:. Provide no other conversation or text outside of this exact format.`);
                    setCopiedPrompt(true);
                    setTimeout(() => setCopiedPrompt(false), 2000);
                  }}
                  style={{
                    padding: "8px 16px",
                    background: "transparent",
                    border: "1px dashed var(--cream-border)",
                    borderRadius: "var(--radius-sm)",
                    color: "var(--ink-muted)",
                    fontSize: "calc(12px * var(--scale, 1))",
                    cursor: "pointer",
                    fontFamily: "var(--font-body)",
                    transition: "all 0.15s",
                  }}
                >
                  {copiedPrompt
                    ? "✓ Prompt Copied!"
                    : "📋 Copy sample AI prompt"}
                </button>
              </div>

              <div
                style={{
                  background: "var(--cream)",
                  border: "1px solid var(--cream-border)",
                  borderRadius: "var(--radius)",
                  padding: "14px 16px",
                  marginTop: 8,
                }}
              >
                <div
                  style={{
                    fontSize: "calc(12px * var(--scale, 1))",
                    fontWeight: 500,
                    color: "var(--ink)",
                    marginBottom: 8,
                  }}
                >
                  Expected file format
                </div>
                <pre
                  style={{
                    fontSize: "calc(11px * var(--scale, 1))",
                    color: "var(--ink-muted)",
                    lineHeight: 1.7,
                    fontFamily: "var(--font-mono, monospace)",
                    margin: 0,
                    whiteSpace: "pre-wrap",
                  }}
                >{`LOM_1

Q. A library administration decides to use "Lean Management" principles. What is the absolute primary objective of a Lean strategy in a library's physical processing department?
*O. The relentless identification and total elimination of all forms of "waste"...
O. Firing 50% of the staff...
O. Forcing the staff to work...
O. Outsourcing all cataloging...
Y: Lean management (derived from the Toyota Production System)...`}</pre>
                <div
                  style={{
                    fontSize: "calc(11px * var(--scale, 1))",
                    color: "var(--ink-faint)",
                    marginTop: 10,
                    borderTop: "1px solid var(--cream-border)",
                    paddingTop: 8,
                  }}
                >
                  First line must be the exam code (e.g.{" "}
                  <code
                    style={{
                      background: "var(--cream-dark)",
                      padding: "1px 5px",
                      borderRadius: 3,
                    }}
                  >
                    LOM_1
                  </code>
                  ). Start questions with Q., prefix the correct option with{" "}
                  <code
                    style={{
                      background: "var(--cream-dark)",
                      padding: "1px 5px",
                      borderRadius: 3,
                    }}
                  >
                    *
                  </code>{" "}
                  before O., and prefix explanations with Y:.
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rest Day Modal */}
        {restModalAction && (
          <>
            <div
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                background: "rgba(0, 0, 0, 0.5)",
                zIndex: 1000,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
              onClick={() => setRestModalAction(null)}
            >
              <div
                style={{
                  background: "var(--cream)",
                  padding: "24px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--cream-border)",
                  maxWidth: "400px",
                  width: "90%",
                  textAlign: "center",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  style={{
                    fontFamily: "var(--font-display)",
                    fontSize: "calc(20px * var(--scale, 1))",
                    color: "var(--ink)",
                    marginBottom: 16,
                  }}
                >
                  You should be resting today
                  <br />
                  Are you sure you want to proceed?
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: "12px",
                    justifyContent: "center",
                  }}
                >
                  <button
                    onClick={() => setRestModalAction(null)}
                    style={{
                      padding: "8px 16px",
                      background: "var(--cream-dark)",
                      border: "1px solid var(--cream-border)",
                      borderRadius: "var(--radius-sm)",
                      color: "var(--ink-muted)",
                      cursor: "pointer",
                      fontFamily: "var(--font-body)",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      if (restModalAction) restModalAction();
                      setRestModalAction(null);
                    }}
                    style={{
                      padding: "8px 16px",
                      background: "var(--ink)",
                      border: "none",
                      borderRadius: "var(--radius-sm)",
                      color: "var(--cream)",
                      cursor: "pointer",
                      fontFamily: "var(--font-body)",
                    }}
                  >
                    Yes, proceed
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </>,
    );

  // ── render: configure
  if (phase === "configure")
    return renderWithTabBar(
      <>
        <div
          style={{
            padding: "24px",
            maxWidth: 480,
            margin: "0 auto",
            width: "100%",
          }}
        >
          <div style={{ marginBottom: 24 }}>
            <div
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "calc(20px * var(--scale, 1))",
                color: "var(--ink)",
                marginBottom: 4,
              }}
            >
              Session setup
            </div>
            <div
              style={{
                fontSize: "calc(13px * var(--scale, 1))",
                color: "var(--ink-muted)",
              }}
            >
              <span style={{ color: "var(--green)", fontWeight: 500 }}>
                {questions.length} questions
              </span>{" "}
              ·{" "}
              <span style={{ color: "var(--accent)", fontWeight: 500 }}>
                {examCode || fileName}
              </span>
            </div>
          </div>

          <div style={{ marginBottom: 20 }}>
            <div
              style={{
                fontSize: "calc(12px * var(--scale, 1))",
                fontWeight: 500,
                color: "var(--ink)",
                marginBottom: 10,
              }}
            >
              Feedback mode
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {(
                [
                  {
                    value: "end",
                    label: "Full exam mode",
                    note: "Answer all questions, see results at the end",
                  },
                  {
                    value: "immediate",
                    label: "Immediate feedback",
                    note: "See correct/wrong right after each answer",
                  },
                ] as const
              ).map((opt) => (
                <div
                  key={opt.value}
                  onClick={() => setMode(opt.value)}
                  style={{
                    padding: "16px",
                    borderRadius: 10,
                    cursor: "pointer",
                    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
                    border: `1px solid ${mode === opt.value ? "var(--accent)" : "var(--cream-border)"}`,
                    background:
                      mode === opt.value
                        ? "var(--accent-bg)"
                        : "var(--cream-dark)",
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      flexShrink: 0,
                      border: `2px solid ${mode === opt.value ? "var(--accent)" : "var(--cream-border)"}`,
                      background:
                        mode === opt.value ? "var(--accent)" : "transparent",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {mode === opt.value && (
                      <div
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: "50%",
                          background: "white",
                        }}
                      />
                    )}
                  </div>
                  <div>
                    <div
                      style={{
                        fontSize: "calc(13px * var(--scale, 1))",
                        fontWeight: 500,
                        color: "var(--ink)",
                      }}
                    >
                      {opt.label}
                    </div>
                    <div
                      style={{
                        fontSize: "calc(11px * var(--scale, 1))",
                        color: "var(--ink-faint)",
                      }}
                    >
                      {opt.note}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {
            <div
              style={{
                padding: "10px 14px",
                background: "var(--cream-dark)",
                border: "1px solid var(--cream-border)",
                borderRadius: "var(--radius-sm)",
                marginBottom: 20,
                fontSize: "calc(12px * var(--scale, 1))",
                color: "var(--ink-muted)",
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span style={{ fontSize: "calc(16px * var(--scale, 1))" }}>
                ⏱
              </span>
              Strict {formatDurationLabel(examDuration)} timer. Exam
              auto-submits when time runs out.
            </div>
          }

          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={startExam}
              style={{
                flex: 1,
                padding: "10px 0",
                fontSize: "calc(13px * var(--scale, 1))",
                fontWeight: 500,
                background: "var(--ink)",
                color: "var(--cream)",
                border: "none",
                borderRadius: "var(--radius-sm)",
                cursor: "pointer",
                fontFamily: "var(--font-body)",
              }}
            >
              Begin exam
            </button>
            <button
              onClick={reset}
              style={{
                padding: "10px 16px",
                fontSize: "calc(13px * var(--scale, 1))",
                background: "var(--cream-dark)",
                color: "var(--ink-muted)",
                border: "1px solid var(--cream-border)",
                borderRadius: "var(--radius-sm)",
                cursor: "pointer",
                fontFamily: "var(--font-body)",
              }}
            >
              Back
            </button>
          </div>
        </div>
      </>,
    );

  // ── render: exam
  if (phase === "exam" && q) {
    const isLast = current === questions.length - 1;
    const remaining = examDuration - Math.min(elapsed, examDuration);
    const isBookmarked = bookmarks.includes(current);
    const isUnsure = unsure.includes(current);
    const toggleUnsure = () =>
      setUnsure((prev) =>
        prev.includes(current)
          ? prev.filter((i) => i !== current)
          : [...prev, current],
      );
    const toggleBookmark = () =>
      setBookmarks((prev) =>
        prev.includes(current)
          ? prev.filter((b) => b !== current)
          : [...prev, current],
      );
    return renderWithTabBar(
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          background: "var(--cream)",
        }}
      >
        {/* Top header */}
        <div style={{ padding: "20px 24px 12px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                minWidth: 0,
              }}
            >
              <button
                onClick={() => setShowExitConfirm(true)}
                style={{
                  ...examNavBtn,
                  padding: "6px 12px",
                  fontSize: fs(12),
                  fontWeight: 600,
                  letterSpacing: "0.02em",
                  flexShrink: 0,
                }}
              >
                ← Back
              </button>
              <div
                style={{
                  fontSize: fs(16),
                  color: "var(--ink-muted)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                <span style={{ color: "var(--ink)", fontWeight: 500 }}>
                  {examCode}
                </span>{" "}
                ·{" "}
                {sessionType === "review"
                  ? "Spaced review"
                  : mode === "immediate"
                    ? "Immediate"
                    : "Full exam"}
              </div>
            </div>
            <div
              style={{
                fontSize: fs(16),
                fontWeight: 500,
                fontVariantNumeric: "tabular-nums",
                color:
                  remaining <= 60
                    ? "var(--red)"
                    : remaining <= 300
                      ? "var(--accent)"
                      : "var(--ink-muted)",
                transition: "color 0.3s ease",
                flexShrink: 0,
              }}
            >
              {formatTime(sessionType === "review" ? elapsed : remaining)}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
              fontSize: fs(14),
              color: "var(--ink-muted)",
            }}
          >
            <div>
              {answeredCount}/{questions.length} answered
            </div>
            <div>
              {current + 1}/{questions.length}
            </div>
          </div>

          {/* Progress bar */}
          <div
            style={{
              height: 6,
              background: "var(--cream-border)",
              borderRadius: 3,
              width: "100%",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                background: "var(--accent)",
                width: `${(answeredCount / questions.length) * 100}%`,
                transition: `width 0.4s ${EASE}`,
              }}
            />
          </div>
        </div>

        {/* Scrollable question content */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            scrollbarGutter: "stable",
            padding: "0 24px",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              maxWidth: 700,
              width: "100%",
              margin: "0 auto auto auto",
              paddingBottom: 24,
            }}
          >
            {/* Bookmarks */}
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                marginTop: 24,
                marginBottom: 16,
              }}
            >
              <button
                onClick={() => setShowBookmarksModal(true)}
                style={{
                  padding: "6px 16px",
                  border: "1px solid var(--cream-border)",
                  borderRadius: 20,
                  background: "var(--cream-dark)",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: fs(14),
                  color: "var(--ink-muted)",
                  fontFamily: "var(--font-body)",
                  cursor: "pointer",
                  transition: "all 0.2s ease",
                }}
              >
                <Bookmark size={16} fill="currentColor" /> Bookmarks (
                {bookmarks.length})
              </button>
            </div>

            <QuestionCard
              label={`Question ${current + 1}`}
              action={
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <button
                    onClick={toggleUnsure}
                    aria-pressed={isUnsure}
                    title="Flag a guess: it comes back in your review deck even if it's correct"
                    style={{
                      padding: "4px 12px",
                      borderRadius: 20,
                      border: `1px solid ${isUnsure ? "var(--accent)" : "var(--cream-border)"}`,
                      background: isUnsure
                        ? "var(--accent-bg)"
                        : "var(--cream)",
                      color: isUnsure ? "var(--accent)" : "var(--ink-muted)",
                      fontSize: fs(11),
                      fontWeight: 600,
                      letterSpacing: "0.06em",
                      textTransform: "uppercase",
                      fontFamily: "var(--font-body)",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  >
                    {isUnsure ? "✓ Not sure" : "Not sure"}
                  </button>
                  <button
                    onClick={toggleBookmark}
                    title="Bookmark question"
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: isBookmarked
                        ? "var(--sienna)"
                        : "var(--ink-faint)",
                      padding: 0,
                      display: "flex",
                      transition: `color 0.2s ease, transform 0.2s ${EASE}`,
                      transform: isBookmarked ? "scale(1.1)" : "scale(1)",
                    }}
                  >
                    <Bookmark
                      size={24}
                      fill={isBookmarked ? "currentColor" : "none"}
                      strokeWidth={isBookmarked ? 0 : 2}
                    />
                  </button>
                </div>
              }
            >
              {q.stem}
            </QuestionCard>

            {/* Options */}
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {q.options.map((opt) => {
                const isChosen = chosenLetter === opt.letter;
                const state: OptionState = isRevealed
                  ? opt.correct
                    ? "correct"
                    : isChosen
                      ? "wrong"
                      : "dim"
                  : isChosen
                    ? "selected"
                    : "idle";
                const disabled = mode === "immediate" && !!revealed[current];
                return (
                  <OptionCard
                    key={opt.letter}
                    letter={opt.letter}
                    text={opt.text}
                    state={state}
                    disabled={disabled}
                    onClick={() => choose(opt.letter)}
                    trailing={
                      isRevealed && opt.correct
                        ? "✓ Correct"
                        : isRevealed && isChosen
                          ? "✗ Wrong"
                          : undefined
                    }
                  />
                );
              })}

              {isRevealed && q.explanation && (
                <Explanation style={{ marginTop: 4 }}>
                  {q.explanation}
                </Explanation>
              )}
            </div>
          </div>
        </div>

        {/* Bottom navigation */}
        <div
          style={{
            padding: "16px 24px",
            background: "var(--cream)",
            borderTop: "1px solid var(--cream-border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            margin: "auto auto 0 auto",
            width: "100%",
            maxWidth: 700,
            paddingBottom: "calc(16px + env(safe-area-inset-bottom))",
          }}
        >
          <button
            className="exam-nav-btn-icon-only"
            disabled={current === 0}
            onClick={() => setCurrent(0)}
            title="First question"
            style={{
              ...examNavBtn,
              opacity: current === 0 ? 0.5 : 1,
              padding: "12px 16px",
            }}
          >
            «
          </button>
          <button
            className="exam-nav-btn-icon-only"
            disabled={current === 0}
            onClick={prev}
            style={{ ...examNavBtn, opacity: current === 0 ? 0.5 : 1 }}
          >
            ←{" "}
            <span className="exam-nav-text" style={{ marginLeft: 4 }}>
              Previous
            </span>
          </button>

          <button
            className="exam-nav-btn-submit"
            onClick={() => setShowFinishConfirm(true)}
            style={{
              ...examNavBtn,
              background: "transparent",
              border: "none",
              color: "var(--ink-muted)",
              textDecoration: "underline",
            }}
          >
            {answeredCount === questions.length ? (
              "Submit"
            ) : (
              <>
                Submit <span className="exam-nav-text">&nbsp;early</span>
              </>
            )}
          </button>

          <button
            className="exam-nav-btn-icon-only"
            onClick={isLast ? () => setShowFinishConfirm(true) : next}
            disabled={mode !== "end" && !answers[current]}
            style={{
              ...examNavBtn,
              background: isLast ? "var(--accent)" : "var(--cream-dark)",
              color: isLast ? "var(--cream)" : "var(--ink)",
              border: isLast
                ? "1px solid var(--accent-light)"
                : "1px solid var(--cream-border)",
              opacity: mode === "end" || answers[current] ? 1 : 0.5,
            }}
          >
            {isLast ? (
              "Finish exam"
            ) : (
              <>
                <span className="exam-nav-text" style={{ marginRight: 4 }}>
                  Next
                </span>{" "}
                →
              </>
            )}
          </button>
          <button
            className="exam-nav-btn-icon-only"
            disabled={isLast}
            onClick={() => setCurrent(questions.length - 1)}
            title="Last question"
            style={{
              ...examNavBtn,
              opacity: isLast ? 0.5 : 1,
              padding: "12px 16px",
            }}
          >
            »
          </button>
        </div>

        {/* Bookmarks modal */}
        {showBookmarksModal && (
          <ModalShell
            title="Bookmarked Questions"
            onClose={() => setShowBookmarksModal(false)}
            scroll
          >
            {bookmarks.length === 0 ? (
              <p style={{ textAlign: "center", margin: "24px 0" }}>
                No bookmarks yet.
              </p>
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  paddingRight: 8,
                }}
              >
                {[...bookmarks]
                  .sort((a, b) => a - b)
                  .map((bIdx) => (
                    <div
                      key={bIdx}
                      onClick={() => {
                        setCurrent(bIdx);
                        setShowBookmarksModal(false);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "12px 16px",
                        background: "var(--cream-dark)",
                        borderRadius: 8,
                        border: "1px solid var(--cream-border)",
                        cursor: "pointer",
                        color: "var(--ink)",
                        fontSize: fs(14),
                        fontWeight: 500,
                        transition: "all 0.2s ease",
                      }}
                    >
                      <span>Question {bIdx + 1}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setBookmarks((prev) =>
                            prev.filter((b) => b !== bIdx),
                          );
                        }}
                        title="Remove bookmark"
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--sienna)",
                          cursor: "pointer",
                          padding: 0,
                          display: "flex",
                        }}
                      >
                        <Bookmark size={16} fill="currentColor" />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </ModalShell>
        )}

        {showExitConfirm && (
          <ModalShell
            title="Exit Exam?"
            maxWidth={340}
            footer={
              <>
                <ModalButton onClick={() => setShowExitConfirm(false)}>
                  Cancel
                </ModalButton>
                <ModalButton
                  kind="danger"
                  onClick={() => {
                    setShowExitConfirm(false);
                    reset();
                  }}
                >
                  Exit
                </ModalButton>
              </>
            }
          >
            Are you sure you want to exit? Your current progress will be lost.
          </ModalShell>
        )}

        {showFinishConfirm && (
          <ModalShell
            title={
              answeredCount === questions.length
                ? "Submit Exam?"
                : "Submit Early?"
            }
            maxWidth={400}
            footer={
              <>
                <ModalButton onClick={() => setShowFinishConfirm(false)}>
                  Cancel
                </ModalButton>
                <ModalButton
                  kind="primary"
                  onClick={() => {
                    setShowFinishConfirm(false);
                    finishExam(secondsRunning());
                  }}
                >
                  Submit
                </ModalButton>
              </>
            }
          >
            Are you sure you want to submit your answers? You have answered{" "}
            {answeredCount} out of {questions.length} questions.
          </ModalShell>
        )}
      </div>,
      false, // hide tabBar
    );
  }

  // ── render: review
  if (phase === "review") {
    const reviewBtn: React.CSSProperties = {
      flex: 1,
      minWidth: 140,
      padding: "12px 20px",
      fontSize: fs(14),
      fontWeight: 500,
      background: "var(--cream-dark)",
      color: "var(--ink)",
      border: "1px solid var(--cream-border)",
      borderRadius: 6,
      cursor: "pointer",
      fontFamily: "var(--font-body)",
      transition: "all 0.2s ease",
    };
    return renderWithTabBar(
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          scrollbarGutter: "stable",
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 700, margin: "0 auto" }}>
          {timedOut && (
            <div
              style={{
                background: "var(--red-bg)",
                color: "var(--red)",
                borderRadius: 6,
                padding: "12px 14px",
                marginBottom: 16,
                fontSize: fs(13),
                lineHeight: 1.5,
              }}
            >
              Time's up — exam submitted automatically.
            </div>
          )}

          {/* results card */}
          <div
            style={{
              maxWidth: 440,
              margin: "8px auto 28px",
              textAlign: "center",
              background: "var(--cream-dark)",
              border: "1px solid var(--cream-border)",
              borderRadius: 14,
              padding: "40px 32px",
            }}
          >
            <div
              style={{
                fontSize: fs(11),
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "var(--ink-faint)",
                fontWeight: 600,
                marginBottom: 8,
              }}
            >
              {isReviewSession ? "Review deck" : `${examCode} · Exam Submitted`}
            </div>
            <h2
              style={{
                fontSize: fs(26),
                fontFamily: "var(--font-display)",
                fontWeight: 400,
                color: "var(--ink)",
                margin: "0 0 28px 0",
              }}
            >
              {isReviewSession ? "Review complete" : "Results are in"}
            </h2>
            <div
              style={{
                fontFamily: "var(--font-display)",
                fontSize: fs(64),
                fontWeight: "bold",
                lineHeight: 1,
                color: scoreColor(scorePercent),
                marginBottom: 10,
              }}
            >
              {scorePercent}%
            </div>
            <div
              style={{
                display: "inline-block",
                padding: "4px 14px",
                borderRadius: 20,
                fontSize: fs(12),
                fontWeight: 600,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
                color: scoreColor(scorePercent),
                background: scoreBg(scorePercent),
                marginBottom: 24,
              }}
            >
              {isReviewSession ? "Recall rate" : scoreLabel(scorePercent)}
            </div>
            <p
              style={{
                fontSize: fs(14),
                color: "var(--ink-muted)",
                lineHeight: 1.6,
                margin: 0,
              }}
            >
              {correctCount} correct · {questions.length - correctCount} wrong ·{" "}
              {questions.length} total
            </p>
            {isReviewSession && reviewSummary && (
              <p
                style={{
                  fontSize: fs(13),
                  color: "var(--ink-muted)",
                  marginTop: 8,
                  lineHeight: 1.6,
                }}
              >
                {reviewSummary.mastered > 0 &&
                  `${reviewSummary.mastered} mastered and retired · `}
                {reviewSummary.advanced > 0 &&
                  `${reviewSummary.advanced} moved up · `}
                {reviewSummary.held > 0 &&
                  `${reviewSummary.held} kept (not sure) · `}
                {reviewSummary.relearn} to relearn
              </p>
            )}
            {!isReviewSession && unsureCount > 0 && (
              <p
                style={{
                  fontSize: fs(13),
                  color: "var(--accent)",
                  fontWeight: 500,
                  marginTop: 8,
                }}
              >
                Confident score {confidentPercent}% · {unsureRight} correct{" "}
                {unsureRight === 1 ? "answer was" : "answers were"} flagged as
                guesses
              </p>
            )}
            {matchedSubject && matchedSubject.weight && (
              <p
                style={{
                  fontSize: fs(13),
                  color: scoreColor(scorePercent),
                  fontWeight: 500,
                  marginTop: 6,
                }}
              >
                {weightedContribution?.toFixed(1)}% / {matchedSubject.weight}%
                LLE Weighted Contribution
              </p>
            )}
            <p
              style={{
                fontSize: fs(12),
                color: "var(--ink-faint)",
                marginTop: 14,
                lineHeight: 1.6,
              }}
            >
              Time taken: {formatTime(elapsed)}
              <br />
              {isReviewSession
                ? "Reviews don't change your scores or daily streak"
                : sessionType === "exam" || sessionType === "custom"
                  ? "Score auto-logged to dashboard"
                  : "Counts as today's study · no score logged"}
              {deckAdded > 0 && (
                <>
                  <br />
                  {deckAdded} question{deckAdded === 1 ? "" : "s"} added to your
                  review deck
                </>
              )}
            </p>
          </div>

          {/* save prompt */}
          {(sessionType === "exam" ||
            sessionType === "custom" ||
            sessionType === "quiz") && (
            <div
              style={{
                background: "var(--cream-dark)",
                border: "1px solid var(--cream-border)",
                borderRadius: 10,
                padding: "16px 20px",
                marginBottom: 28,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: fs(14),
                    fontWeight: 500,
                    color: "var(--ink)",
                    marginBottom: 2,
                  }}
                >
                  Save this {sessionType === "quiz" ? "quiz" : "exam"} result?
                </div>
                <div style={{ fontSize: fs(12), color: "var(--ink-faint)" }}>
                  Stores score, time taken, date, and all wrong answers for
                  review later.
                </div>
                {saveStatus && (
                  <div
                    role="status"
                    style={{
                      fontSize: fs(12),
                      marginTop: 6,
                      color:
                        saveStatus.kind === "error"
                          ? "var(--red)"
                          : "var(--ink-muted)",
                    }}
                  >
                    {saveStatus.text}
                  </div>
                )}
              </div>
              {saved ? (
                <div
                  style={{
                    fontSize: fs(12),
                    color: "var(--green)",
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  ✓ Saved
                </div>
              ) : (
                <ModalButton kind="primary" onClick={saveExam}>
                  Save
                </ModalButton>
              )}
            </div>
          )}

          {/* wrong answers */}
          {wrongItems.length > 0 ? (
            <>
              <div
                style={{
                  fontSize: fs(12),
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  fontWeight: 600,
                  color: "var(--ink-muted)",
                  marginBottom: 16,
                }}
              >
                {isReviewSession ? "Still tricky" : "Review"} —{" "}
                {wrongItems.length} incorrect
              </div>
              <WrongReview wrong={wrongItems} />
            </>
          ) : (
            <div style={{ textAlign: "center", padding: "8px 0 24px" }}>
              <div
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: fs(26),
                  color: "var(--green)",
                  marginBottom: 6,
                }}
              >
                Perfect score.
              </div>
              <div style={{ fontSize: fs(14), color: "var(--ink-muted)" }}>
                Every single answer was correct.
              </div>
            </div>
          )}

          {!isReviewSession && unsureRightItems.length > 0 && (
            <div style={{ marginTop: 28 }}>
              <div
                style={{
                  fontSize: fs(12),
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  fontWeight: 600,
                  color: "var(--ink-muted)",
                  marginBottom: 16,
                }}
              >
                Correct, but you weren't sure — {unsureRightItems.length}
              </div>
              <WrongReview wrong={unsureRightItems} />
            </div>
          )}

          {/* actions */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              marginTop: 28,
              paddingBottom: "calc(16px + env(safe-area-inset-bottom))",
            }}
          >
            {isReviewSession ? (
              <>
                {deckStats().due > 0 && (
                  <button
                    onClick={startReview}
                    style={{
                      ...reviewBtn,
                      background: "var(--accent-light)",
                      color: "var(--cream)",
                      border: "none",
                    }}
                  >
                    Review {Math.min(REVIEW_BATCH, deckStats().due)} more due
                  </button>
                )}
                <button onClick={reset} style={reviewBtn}>
                  Done
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={startExam}
                  style={{
                    ...reviewBtn,
                    background: "var(--accent-light)",
                    color: "var(--cream)",
                    border: "none",
                  }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.background = "var(--accent)")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.background = "var(--accent-light)")
                  }
                >
                  Retake exam
                </button>
                {sessionType !== "classification" && (
                  <button
                    onClick={() => setPhase("configure")}
                    style={reviewBtn}
                  >
                    Change settings
                  </button>
                )}
                <button onClick={reset} style={reviewBtn}>
                  Load new file
                </button>
              </>
            )}
          </div>
        </div>
      </div>,
    );
  }

  return null;
}

const smallBtn: React.CSSProperties = {
  padding: "6px 12px",
  fontSize: "calc(12px * var(--scale, 1))",
  border: "1px solid var(--cream-border)",
  borderRadius: "var(--radius-sm)",
  background: "var(--cream-dark)",
  color: "var(--ink-muted)",
  cursor: "pointer",
  fontFamily: "var(--font-body)",
};
