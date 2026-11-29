import React, { useState } from "react";
import packageJson from "../../package.json";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { ModalShell, ModalButton } from "./QuestionUI";
import { TrackingExplainer } from "./TrackingExplainer";
import {
  collectBackup,
  parseBackup,
  applyBackup,
  type BackupSummary,
} from "../utils/backup";
import { storageUsageBytes } from "../utils/storage";

export const SettingsPage: React.FC<{
  updateAvailable: boolean;
  latestRelease: any;
  onOpenUpdateModal: () => void;
  darkMode: boolean;
  setDarkMode: (val: boolean) => void;
  simpleFont: boolean;
  setSimpleFont: (val: boolean) => void;
  fontSize: "S" | "M" | "L";
  setFontSize: (val: "S" | "M" | "L") => void;
  enableStreak: boolean;
  setEnableStreak: (val: boolean) => void;
  enablePomodoro: boolean;
  setEnablePomodoro: (val: boolean) => void;
}> = ({
  updateAvailable,
  latestRelease,
  onOpenUpdateModal,
  darkMode,
  setDarkMode,
  simpleFont,
  setSimpleFont,
  fontSize,
  setFontSize,
  enableStreak,
  setEnableStreak,
  enablePomodoro,
  setEnablePomodoro,
}) => {
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  // ── backup / restore
  const [dataMessage, setDataMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    data: Record<string, string>;
    summary: BackupSummary;
  } | null>(null);
  const [usageBytes, setUsageBytes] = useState(() => storageUsageBytes());
  const [showTracking, setShowTracking] = useState(false);

  async function exportData(): Promise<boolean> {
    const jsonString = JSON.stringify(
      collectBackup(packageJson.version),
      null,
      2,
    );
    const defaultFilename = `solari-data-${new Date().toISOString().split("T")[0]}.json`;
    try {
      // @ts-ignore
      if (window.__TAURI_INTERNALS__) {
        const filePath = await save({
          defaultPath: defaultFilename,
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (!filePath) return false; // cancelled
        await writeTextFile(filePath, jsonString);
      } else {
        const blob = new Blob([jsonString], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = defaultFilename;
        a.click();
        URL.revokeObjectURL(url);
      }
      setDataMessage({ kind: "success", text: "Backup exported." });
      return true;
    } catch (e) {
      console.error("Failed to export data:", e);
      setDataMessage({
        kind: "error",
        text: "Couldn't export your data. Please try again.",
      });
      return false;
    }
  }

  function chooseImportFile() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (re) => {
        // Nothing is touched yet: validate first, then ask for confirmation.
        const parsed = parseBackup(String(re.target?.result ?? ""));
        if (!parsed.ok) {
          setDataMessage({ kind: "error", text: parsed.error });
          return;
        }
        setDataMessage(null);
        setPendingImport({ data: parsed.data, summary: parsed.summary });
      };
      reader.onerror = () =>
        setDataMessage({ kind: "error", text: "Couldn't read that file." });
      reader.readAsText(file);
    };
    input.click();
  }

  function confirmImport() {
    if (!pendingImport) return;
    const result = applyBackup(pendingImport.data);
    setPendingImport(null);
    if (result.ok) {
      window.location.reload();
    } else {
      setDataMessage({
        kind: "error",
        text: result.error ?? "Import failed.",
      });
      setUsageBytes(storageUsageBytes());
    }
  }

  const usageMB = usageBytes / (1024 * 1024);
  // most webviews cap local storage at about 5 MB
  const usageHigh = usageMB >= 4;

  const handleManualCheck = async () => {
    if (updateAvailable) {
      onOpenUpdateModal();
      return;
    }

    setIsCheckingUpdate(true);
    setUpdateMessage(null);
    try {
      const response = await fetch(
        "https://api.github.com/repos/Kro9w/Solari/releases/latest",
      );
      if (!response.ok) throw new Error("Failed to fetch latest release");
      const data = await response.json();

      const current = packageJson.version;
      const remote = data.tag_name.replace(/^v/, "");

      const currentParts = current.split(".").map(Number);
      const remoteParts = remote.split(".").map(Number);

      let isNewer = false;
      for (
        let i = 0;
        i < Math.max(currentParts.length, remoteParts.length);
        i++
      ) {
        const c = currentParts[i] || 0;
        const r = remoteParts[i] || 0;
        if (r > c) {
          isNewer = true;
          break;
        }
        if (r < c) break;
      }

      if (isNewer) {
        setUpdateMessage(`Update available: ${data.tag_name}`);
        setTimeout(() => {
          window.location.reload();
        }, 1500);
      } else {
        setUpdateMessage("You are on the latest version.");
      }
    } catch (e) {
      setUpdateMessage("Failed to check for updates.");
    } finally {
      setIsCheckingUpdate(false);
      setTimeout(() => setUpdateMessage(null), 4000);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <h2
        style={{
          fontFamily: "var(--font-display)",
          fontSize: "calc(34px * var(--scale, 1))",
          lineHeight: 1.1,
          color: "var(--ink)",
        }}
      >
        Settings
      </h2>

      {/* Theme Toggle */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
        }}
      >
        <span
          style={{
            fontSize: "calc(16px * var(--scale, 1))",
            fontWeight: 500,
            color: "var(--ink)",
          }}
        >
          Dark Mode
        </span>
        <button
          onClick={() => setDarkMode(!darkMode)}
          style={{
            width: 50,
            height: 28,
            borderRadius: 14,
            background: darkMode ? "var(--accent)" : "var(--cream-border)",
            border: "none",
            position: "relative",
            cursor: "pointer",
            transition: "background 0.2s",
          }}
        >
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: "50%",
              background: "var(--cream)",
              position: "absolute",
              top: 4,
              left: darkMode ? 26 : 4,
              transition: "left 0.2s",
            }}
          />
        </button>
      </div>

      {/* Font Style */}
      <div
        style={{
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
        }}
      >
        <div
          style={{
            fontSize: "calc(14px * var(--scale, 1))",
            fontWeight: 500,
            color: "var(--ink)",
            marginBottom: 12,
          }}
        >
          Font Style
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <button
            onClick={() => setSimpleFont(false)}
            style={{
              flex: 1,
              padding: "12px",
              fontSize: "calc(16px * var(--scale, 1))",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--cream-border)",
              background: !simpleFont ? "var(--accent-bg)" : "var(--cream)",
              color: !simpleFont ? "var(--accent)" : "var(--ink-muted)",
              fontFamily: "'Instrument Serif', Georgia, serif",
              cursor: "pointer",
            }}
          >
            Serif
          </button>
          <button
            onClick={() => setSimpleFont(true)}
            style={{
              flex: 1,
              padding: "12px",
              fontSize: "calc(16px * var(--scale, 1))",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--cream-border)",
              background: simpleFont ? "var(--accent-bg)" : "var(--cream)",
              color: simpleFont ? "var(--accent)" : "var(--ink-muted)",
              fontFamily: "'Fraunces', Georgia, serif",
              cursor: "pointer",
            }}
          >
            Fraunces
          </button>
        </div>
      </div>

      {/* Gamification & Timer Settings */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span
            style={{
              fontSize: "calc(16px * var(--scale, 1))",
              fontWeight: 500,
              color: "var(--ink)",
            }}
          >
            Study Cards Streak
          </span>
          <button
            onClick={() => setEnableStreak(!enableStreak)}
            style={{
              width: 50,
              height: 28,
              borderRadius: 14,
              background: enableStreak
                ? "var(--accent)"
                : "var(--cream-border)",
              border: "none",
              position: "relative",
              cursor: "pointer",
              transition: "background 0.2s",
            }}
          >
            <div
              style={{
                width: 20,
                height: 20,
                borderRadius: "50%",
                background: "var(--cream)",
                position: "absolute",
                top: 4,
                left: enableStreak ? 26 : 4,
                transition: "left 0.2s",
              }}
            />
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span
            style={{
              fontSize: "calc(16px * var(--scale, 1))",
              fontWeight: 500,
              color: "var(--ink)",
            }}
          >
            Pomodoro Timer
          </span>
          <button
            onClick={() => setEnablePomodoro(!enablePomodoro)}
            style={{
              width: 50,
              height: 28,
              borderRadius: 14,
              background: enablePomodoro
                ? "var(--accent)"
                : "var(--cream-border)",
              border: "none",
              position: "relative",
              cursor: "pointer",
              transition: "background 0.2s",
            }}
          >
            <div
              style={{
                width: 20,
                height: 20,
                borderRadius: "50%",
                background: "var(--cream)",
                position: "absolute",
                top: 4,
                left: enablePomodoro ? 26 : 4,
                transition: "left 0.2s",
              }}
            />
          </button>
        </div>
      </div>

      {/* How tracking works */}
      <div
        style={{
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
        }}
      >
        <div
          style={{
            fontSize: "calc(14px * var(--scale, 1))",
            fontWeight: 500,
            color: "var(--ink)",
            marginBottom: 4,
          }}
        >
          How progress is tracked
        </div>
        <div
          style={{
            fontSize: "calc(12px * var(--scale, 1))",
            color: "var(--ink-muted)",
            marginBottom: 12,
          }}
        >
          What counts as a done day, and how completion, streak, scores and
          subjects are worked out.
        </div>
        <button
          onClick={() => setShowTracking(true)}
          style={{
            width: "100%",
            padding: "10px",
            fontSize: "calc(14px * var(--scale, 1))",
            borderRadius: "var(--radius-sm)",
            border: "1px solid var(--cream-border)",
            background: "var(--cream)",
            color: "var(--ink)",
            cursor: "pointer",
            fontFamily: "var(--font-body)",
          }}
        >
          Show me
        </button>
      </div>

      {/* App Data Transfer */}
      <div
        style={{
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
        }}
      >
        <div
          style={{
            fontSize: "calc(14px * var(--scale, 1))",
            fontWeight: 500,
            color: "var(--ink)",
            marginBottom: 4,
          }}
        >
          App Data
        </div>
        <div
          style={{
            fontSize: "calc(12px * var(--scale, 1))",
            color: "var(--ink-muted)",
            marginBottom: 16,
          }}
        >
          Export or import your saved exams, progress, and settings to transfer
          devices.
        </div>
        {dataMessage && (
          <div
            className={`dash-banner ${dataMessage.kind === "error" ? "dash-banner-error" : "dash-banner-success"}`}
            role="status"
            style={{ marginBottom: 12 }}
          >
            {dataMessage.text}
          </div>
        )}
        <div style={{ display: "flex", gap: 12 }}>
          <button
            onClick={exportData}
            style={{
              flex: 1,
              padding: "10px",
              fontSize: "calc(14px * var(--scale, 1))",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--cream-border)",
              background: "var(--cream)",
              color: "var(--ink)",
              cursor: "pointer",
              fontFamily: "var(--font-body)",
            }}
          >
            Export Data
          </button>
          <button
            onClick={chooseImportFile}
            style={{
              flex: 1,
              padding: "10px",
              fontSize: "calc(14px * var(--scale, 1))",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--cream-border)",
              background: "var(--cream)",
              color: "var(--ink)",
              cursor: "pointer",
              fontFamily: "var(--font-body)",
            }}
          >
            Import Data
          </button>
        </div>
        <div
          style={{
            marginTop: 12,
            fontSize: "calc(12px * var(--scale, 1))",
            color: usageHigh ? "var(--red)" : "var(--ink-faint)",
          }}
        >
          Stored on this device:{" "}
          {usageMB < 0.1 ? "under 0.1" : usageMB.toFixed(1)} MB
          {usageHigh &&
            " — getting full. Export a backup, then delete old exams you no longer need."}
        </div>
      </div>

      {showTracking && (
        <ModalShell
          title="How progress is tracked"
          maxWidth={460}
          scroll
          onClose={() => setShowTracking(false)}
        >
          <TrackingExplainer />
        </ModalShell>
      )}

      {pendingImport && (
        <ModalShell
          title="Replace your data?"
          maxWidth={420}
          onClose={() => setPendingImport(null)}
          footer={
            <>
              <ModalButton onClick={() => setPendingImport(null)}>
                Cancel
              </ModalButton>
              <ModalButton onClick={exportData}>
                Back up current first
              </ModalButton>
              <ModalButton kind="danger" onClick={confirmImport}>
                Replace data
              </ModalButton>
            </>
          }
        >
          <p style={{ margin: "0 0 12px" }}>
            Backup of{" "}
            <strong>{pendingImport.summary.name ?? "unknown user"}</strong>
            {" · "}
            {pendingImport.summary.examCount} saved exam
            {pendingImport.summary.examCount === 1 ? "" : "s"}
            {pendingImport.summary.exportedAt &&
              ` · exported ${new Date(pendingImport.summary.exportedAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}`}
            .
          </p>
          <p style={{ margin: 0 }}>
            Importing <strong>replaces everything</strong> currently in Solari
            on this device: progress, saved exams, and settings. This can’t be
            undone, so back up your current data first if you might need it.
          </p>
        </ModalShell>
      )}

      {/* App Info & Updates */}
      <div
        style={{
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div
              style={{
                fontSize: "calc(16px * var(--scale, 1))",
                fontWeight: 500,
                color: "var(--ink)",
              }}
            >
              App Version
            </div>
            <div
              style={{
                fontSize: "calc(13px * var(--scale, 1))",
                color: "var(--ink-muted)",
                marginTop: 2,
              }}
            >
              v{packageJson.version}
            </div>
          </div>
          <button
            onClick={handleManualCheck}
            disabled={isCheckingUpdate}
            style={{
              padding: "8px 12px",
              fontSize: "calc(13px * var(--scale, 1))",
              borderRadius: "var(--radius-sm)",
              border: updateAvailable
                ? "none"
                : "1px solid var(--cream-border)",
              background: updateAvailable ? "var(--accent)" : "var(--cream)",
              color: updateAvailable ? "white" : "var(--ink)",
              cursor: isCheckingUpdate ? "not-allowed" : "pointer",
              fontFamily: "var(--font-body)",
              opacity: isCheckingUpdate ? 0.7 : 1,
            }}
          >
            {isCheckingUpdate
              ? "Checking..."
              : updateAvailable
                ? "Update Available"
                : "Check for Updates"}
          </button>
        </div>
        {updateMessage && !updateAvailable && (
          <div
            style={{
              fontSize: "calc(13px * var(--scale, 1))",
              color: updateMessage.includes("Update available")
                ? "var(--accent)"
                : "var(--ink-muted)",
              marginTop: 4,
            }}
          >
            {updateMessage}
          </div>
        )}
      </div>

      {/* Font Size */}
      <div
        style={{
          padding: "16px",
          background: "var(--cream-dark)",
          borderRadius: "var(--radius)",
        }}
      >
        <div
          style={{
            fontSize: "calc(14px * var(--scale, 1))",
            fontWeight: 500,
            color: "var(--ink)",
            marginBottom: 12,
          }}
        >
          Text Size
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          {(["S", "M", "L"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFontSize(s)}
              style={{
                flex: 1,
                padding: "12px",
                fontSize: `calc(${s === "S" ? 14 : s === "M" ? 16 : 18}px * var(--scale, 1))`,
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--cream-border)",
                background:
                  fontSize === s ? "var(--accent-bg)" : "var(--cream)",
                color: fontSize === s ? "var(--accent)" : "var(--ink-muted)",
                cursor: "pointer",
                fontFamily: "var(--font-body)",
              }}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
