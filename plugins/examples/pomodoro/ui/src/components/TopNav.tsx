import { useState, useRef, useEffect } from "react";
import {
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Settings,
  ChevronDown,
  Sparkles,
} from "lucide-react";

interface TopNavProps {
  currentMode: string;
  onSelectMode: (mode: string) => void;
  currentBg: string;
  onSelectBg: (bg: string) => void;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
  onOpenSettings: () => void;
}

export function TopNav({
  currentMode,
  onSelectMode,
  currentBg,
  onSelectBg,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
}: TopNavProps) {
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const clockMenuRef = useRef<HTMLDivElement | null>(null);
  const bgMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (clockMenuRef.current && !clockMenuRef.current.contains(e.target as Node)) {
        setClockMenuOpen(false);
      }
      if (bgMenuRef.current && !bgMenuRef.current.contains(e.target as Node)) {
        setBgMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().then(() => setIsFullscreen(true));
    } else {
      void document.exitFullscreen().then(() => setIsFullscreen(false));
    }
  };

  const modeLabels: Record<string, string> = {
    clock: "Digital Clock",
    analog: "Analog Clock",
    pomodoro: "Pomodoro Timer",
    stopwatch: "Stopwatch",
  };

  return (
    <header className="absolute top-0 left-0 right-0 z-30 px-6 py-4 flex items-center justify-between pointer-events-auto">
      {/* Left: Brand Title & Mode */}
      <div className="flex items-center gap-2 select-none">
        <h1 className="text-sm md:text-base font-medium italic tracking-wide text-white/90 drop-shadow">
          Pomodoro Clock - {modeLabels[currentMode] || "Digital Clock"}
        </h1>
      </div>

      {/* Right Controls Bar */}
      <div className="flex items-center gap-2 sm:gap-3 text-xs font-medium text-white/80">
        {/* Clock Menu Dropdown */}
        <div ref={clockMenuRef} className="relative">
          <button
            onClick={() => {
              setClockMenuOpen(!clockMenuOpen);
              setBgMenuOpen(false);
            }}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <span>Clock Menu</span>
            <ChevronDown className="w-3.5 h-3.5 opacity-70" />
          </button>

          {clockMenuOpen && (
            <div className="absolute right-0 mt-2 w-48 rounded-xl glass-panel p-1.5 shadow-xl border border-white/15 animate-in fade-in zoom-in-95 duration-150">
              <button
                onClick={() => {
                  onSelectMode("clock");
                  setClockMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentMode === "clock" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>🕒 Digital Clock</span>
              </button>
              <button
                onClick={() => {
                  onSelectMode("analog");
                  setClockMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentMode === "analog" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>⌚ Analog Clock</span>
              </button>
              <button
                onClick={() => {
                  onSelectMode("pomodoro");
                  setClockMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentMode === "pomodoro" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>🍅 Pomodoro Timer</span>
              </button>
              <button
                onClick={() => {
                  onSelectMode("stopwatch");
                  setClockMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentMode === "stopwatch" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>⏱️ Stopwatch</span>
              </button>
            </div>
          )}
        </div>

        {/* 3D Theme Switcher */}
        <div ref={bgMenuRef} className="relative">
          <button
            onClick={() => {
              setBgMenuOpen(!bgMenuOpen);
              setClockMenuOpen(false);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Theme</span>
          </button>

          {bgMenuOpen && (
            <div className="absolute right-0 mt-2 w-48 rounded-xl glass-panel p-1.5 shadow-xl border border-white/15 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-white/40">Theme</div>
              <button
                onClick={() => {
                  onSelectBg("none");
                  setBgMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentBg === "none" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>✦ None (Default)</span>
              </button>
              <button
                onClick={() => {
                  onSelectBg("celestial");
                  setBgMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentBg === "celestial" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>🌌 Celestial Moon</span>
              </button>
              <button
                onClick={() => {
                  onSelectBg("mountains");
                  setBgMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentBg === "mountains" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>🏔️ Misty Mountain</span>
              </button>
            </div>
          )}
        </div>

        {/* Sound Chime Toggle */}
        <button
          onClick={() => onToggleSound(!soundEnabled)}
          title={soundEnabled ? "Mute Completion Chime" : "Enable Completion Chime"}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
        >
          {soundEnabled ? (
            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 opacity-60" />
          )}
          <span className="hidden sm:inline">{soundEnabled ? "Sound" : "Muted"}</span>
        </button>

        {/* Fullscreen Button */}
        <button
          onClick={toggleFullscreen}
          title="Toggle Fullscreen (F)"
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          <span className="hidden md:inline">Full Screen</span>
        </button>

        {/* Settings Button */}
        <button
          onClick={onOpenSettings}
          title="Settings"
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
        >
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Settings</span>
        </button>
      </div>
    </header>
  );
}
