import { useEffect, useState } from "react";
import { subscribe, emitAction, type PomodoroSnapshot } from "./bridge";
import { ThreeBackground } from "./scene/ThreeBackground";
import { DigitalClock } from "./components/DigitalClock";
import { AnalogClock } from "./components/AnalogClock";
import { PomodoroTimer } from "./components/PomodoroTimer";
import { Stopwatch } from "./components/Stopwatch";
import { TopNav } from "./components/TopNav";
import { SettingsModal } from "./components/SettingsModal";
import { soundSynth } from "./audio/synth";

export function App() {
  const [snapshot, setSnapshot] = useState<PomodoroSnapshot | null>(null);
  const [mode, setMode] = useState<string>("clock");
  const [bgTheme, setBgTheme] = useState<string>("celestial");
  const [ambientSound, setAmbientSound] = useState<string>("none");
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [soundVolume, setSoundVolume] = useState<number>(50);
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
        if (snap.ambientSound !== undefined && snap.ambientSound !== ambientSound) {
          setAmbientSound(snap.ambientSound);
        }
        if (snap.soundEnabled !== undefined && snap.soundEnabled !== soundEnabled) {
          setSoundEnabled(snap.soundEnabled);
        }
        if (snap.soundVolume !== undefined && snap.soundVolume !== soundVolume) {
          setSoundVolume(snap.soundVolume);
        }
      }
    });
  }, [mode, bgTheme, ambientSound, soundEnabled, soundVolume]);

  // Audio synthesizer synchronization
  useEffect(() => {
    soundSynth.setMuted(!soundEnabled);
    soundSynth.setVolume(soundVolume / 100);
    soundSynth.playAmbient(ambientSound);
  }, [ambientSound, soundEnabled, soundVolume]);

  const handleSelectMode = (newMode: string) => {
    setMode(newMode);
    emitAction({ action: "set-mode", mode: newMode });
  };

  const handleSelectBg = (newBg: string) => {
    setBgTheme(newBg);
    emitAction({ action: "set-bg", bg: newBg });
  };

  const handleSelectSound = (newSound: string) => {
    setAmbientSound(newSound);
    emitAction({ action: "set-sound", sound: newSound });
  };

  const handleToggleSound = (enabled: boolean) => {
    setSoundEnabled(enabled);
    emitAction({ action: "set-sound", sound: ambientSound, enabled });
  };

  const handleChangeVolume = (volume: number) => {
    setSoundVolume(volume);
    emitAction({ action: "set-sound", sound: ambientSound, volume });
  };

  // Keyboard shortcut listener for global actions:
  // M: Cycle mode, B: Cycle background
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        const modes = ["clock", "analog", "pomodoro", "stopwatch"];
        const nextIdx = (modes.indexOf(mode) + 1) % modes.length;
        handleSelectMode(modes[nextIdx]);
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        const bgs = ["celestial", "mountains", "aurora", "zen"];
        const nextIdx = (bgs.indexOf(bgTheme) + 1) % bgs.length;
        handleSelectBg(bgs[nextIdx]);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode, bgTheme]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-black flex flex-col items-center justify-center">
      {/* 3D Generative Background Canvas */}
      <ThreeBackground theme={bgTheme} />

      {/* Ambient Vignette & Contrast Overlay */}
      <div className="absolute inset-0 bg-radial-gradient from-transparent via-black/20 to-black/70 pointer-events-none z-0" />

      {/* Top Navigation Bar */}
      <TopNav
        currentMode={mode}
        onSelectMode={handleSelectMode}
        currentBg={bgTheme}
        onSelectBg={handleSelectBg}
        ambientSound={ambientSound}
        onSelectSound={handleSelectSound}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        soundVolume={soundVolume}
        onChangeVolume={handleChangeVolume}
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
