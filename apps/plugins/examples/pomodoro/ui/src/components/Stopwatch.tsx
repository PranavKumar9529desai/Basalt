import { useCallback, useEffect, useRef, useState } from "react";

interface Lap {
  id: number;
  time: number;
  delta: number;
}

export function Stopwatch() {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [laps, setLaps] = useState<Lap[]>([]);

  const startOffsetRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (running) {
      const startTime = performance.now() - startOffsetRef.current;
      const update = () => {
        const currentElapsed = performance.now() - startTime;
        setElapsed(currentElapsed);
        animFrameRef.current = requestAnimationFrame(update);
      };
      animFrameRef.current = requestAnimationFrame(update);
    } else {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    }
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [running]);

  const toggleStart = useCallback(() => {
    if (!running) {
      startOffsetRef.current = elapsed;
      setRunning(true);
    } else {
      setRunning(false);
    }
  }, [running, elapsed]);

  const reset = useCallback(() => {
    setRunning(false);
    setElapsed(0);
    setLaps([]);
    startOffsetRef.current = 0;
  }, []);

  const recordLap = useCallback(() => {
    if (!running) return;
    const prevLapTime = laps.length > 0 ? laps[0].time : 0;
    const delta = elapsed - prevLapTime;
    const newLap: Lap = {
      id: laps.length + 1,
      time: elapsed,
      delta,
    };
    setLaps((prev) => [newLap, ...prev]);
  }, [running, laps, elapsed]);

  // Keyboard controls: Space (Start/Pause), Enter (Lap), R (Reset)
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
        toggleStart();
      } else if (e.code === "Enter") {
        e.preventDefault();
        recordLap();
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        reset();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleStart, recordLap, reset]);

  // Format elapsed time: hh:mm:ss.cs
  const totalSeconds = Math.floor(elapsed / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const centiseconds = Math.floor((elapsed % 1000) / 10);

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const timeStr = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  const csStr = pad2(centiseconds);

  return (
    <div className="flex flex-col items-center justify-center h-full w-full p-4 relative z-10">
      {/* Inspired by Image 2: Huge Split Display 00:00:00.00 */}
      <div className="flex items-baseline justify-center font-mono select-none drop-shadow-2xl mb-8">
        <span className="text-6xl sm:text-8xl md:text-9xl font-light text-white tracking-tighter">
          {timeStr}
        </span>
        <span className="text-3xl sm:text-5xl md:text-6xl font-light text-white/80 ml-2">
          .{csStr}
        </span>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-4 mb-6">
        <button
          onClick={toggleStart}
          className={`px-8 py-3 rounded-xl font-medium text-base transition-all duration-200 shadow-xl ${
            running
              ? "bg-amber-600/80 hover:bg-amber-600 text-white"
              : "bg-white/20 hover:bg-white/30 text-white border border-white/20"
          }`}
        >
          {running ? "Pause" : "Start"}
        </button>

        {running && (
          <button
            onClick={recordLap}
            className="px-8 py-3 rounded-xl font-medium text-base bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all duration-200"
          >
            Lap
          </button>
        )}

        <button
          onClick={reset}
          className="px-8 py-3 rounded-xl font-medium text-base bg-white/10 hover:bg-white/20 text-white/80 hover:text-white border border-white/15 transition-all duration-200"
        >
          Reset
        </button>
      </div>

      {/* Laps List */}
      {laps.length > 0 && (
        <div className="max-h-40 overflow-y-auto w-full max-w-sm rounded-xl glass-panel p-3 mb-6 scrollbar-thin text-sm">
          {laps.map((lap) => {
            const lapSec = Math.floor(lap.time / 1000);
            const lH = Math.floor(lapSec / 3600);
            const lM = Math.floor((lapSec % 3600) / 60);
            const lS = lapSec % 60;
            const lCs = Math.floor((lap.time % 1000) / 10);
            const lapStr = `${pad2(lH)}:${pad2(lM)}:${pad2(lS)}.${pad2(lCs)}`;

            return (
              <div
                key={lap.id}
                className="flex items-center justify-between py-1.5 px-3 border-b border-white/5 last:border-b-0 text-white/70"
              >
                <span className="font-medium text-white/50">Lap {lap.id}</span>
                <span className="font-mono text-white/90">{lapStr}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Inspired by Image 2: Bottom Keyboard Shortcut Pill Banner */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-white/60 select-none">
        <span className="text-white/40 uppercase tracking-wider text-[11px] font-semibold mr-1">
          Shortcut
        </span>
        <div className="flex items-center gap-1.5 bg-black/40 px-2 py-1 rounded-md border border-white/10">
          <kbd className="px-1 py-0.5 rounded bg-white/15 text-white font-mono text-[10px]">
            Space
          </kbd>
          <span>Start/Pause</span>
        </div>
        <div className="flex items-center gap-1.5 bg-black/40 px-2 py-1 rounded-md border border-white/10">
          <kbd className="px-1 py-0.5 rounded bg-white/15 text-white font-mono text-[10px]">
            Enter
          </kbd>
          <span>Lap</span>
        </div>
        <div className="flex items-center gap-1.5 bg-black/40 px-2 py-1 rounded-md border border-white/10">
          <kbd className="px-1 py-0.5 rounded bg-white/15 text-white font-mono text-[10px]">
            R Key
          </kbd>
          <span>Reset</span>
        </div>
      </div>
    </div>
  );
}
