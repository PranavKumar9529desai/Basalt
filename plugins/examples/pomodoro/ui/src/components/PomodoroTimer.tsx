import { useEffect, useRef } from "react";
import { Play, Pause, RotateCcw, SkipForward } from "lucide-react";
import { emitAction, type PomodoroSnapshot } from "../bridge";
import { playChime } from "../audio/synth";

interface PomodoroTimerProps {
  snapshot: PomodoroSnapshot | null;
}

export function PomodoroTimer({ snapshot }: PomodoroTimerProps) {
  const prevRemainingRef = useRef<number | null>(null);

  const phase = snapshot?.phase || "focus";
  const remaining = snapshot?.remaining ?? 25 * 60;
  const running = snapshot?.running ?? false;
  const completed = snapshot?.completedPomodoros ?? 0;

  const totalDuration =
    phase === "focus"
      ? (snapshot?.focusDuration ?? 25 * 60)
      : phase === "shortBreak"
        ? (snapshot?.shortBreakDuration ?? 5 * 60)
        : (snapshot?.longBreakDuration ?? 15 * 60);

  // Trigger completion chime
  useEffect(() => {
    if (
      prevRemainingRef.current === 1 &&
      remaining === totalDuration &&
      !running
    ) {
      if (snapshot?.soundEnabled ?? true) {
        playChime();
      }
    }
    prevRemainingRef.current = remaining;
  }, [remaining, totalDuration, running, snapshot?.soundEnabled]);

  const progress = Math.max(0, Math.min(1, 1 - remaining / totalDuration));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const formattedTime = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  const radius = 135;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  const handleToggle = () => {
    emitAction({ action: "toggle" });
  };

  const handleReset = () => {
    emitAction({ action: "reset" });
  };

  const handleSkip = () => {
    emitAction({ action: "skip" });
  };

  const handleSetPhase = (newPhase: "focus" | "shortBreak" | "longBreak") => {
    emitAction({ action: "set-phase", phase: newPhase });
  };

  // Keyboard shortcut listener: Space (Start/Pause), R (Reset), Enter (Skip)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        handleToggle();
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        handleReset();
      } else if (e.key === "Enter") {
        e.preventDefault();
        handleSkip();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div className="flex flex-col items-center justify-center h-full w-full p-4 relative z-10">
      {/* Mode / Phase Pill Tabs (Using Basalt theme tokens) */}
      <div className="flex items-center gap-1.5 p-1.5 rounded-full bg-[var(--sat-surface-2,rgba(30,30,36,0.6))] border border-[var(--sat-layout-border,rgba(255,255,255,0.1))] mb-6 backdrop-blur-md">
        <button
          onClick={() => handleSetPhase("focus")}
          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
            phase === "focus"
              ? "bg-[var(--sat-accent-primary,#e2b714)] text-[var(--sat-surface-base,#121214)] font-semibold shadow-md"
              : "text-[var(--sat-text-secondary,#a0a0a8)] hover:text-[var(--sat-text-primary,#ededed)] hover:bg-[var(--sat-surface-3,rgba(255,255,255,0.06))]"
          }`}
        >
          🍅 Focus
        </button>
        <button
          onClick={() => handleSetPhase("shortBreak")}
          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
            phase === "shortBreak"
              ? "bg-emerald-500/90 text-white font-semibold shadow-md shadow-emerald-500/20"
              : "text-[var(--sat-text-secondary,#a0a0a8)] hover:text-[var(--sat-text-primary,#ededed)] hover:bg-[var(--sat-surface-3,rgba(255,255,255,0.06))]"
          }`}
        >
          ☕ Short Break
        </button>
        <button
          onClick={() => handleSetPhase("longBreak")}
          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
            phase === "longBreak"
              ? "bg-sky-500/90 text-white font-semibold shadow-md shadow-sky-500/20"
              : "text-[var(--sat-text-secondary,#a0a0a8)] hover:text-[var(--sat-text-primary,#ededed)] hover:bg-[var(--sat-surface-3,rgba(255,255,255,0.06))]"
          }`}
        >
          🌴 Long Break
        </button>
      </div>

      {/* Circular Progress Display */}
      <div className="relative w-[310px] h-[310px] sm:w-[350px] sm:h-[350px] flex items-center justify-center">
        <svg
          className="w-full h-full -rotate-90 transform"
          viewBox="0 0 320 320"
        >
          <circle
            cx="160"
            cy="160"
            r={radius}
            stroke="var(--sat-layout-border, rgba(255,255,255,0.1))"
            strokeWidth="10"
            fill="transparent"
          />
          <circle
            cx="160"
            cy="160"
            r={radius}
            stroke={
              phase === "focus"
                ? "var(--sat-accent-primary, #e2b714)"
                : phase === "shortBreak"
                  ? "#10b981"
                  : "#0ea5e9"
            }
            strokeWidth="12"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="transparent"
            className="transition-all duration-1000 ease-linear drop-shadow-[0_0_12px_rgba(226,183,20,0.3)]"
          />
        </svg>

        {/* Center Timer Text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
          <span className="text-6xl sm:text-7xl font-sans font-light tracking-tight text-[var(--sat-text-primary,#fafafa)] tabular-nums drop-shadow-sm">
            {formattedTime}
          </span>
          <span className="text-xs uppercase tracking-widest text-[var(--sat-text-muted,#71717a)] font-medium mt-2">
            {phase === "focus" ? "Stay Focused" : "Rest & Recharge"}
          </span>

          {/* Session streak indicator */}
          <div className="flex items-center gap-1.5 mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <span
                key={i}
                className={`w-2.5 h-2.5 rounded-full transition-all ${
                  i <
                  (completed % 4 ||
                    (completed > 0 && completed % 4 === 0 ? 4 : 0))
                    ? "bg-[var(--sat-accent-primary,#e2b714)] shadow-[0_0_8px_var(--sat-accent-primary,#e2b714)]"
                    : "bg-[var(--sat-layout-border,rgba(255,255,255,0.15))]"
                }`}
              />
            ))}
            <span className="text-xs text-[var(--sat-text-muted,#71717a)] ml-1.5">
              {completed} finished
            </span>
          </div>
        </div>
      </div>

      {/* Control Buttons (Themed via Basalt Tokens) */}
      <div className="flex items-center gap-4 mt-8">
        <button
          onClick={handleReset}
          title="Reset (R)"
          className="p-3.5 rounded-full bg-[var(--sat-surface-2,rgba(255,255,255,0.08))] hover:bg-[var(--sat-surface-3,rgba(255,255,255,0.14))] text-[var(--sat-text-primary,#fafafa)] border border-[var(--sat-layout-border,rgba(255,255,255,0.12))] transition-all duration-150 hover:scale-105 active:scale-95"
        >
          <RotateCcw className="w-5 h-5" />
        </button>

        <button
          onClick={handleToggle}
          title="Start / Pause (Space)"
          className={`px-8 py-3.5 rounded-full font-semibold flex items-center gap-2.5 text-base transition-all duration-200 shadow-xl hover:scale-105 active:scale-95 ${
            running
              ? "bg-[var(--sat-accent-primary,#e2b714)] hover:bg-[var(--sat-accent-hover,#f3ca28)] text-[var(--sat-surface-base,#121214)] shadow-[var(--sat-accent-primary,#e2b714)]/25"
              : "bg-[var(--sat-surface-2,rgba(255,255,255,0.1))] hover:bg-[var(--sat-surface-3,rgba(255,255,255,0.16))] text-[var(--sat-text-primary,#fafafa)] border border-[var(--sat-layout-border,rgba(255,255,255,0.15))]"
          }`}
        >
          {running ? (
            <>
              <Pause className="w-5 h-5 fill-current" /> Pause
            </>
          ) : (
            <>
              <Play className="w-5 h-5 fill-current ml-0.5" /> Start
            </>
          )}
        </button>

        <button
          onClick={handleSkip}
          title="Skip to next (Enter)"
          className="p-3.5 rounded-full bg-[var(--sat-surface-2,rgba(255,255,255,0.08))] hover:bg-[var(--sat-surface-3,rgba(255,255,255,0.14))] text-[var(--sat-text-primary,#fafafa)] border border-[var(--sat-layout-border,rgba(255,255,255,0.12))] transition-all duration-150 hover:scale-105 active:scale-95"
        >
          <SkipForward className="w-5 h-5" />
        </button>
      </div>

      {/* Keyboard Shortcut Hint Pill */}
      <div className="mt-8 flex items-center gap-3 text-xs text-[var(--sat-text-muted,#71717a)] select-none">
        <span>
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-2,rgba(255,255,255,0.08))] text-[var(--sat-text-secondary,#a0a0a8)] border border-[var(--sat-layout-border,rgba(255,255,255,0.1))]">
            Space
          </kbd>{" "}
          Start/Pause
        </span>
        <span>
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-2,rgba(255,255,255,0.08))] text-[var(--sat-text-secondary,#a0a0a8)] border border-[var(--sat-layout-border,rgba(255,255,255,0.1))]">
            R
          </kbd>{" "}
          Reset
        </span>
        <span>
          <kbd className="px-1.5 py-0.5 rounded bg-[var(--sat-surface-2,rgba(255,255,255,0.08))] text-[var(--sat-text-secondary,#a0a0a8)] border border-[var(--sat-layout-border,rgba(255,255,255,0.1))]">
            Enter
          </kbd>{" "}
          Skip
        </span>
      </div>
    </div>
  );
}
