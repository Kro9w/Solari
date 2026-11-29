import { useState } from "react";
import { ModalShell, ModalButton, fs } from "./QuestionUI";
import { YearPicker } from "./YearPicker";
import {
  type MilestoneData,
  defaultExamDates,
  examYearBounds,
  currentYear,
  parseDateStr,
  formatMilestoneDate,
} from "../utils/milestones";

const labelStyle: React.CSSProperties = {
  fontSize: fs(11),
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  fontWeight: 600,
  color: "var(--ink-faint)",
  display: "block",
  marginBottom: 2,
};

const dateInput: React.CSSProperties = {
  width: "100%",
  padding: "10px 2px",
  fontSize: fs(15),
  border: "none",
  borderBottom: "1px solid var(--cream-border)",
  borderRadius: 0,
  background: "transparent",
  color: "var(--ink)",
  fontFamily: "var(--font-body)",
  outline: "none",
};

export function MilestoneModal({
  milestone,
  onSave,
  onClose,
}: {
  milestone: MilestoneData;
  onSave: (dateStr: string, endDateStr?: string) => void;
  onClose: () => void;
}) {
  const isExam = milestone.id === "exam";
  const { min, max } = examYearBounds();
  const thisYear = currentYear();
  const legacyText = !!milestone.dateStr && !parseDateStr(milestone.dateStr);

  const [start, setStart] = useState(legacyText ? "" : milestone.dateStr);
  const [end, setEnd] = useState(
    legacyText ? "" : (milestone.endDateStr ?? ""),
  );

  const startDate = parseDateStr(start);
  const endDate = parseDateStr(end);
  const selectedYear = startDate ? startDate.getFullYear() : null;

  function pickYear(y: number) {
    const d = defaultExamDates(y);
    setStart(d.start);
    setEnd(d.end);
  }

  let error = "";
  if (!startDate) error = "Pick a start date.";
  else if (endDate && endDate < startDate)
    error = "The end date can't be before the start date.";
  else if (isExam && startDate.getFullYear() < thisYear)
    error = `The exam date can't be earlier than ${thisYear}.`;

  const defaults = selectedYear ? defaultExamDates(selectedYear) : null;

  return (
    <ModalShell
      title={isExam ? "Set your exam date" : `Set ${milestone.label} dates`}
      onClose={onClose}
      maxWidth={420}
      scroll
      footer={
        <>
          <ModalButton onClick={onClose}>Cancel</ModalButton>
          <ModalButton
            kind="primary"
            disabled={!!error}
            onClick={() => onSave(start, end || undefined)}
          >
            Save
          </ModalButton>
        </>
      }
    >
      {isExam && (
        <div style={{ marginBottom: 20 }}>
          <span style={labelStyle}>Exam year</span>
          <div style={{ marginTop: 10 }}>
            <YearPicker
              value={selectedYear ?? min}
              min={min}
              max={max}
              onChange={pickYear}
            />
          </div>
          {defaults && (
            <div
              style={{
                fontSize: fs(12),
                color: "var(--ink-faint)",
                marginTop: 10,
                textAlign: "center",
              }}
            >
              Changing the year resets to the first Monday &amp; Tuesday of
              September (
              {formatMilestoneDate({
                dateStr: defaults.start,
                endDateStr: defaults.end,
              })}
              ).
            </div>
          )}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 20,
          marginBottom: 20,
        }}
      >
        <label>
          <span style={labelStyle}>{isExam ? "Day 1" : "Starts"}</span>
          <input
            className="sinag-input"
            type="date"
            value={start}
            min={isExam ? `${thisYear}-01-01` : undefined}
            onChange={(e) => setStart(e.target.value)}
            style={dateInput}
          />
        </label>
        <label>
          <span style={labelStyle}>{isExam ? "Day 2" : "Ends (optional)"}</span>
          <input
            className="sinag-input"
            type="date"
            value={end}
            min={start || undefined}
            onChange={(e) => setEnd(e.target.value)}
            style={dateInput}
          />
        </label>
      </div>

      {legacyText && (
        <div
          style={{
            fontSize: fs(12),
            color: "var(--ink-faint)",
            marginBottom: 16,
          }}
        >
          Previously saved as “{milestone.dateStr}”. Pick exact dates to replace
          it.
        </div>
      )}

      {error && start !== "" && (
        <div
          style={{
            background: "var(--red-bg)",
            color: "var(--red)",
            borderRadius: 6,
            padding: "10px 14px",
            fontSize: fs(13),
            marginBottom: 16,
          }}
        >
          {error}
        </div>
      )}

      <div
        style={{
          borderLeft: "3px solid var(--accent)",
          background: "var(--accent-bg)",
          padding: "12px 16px",
          fontSize: fs(13),
          lineHeight: 1.5,
          color: "var(--ink)",
        }}
      >
        <strong>Keep this up to date.</strong> The app can’t predict the exact
        date of the board exam
        {isExam
          ? ", so it starts from the first Monday and Tuesday of September."
          : "."}{" "}
        Check the official schedule and edit these dates whenever it changes.
      </div>
    </ModalShell>
  );
}
