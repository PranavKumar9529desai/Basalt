import { useEffect, useState } from "react";
import { subscribe, emitAction, type PomodoroSnapshot } from "./bridge";
import { ThreeBackground } from "./scene/ThreeBackground";
import { DigitalClock } from "./components/DigitalClock";
import { AnalogClock } from "./components/AnalogClock";
import { PomodoroTimer } from "./components/PomodoroTimer";
import { Stopwatch } from "./components/Stopwatch";
import { TopNav } from "./components/TopNav";
import { SettingsModal } from "./components/SettingsModal";

export function App() {
  const [snapshot, setSnapshot] = useState<PomodoroSnapshot | null>(null);
  const [mode, setMode] = useState<string>("clock");
  const [bgTheme, setBgTheme] = useState<string>("none");
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [use24Hour, setUse24Hour] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  // Subscribe to WASM guest state updates via bridge
  useEffect(() => {
    return subscribe((snap) => {
      if (snap) {
        setSnapshot(snap);
        if (snap.mode && snap.mode !== mode) {
          setMode(snap.mode);
        }
        if (snap.bgTheme && snap.bgTheme !== bgTheme) {
          setBgTheme(snap.bgTheme);
        }
        if (
          snap.soundEnabled !== undefined &&
          snap.soundEnabled !== soundEnabled
        ) {
          setSoundEnabled(snap.soundEnabled);
        }
      }
    });
  }, [mode, bgTheme, soundEnabled]);

  const handleSelectMode = (newMode: string) => {
    setMode(newMode);
    emitAction({ action: "set-mode", mode: newMode });
  };

  const handleSelectBg = (newBg: string) => {
    setBgTheme(newBg);
    emitAction({ action: "set-bg", bg: newBg });
  };

  const handleToggleSound = (enabled: boolean) => {
    setSoundEnabled(enabled);
    emitAction({ action: "set-sound", sound: "chime", enabled });
  };

  // Keyboard shortcut listener for global actions:
  // M: Cycle mode, B: Cycle background (none -> celestial -> mountains)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        const modes = ["clock", "analog", "pomodoro", "stopwatch"];
        const nextIdx = (modes.indexOf(mode) + 1) % modes.length;
        handleSelectMode(modes[nextIdx]);
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        const themes = ["none", "celestial", "mountains"];
        const nextIdx = (themes.indexOf(bgTheme) + 1) % themes.length;
        handleSelectBg(themes[nextIdx]);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode, bgTheme]);

  // Ensure iframe window receives keyboard focus on mount
  useEffect(() => {
    window.focus();
  }, []);

  return (
    <div
      className={`relative w-full h-full overflow-hidden flex flex-col items-center justify-center transition-colors duration-500 ${
        bgTheme === "none"
          ? "bg-[var(--sat-editor-background,var(--sat-surface-1))] text-[var(--sat-text-primary,#fafafa)]"
          : "bg-black text-white"
      }`}
    >
      {/* 3D Generative Background Canvas (Only mounted when a 3D theme is chosen) */}
      {bgTheme !== "none" && <ThreeBackground theme={bgTheme} />}

      {/* Ambient Vignette & Contrast Overlay */}
      {bgTheme !== "none" && (
        <div className="absolute inset-0 bg-radial-gradient from-transparent via-black/20 to-black/70 pointer-events-none z-0" />
      )}

      {/* Top Navigation Bar */}
      <TopNav
        currentMode={mode}
        onSelectMode={handleSelectMode}
        currentBg={bgTheme}
        onSelectBg={handleSelectBg}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main View Instruments */}
      <main className="w-full h-full flex items-center justify-center relative z-10 pt-12">
        {mode === "clock" && <DigitalClock use24Hour={use24Hour} />}
        {mode === "analog" && <AnalogClock />}
        {mode === "pomodoro" && <PomodoroTimer snapshot={snapshot} />}
        {mode === "stopwatch" && <Stopwatch />}
      </main>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        snapshot={snapshot}
        use24Hour={use24Hour}
        onToggle24Hour={setUse24Hour}
      />
    </div>
  );
}
