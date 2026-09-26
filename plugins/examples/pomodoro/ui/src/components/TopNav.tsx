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
  ambientSound: string;
  onSelectSound: (sound: string) => void;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
  soundVolume: number;
  onChangeVolume: (vol: number) => void;
  onOpenSettings: () => void;
}

export function TopNav({
  currentMode,
  onSelectMode,
  currentBg,
  onSelectBg,
  ambientSound,
  onSelectSound,
  soundEnabled,
  onToggleSound,
  soundVolume,
  onChangeVolume,
  onOpenSettings,
}: TopNavProps) {
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [soundMenuOpen, setSoundMenuOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const clockMenuRef = useRef<HTMLDivElement | null>(null);
  const soundMenuRef = useRef<HTMLDivElement | null>(null);
  const bgMenuRef = useRef<HTMLDivElement | null>(null);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (clockMenuRef.current && !clockMenuRef.current.contains(e.target as Node)) {
        setClockMenuOpen(false);
      }
      if (soundMenuRef.current && !soundMenuRef.current.contains(e.target as Node)) {
        setSoundMenuOpen(false);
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
      {/* Left: Title & Mode (Italicized styling matching Image 1 & 2) */}
      <div className="flex items-center gap-2 select-none">
        <h1 className="text-sm md:text-base font-medium italic tracking-wide text-white/90 drop-shadow">
          Pomodoro Clock - {modeLabels[currentMode] || "Digital Clock"}
        </h1>
      </div>

      {/* Right Controls Bar (Inspired by Image 1 & 2: Clock Menu, Full Screen, Sound, Settings) */}
      <div className="flex items-center gap-3 sm:gap-4 text-xs font-medium text-white/80">
        {/* Clock Menu Dropdown */}
        <div ref={clockMenuRef} className="relative">
          <button
            onClick={() => {
              setClockMenuOpen(!clockMenuOpen);
              setSoundMenuOpen(false);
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

        {/* 3D Background Menu */}
        <div ref={bgMenuRef} className="relative">
          <button
            onClick={() => {
              setBgMenuOpen(!bgMenuOpen);
              setClockMenuOpen(false);
              setSoundMenuOpen(false);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Theme</span>
          </button>

          {bgMenuOpen && (
            <div className="absolute right-0 mt-2 w-48 rounded-xl glass-panel p-1.5 shadow-xl border border-white/15 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-1.5 text-[10px] uppercase font-bold tracking-wider text-white/40">3D Background</div>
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
              <button
                onClick={() => {
                  onSelectBg("aurora");
                  setBgMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentBg === "aurora" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>🌊 Aurora Wave</span>
              </button>
              <button
                onClick={() => {
                  onSelectBg("zen");
                  setBgMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center justify-between ${
                  currentBg === "zen" ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/80"
                }`}
              >
                <span>🍃 Minimal Zen</span>
              </button>
            </div>
          )}
        </div>

        {/* Ambient Sound Menu */}
        <div ref={soundMenuRef} className="relative">
          <button
            onClick={() => {
              setSoundMenuOpen(!soundMenuOpen);
              setClockMenuOpen(false);
              setBgMenuOpen(false);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            {soundEnabled && ambientSound !== "none" ? (
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 opacity-60" />
            )}
            <span className="hidden sm:inline">Sound</span>
          </button>

          {soundMenuOpen && (
            <div className="absolute right-0 mt-2 w-52 rounded-xl glass-panel p-2.5 shadow-xl border border-white/15 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                <span className="text-xs font-semibold text-white">Ambient Sound</span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => onToggleSound(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                {[
                  { id: "none", label: "🔇 Silent (None)" },
                  { id: "rain", label: "🌧️ Gentle Rain" },
                  { id: "whitenoise", label: "📻 Pink Noise" },
                  { id: "ticking", label: "⏱️ Clock Tick" },
                  { id: "campfire", label: "🔥 Campfire" },
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => {
                      onSelectSound(s.id);
                      setSoundMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                      ambientSound === s.id ? "bg-white/15 text-white font-semibold" : "hover:bg-white/10 text-white/70"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="pt-2.5 mt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-[11px] text-white/60 mb-1">
                  <span>Volume</span>
                  <span>{soundVolume}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={soundVolume}
                  onChange={(e) => onChangeVolume(Number(e.target.value))}
                  className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-emerald-400"
                />
              </div>
            </div>
          )}
        </div>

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
