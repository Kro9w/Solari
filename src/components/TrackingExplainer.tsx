import { fs } from "./QuestionUI";

/**
 * Plain-language explanation of how progress is tracked.
 * Used in onboarding and in Settings so the wording stays in one place.
 *
 * Keep this in sync with the real rules in Dashboard.tsx
 * (isDayCompleted / computeStreak / computeStudyStats) and MockExam.tsx
 * (finishExam).
 */

type DayState = "done" | "missed" | "skipped" | "rest";

const WEEK: { day: string; state: DayState }[] = [
  { day: "M", state: "done" },
  { day: "T", state: "done" },
  { day: "W", state: "missed" },
  { day: "T", state: "skipped" },
  { day: "F", state: "done" },
  { day: "S", state: "done" },
  { day: "S", state: "rest" },
];

const CELL: Record<DayState, { label: string; style: React.CSSProperties }> = {
  done: {
    label: "done",
    style: { background: "var(--green-bg)", color: "var(--green)" },
  },
  missed: {
    label: "missed",
    style: { background: "var(--red-bg)", color: "var(--red)" },
  },
  skipped: {
    label: "skipped",
    style: {
      border: "1px dashed var(--ink-faint)",
      color: "var(--ink-muted)",
    },
  },
  rest: {
    label: "rest",
    style: { color: "var(--ink-faint)", opacity: 0.7 },
  },
};

const ROWS: { term: string; body: React.ReactNode }[] = [
  {
    term: "Days completed",
    body: (
      <>
        Study days done ÷ study days so far. Rest days and skipped days are left
        out, so they never lower it.
      </>
    ),
  },
  {
    term: "Study streak",
    body: (
      <>
        Done days in a row. Rest and skipped days are passed over without
        breaking it. It shows 0 until you finish something today.
      </>
    ),
  },
  {
    term: "Latest score",
    body: (
      <>
        Mock and custom exams put a score on your chart. Two in one day? The
        later one is kept. Quizzes and drills credit the day but add no score.
      </>
    ),
  },
  {
    term: "Subjects",
    body: (
      <>
        Subject performance averages the results you press <strong>Save</strong>{" "}
        on, so save the ones you want counted.
      </>
    ),
  },
];

export function TrackingExplainer() {
  const done = WEEK.filter((d) => d.state === "done").length;
  const counted = WEEK.filter(
    (d) => d.state === "done" || d.state === "missed",
  ).length;

  return (
    <div>
      <p
        style={{
          margin: "0 0 18px",
          fontSize: fs(14),
          lineHeight: 1.6,
          color: "var(--ink)",
        }}
      >
        A study day is <strong>done</strong> when you finish a mock exam, a
        custom exam, a quiz, or a classification drill. That one rule drives
        every number in the app. Your checklist is for planning and doesn’t
        change them, and neither do review-deck or shelving sessions.
      </p>

      {/* example week */}
      <div
        role="img"
        aria-label={`Example week: ${WEEK.map(
          (d, i) =>
            `${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]} ${CELL[d.state].label}`,
        ).join(", ")}.`}
        style={{ marginBottom: 8 }}
      >
        <div
          aria-hidden="true"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
            gap: 6,
          }}
        >
          {WEEK.map((d, i) => (
            <div
              key={i}
              style={{
                borderRadius: 6,
                padding: "8px 2px",
                textAlign: "center",
                background: "var(--cream)",
                border: "1px solid var(--cream-border)",
                ...CELL[d.state].style,
              }}
            >
              <div
                style={{
                  fontSize: fs(11),
                  fontWeight: 600,
                  letterSpacing: "0.08em",
                }}
              >
                {d.day}
              </div>
              <div style={{ fontSize: fs(10), marginTop: 2 }}>
                {CELL[d.state].label}
              </div>
            </div>
          ))}
        </div>
      </div>
      <p
        style={{
          margin: "0 0 20px",
          fontSize: fs(12),
          lineHeight: 1.5,
          color: "var(--ink-muted)",
        }}
      >
        Example: {done} done out of {counted} study days ={" "}
        <strong>{Math.round((done / counted) * 100)}%</strong>. Wednesday was
        missed. Thursday was skipped and Sunday is a rest day, so neither counts
        for or against you.
      </p>

      <div>
        {ROWS.map((r) => (
          <div key={r.term} className="dx-explain-row">
            <div className="dx-explain-term">{r.term}</div>
            <div className="dx-explain-body">{r.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
