import { useEffect, useRef } from "react";
import confetti from "canvas-confetti";
import { Play, Pause, RotateCcw, SkipForward } from "lucide-react";
import { emitAction, type PomodoroSnapshot } from "../bridge";
import { soundSynth } from "../audio/synth";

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

  // Trigger chime and confetti on completion
  useEffect(() => {
    if (prevRemainingRef.current === 1 && remaining === totalDuration && !running) {
      if (snapshot?.soundEnabled) {
        soundSynth.playChime();
      }
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
        });
      } catch {
        // ignore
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

  return (
    <div className="flex flex-col items-center justify-center h-full w-full p-4 relative z-10">
      {/* Mode / Phase Pill Tabs */}
      <div className="flex items-center gap-2 p-1.5 rounded-full glass-pill mb-6">
        <button
          onClick={() => handleSetPhase("focus")}
          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
            phase === "focus"
              ? "bg-rose-500/80 text-white shadow-lg shadow-rose-500/30"
              : "text-white/70 hover:text-white hover:bg-white/10"
          }`}
        >
          🍅 Focus
        </button>
        <button
          onClick={() => handleSetPhase("shortBreak")}
          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
            phase === "shortBreak"
              ? "bg-emerald-500/80 text-white shadow-lg shadow-emerald-500/30"
              : "text-white/70 hover:text-white hover:bg-white/10"
          }`}
        >
          ☕ Short Break
        </button>
        <button
          onClick={() => handleSetPhase("longBreak")}
          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all duration-200 ${
            phase === "longBreak"
              ? "bg-sky-500/80 text-white shadow-lg shadow-sky-500/30"
              : "text-white/70 hover:text-white hover:bg-white/10"
          }`}
        >
          🌴 Long Break
        </button>
      </div>

      {/* Circular Progress Display */}
      <div className="relative w-[310px] h-[310px] sm:w-[350px] sm:h-[350px] flex items-center justify-center">
        <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 320 320">
          <circle
            cx="160"
            cy="160"
            r={radius}
            className="stroke-white/10"
            strokeWidth="10"
            fill="transparent"
          />
          <circle
            cx="160"
            cy="160"
            r={radius}
            stroke={
              phase === "focus"
                ? "#f43f5e"
                : phase === "shortBreak"
                ? "#10b981"
                : "#0ea5e9"
            }
            strokeWidth="12"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="transparent"
            className="transition-all duration-1000 ease-linear drop-shadow-[0_0_12px_rgba(244,63,94,0.4)]"
          />
        </svg>

        {/* Center Timer Text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-6xl sm:text-7xl font-mono font-medium tracking-tight text-white drop-shadow-md">
            {formattedTime}
          </span>
          <span className="text-sm uppercase tracking-widest text-white/60 font-medium mt-2">
            {phase === "focus" ? "Stay Focused" : "Rest & Recharge"}
          </span>

          {/* Session streak indicator */}
          <div className="flex items-center gap-1.5 mt-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <span
                key={i}
                className={`w-2.5 h-2.5 rounded-full transition-all ${
                  i < (completed % 4 || (completed > 0 && completed % 4 === 0 ? 4 : 0))
                    ? "bg-rose-500 shadow-[0_0_8px_#f43f5e]"
                    : "bg-white/20"
                }`}
              />
            ))}
            <span className="text-xs text-white/50 ml-1.5">
              {completed} finished
            </span>
          </div>
        </div>
      </div>

      {/* Control Buttons */}
      <div className="flex items-center gap-4 mt-8">
        <button
          onClick={handleReset}
          title="Reset (R)"
          className="p-3.5 rounded-full glass-button text-white/80 hover:text-white"
        >
          <RotateCcw className="w-5 h-5" />
        </button>

        <button
          onClick={handleToggle}
          title="Start / Pause (Space)"
          className={`px-8 py-3.5 rounded-full font-medium flex items-center gap-2.5 text-base transition-all duration-200 shadow-xl ${
            running
              ? "bg-amber-500/90 hover:bg-amber-500 text-black shadow-amber-500/25"
              : "bg-white/95 hover:bg-white text-black shadow-white/20"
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
          className="p-3.5 rounded-full glass-button text-white/80 hover:text-white"
        >
          <SkipForward className="w-5 h-5" />
        </button>
      </div>

      {/* Keyboard Shortcut Hint Pill */}
      <div className="mt-8 flex items-center gap-3 text-xs text-white/40">
        <span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/70">Space</kbd> Start/Pause</span>
        <span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/70">R</kbd> Reset</span>
        <span><kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/70">Enter</kbd> Skip</span>
      </div>
    </div>
  );
}
