import { useEffect, useState } from "react";
import { fs } from "./QuestionUI";

/**
 * Year stepper: one number of state, no option list.
 * − / + buttons, ↑ ↓ keys, or just type the year. Anything outside
 * [min, max] is clamped, so any valid year (2031, 2035...) is reachable
 * without predefining choices.
 */
export function YearPicker({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (year: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [note, setNote] = useState("");

  useEffect(() => setDraft(String(value)), [value]);

  function commit(raw: string) {
    const n = parseInt(raw, 10);
    // incomplete entry (e.g. "203"): keep the current year rather than guess
    if (isNaN(n) || raw.length < 4) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, n));
    setNote(
      n < min
        ? `Earliest available year is ${min}.`
        : n > max
          ? `Latest available year is ${max}.`
          : "",
    );
    setDraft(String(clamped));
    if (clamped !== value) onChange(clamped);
  }

  function step(delta: number) {
    setNote("");
    onChange(Math.min(max, Math.max(min, value + delta)));
  }

  const stepBtn = (disabled: boolean): React.CSSProperties => ({
    width: 44,
    height: 44,
    borderRadius: 6,
    border: "1px solid var(--cream-border)",
    background: "var(--cream)",
    color: disabled ? "var(--ink-faint)" : "var(--ink)",
    fontSize: 22,
    lineHeight: 1,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
    fontFamily: "var(--font-body)",
    transition: "all 0.2s ease",
    flexShrink: 0,
  });

  return (
    <div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
        }}
      >
        <button
          type="button"
          aria-label="Previous year"
          disabled={value <= min}
          onClick={() => step(-1)}
          style={stepBtn(value <= min)}
        >
          −
        </button>
        <input
          className="sinag-input"
          inputMode="numeric"
          aria-label="Exam year"
          value={draft}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
            setDraft(digits);
            if (digits.length === 4) commit(digits);
          }}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              step(1);
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              step(-1);
            } else if (e.key === "Enter") {
              commit(draft);
            }
          }}
          style={{
            width: "4.2ch",
            textAlign: "center",
            fontFamily: "var(--font-display)",
            fontSize: fs(48),
            lineHeight: 1.1,
            color: "var(--ink)",
            border: "none",
            borderBottom: "1px solid var(--cream-border)",
            borderRadius: 0,
            background: "transparent",
            outline: "none",
            padding: "0 0 2px",
            fontVariantNumeric: "tabular-nums",
          }}
        />
        <button
          type="button"
          aria-label="Next year"
          disabled={value >= max}
          onClick={() => step(1)}
          style={stepBtn(value >= max)}
        >
          +
        </button>
      </div>
      {note && (
        <div
          role="status"
          style={{
            textAlign: "center",
            fontSize: fs(12),
            color: "var(--red)",
            marginTop: 8,
          }}
        >
          {note}
        </div>
      )}
    </div>
  );
}
