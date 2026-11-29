import React from "react";

/**
 * Shared question-answering UI primitives (SINAG exam style).
 * Used by the exam, review, study feed and any other place a question
 * is presented or answered, so they all look and behave the same.
 */

/** Font size that respects the user's S / M / L text-size setting. */
export const fs = (px: number) => `calc(${px}px * var(--scale, 1))`;

export const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

// ── Question card ───────────────────────────────────────────
export function QuestionCard({
  label,
  children,
  action,
  style,
}: {
  label?: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        background: "var(--cream-dark)",
        border: "1px solid var(--cream-border)",
        borderRadius: 10,
        padding: 24,
        marginBottom: 24,
        position: "relative",
        ...style,
      }}
    >
      {label && (
        <div
          style={{
            fontSize: fs(14),
            color: "var(--ink-muted)",
            marginBottom: 16,
            fontWeight: 500,
          }}
        >
          {label}
        </div>
      )}
      {action && (
        <div style={{ position: "absolute", top: 20, right: 20 }}>{action}</div>
      )}
      <div
        style={{
          fontSize: fs(18),
          color: "var(--ink)",
          lineHeight: 1.5,
          whiteSpace: "pre-wrap",
        }}
      >
        {children}
      </div>
    </div>
  );
}

// ── Option card ─────────────────────────────────────────────
export type OptionState = "idle" | "selected" | "correct" | "wrong" | "dim";

const OPTION_COLORS: Record<
  OptionState,
  {
    bg: string;
    border: string;
    text: string;
    circle: string;
    circleText: string;
  }
> = {
  idle: {
    bg: "var(--cream-dark)",
    border: "var(--cream-border)",
    text: "var(--ink)",
    circle: "transparent",
    circleText: "var(--ink-muted)",
  },
  selected: {
    bg: "var(--accent-bg)",
    border: "var(--accent)",
    text: "var(--accent)",
    circle: "var(--accent)",
    circleText: "var(--cream)",
  },
  correct: {
    bg: "var(--green-bg)",
    border: "var(--green)",
    text: "var(--green)",
    circle: "var(--green)",
    circleText: "var(--cream)",
  },
  wrong: {
    bg: "var(--red-bg)",
    border: "var(--red)",
    text: "var(--red)",
    circle: "var(--red)",
    circleText: "var(--cream)",
  },
  dim: {
    bg: "var(--cream-dark)",
    border: "var(--cream-border)",
    text: "var(--ink-faint)",
    circle: "transparent",
    circleText: "var(--ink-faint)",
  },
};

export function OptionCard({
  letter,
  text,
  state = "idle",
  disabled,
  onClick,
  trailing,
  center,
  large,
}: {
  letter?: string;
  text: React.ReactNode;
  state?: OptionState;
  disabled?: boolean;
  onClick?: () => void;
  trailing?: React.ReactNode;
  /** center the text and hide the letter badge (e.g. classification answers) */
  center?: boolean;
  large?: boolean;
}) {
  const c = OPTION_COLORS[state];
  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && onClick?.()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick?.();
        }
      }}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: center ? "center" : "flex-start",
        padding: 16,
        background: c.bg,
        border: `1px solid ${c.border}`,
        borderRadius: 10,
        cursor: disabled ? "default" : "pointer",
        gap: 16,
        transition: `all 0.3s ${EASE}`,
      }}
    >
      {!center && letter && (
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: "50%",
            border: `1px solid ${state === "idle" ? "var(--ink-muted)" : c.border}`,
            background: c.circle,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: fs(14),
            fontWeight: 500,
            color: c.circleText,
            flexShrink: 0,
            transition: `all 0.3s ${EASE}`,
          }}
        >
          {letter}
        </div>
      )}
      <div
        style={{
          fontSize: fs(large ? 18 : 16),
          color: c.text,
          lineHeight: 1.4,
          whiteSpace: "pre-wrap",
          textAlign: center ? "center" : "left",
          flex: center ? undefined : 1,
          transition: `color 0.3s ${EASE}`,
        }}
      >
        {text}
      </div>
      {trailing && (
        <div
          style={{
            marginLeft: "auto",
            fontSize: fs(11),
            fontWeight: 600,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: c.text,
            flexShrink: 0,
          }}
        >
          {trailing}
        </div>
      )}
    </div>
  );
}

// ── Explanation callout ─────────────────────────────────────
export function Explanation({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        borderLeft: "3px solid var(--accent)",
        background: "var(--accent-bg)",
        padding: "12px 16px",
        fontSize: fs(14),
        lineHeight: 1.5,
        color: "var(--ink)",
        ...style,
      }}
    >
      <div
        style={{
          fontSize: fs(11),
          fontWeight: 600,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "var(--accent)",
          marginBottom: 4,
        }}
      >
        Explanation
      </div>
      {children}
    </div>
  );
}

// ── Buttons ─────────────────────────────────────────────────
export const examNavBtn: React.CSSProperties = {
  padding: "12px 24px",
  background: "var(--cream-dark)",
  color: "var(--ink)",
  border: "1px solid var(--cream-border)",
  borderRadius: 6,
  cursor: "pointer",
  fontWeight: 500,
  fontSize: fs(14),
  fontFamily: "var(--font-body)",
  transition: "all 0.15s ease",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

type ModalBtnKind = "ghost" | "primary" | "danger";

export function ModalButton({
  kind = "ghost",
  disabled,
  onClick,
  children,
}: {
  kind?: ModalBtnKind;
  disabled?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const base: React.CSSProperties = {
    padding: "10px 20px",
    borderRadius: 6,
    fontWeight: 500,
    fontSize: fs(14),
    fontFamily: "var(--font-body)",
    cursor: disabled ? "not-allowed" : "pointer",
    transition: "all 0.2s ease",
  };
  const kinds: Record<ModalBtnKind, React.CSSProperties> = {
    ghost: {
      background: "var(--cream-dark)",
      border: "1px solid var(--cream-border)",
      color: "var(--ink)",
    },
    primary: {
      background: "var(--accent)",
      border: "1px solid var(--accent-light)",
      color: "var(--cream)",
    },
    danger: {
      background: "var(--red)",
      border: "1px solid var(--red)",
      color: "var(--cream)",
    },
  };
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      style={{ ...base, ...kinds[kind], opacity: disabled ? 0.6 : 1 }}
    >
      {children}
    </button>
  );
}

// ── Modal shell ─────────────────────────────────────────────
export function ModalShell({
  title,
  titleColor,
  onClose,
  maxWidth = 400,
  children,
  footer,
  scroll,
}: {
  title: React.ReactNode;
  titleColor?: string;
  /** when provided, shows a × and closes on backdrop click */
  onClose?: () => void;
  maxWidth?: number;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  scroll?: boolean;
}) {
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(28, 26, 23, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        padding: 24,
        animation: "fadeIn 0.2s ease-out",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--cream)",
          borderRadius: 12,
          padding: 24,
          width: "100%",
          maxWidth,
          maxHeight: "80vh",
          display: "flex",
          flexDirection: "column",
          border: "1px solid var(--cream-border)",
          boxShadow: "0 10px 30px rgba(0,0,0,0.1)",
          animation: "slideUpCard 0.3s ease-out",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: children ? 12 : 0,
          }}
        >
          <h3
            style={{
              margin: 0,
              fontSize: fs(20),
              fontWeight: 400,
              color: titleColor || "var(--ink)",
              fontFamily: "var(--font-display)",
            }}
          >
            {title}
          </h3>
          {onClose && (
            <button
              onClick={onClose}
              aria-label="Close"
              style={{
                background: "none",
                border: "none",
                fontSize: 24,
                cursor: "pointer",
                color: "var(--ink-muted)",
                padding: 0,
                lineHeight: 1,
              }}
            >
              &times;
            </button>
          )}
        </div>
        {children && (
          <div
            style={{
              color: "var(--ink-muted)",
              fontSize: fs(14),
              lineHeight: 1.5,
              ...(scroll
                ? { overflowY: "auto", scrollbarGutter: "stable", flex: 1 }
                : {}),
            }}
          >
            {children}
          </div>
        )}
        {footer && (
          <div
            style={{
              display: "flex",
              gap: 12,
              justifyContent: "flex-end",
              marginTop: 24,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
