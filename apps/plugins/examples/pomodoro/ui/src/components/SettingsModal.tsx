import { useState } from "react";
import { X } from "lucide-react";
import { emitAction, type PomodoroSnapshot } from "../bridge";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  snapshot: PomodoroSnapshot | null;
  use24Hour: boolean;
  onToggle24Hour: (val: boolean) => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  snapshot,
  use24Hour,
  onToggle24Hour,
}: SettingsModalProps) {
  const [focusMin, setFocusMin] = useState(
    Math.round((snapshot?.focusDuration ?? 25 * 60) / 60),
  );
  const [shortBreakMin, setShortBreakMin] = useState(
    Math.round((snapshot?.shortBreakDuration ?? 5 * 60) / 60),
  );
  const [longBreakMin, setLongBreakMin] = useState(
    Math.round((snapshot?.longBreakDuration ?? 15 * 60) / 60),
  );

  if (!isOpen) return null;

  const handleSave = () => {
    emitAction({
      action: "set-durations",
      focus: Math.max(1, focusMin) * 60,
      shortBreak: Math.max(1, shortBreakMin) * 60,
      longBreak: Math.max(1, longBreakMin) * 60,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="glass-panel rounded-2xl w-full max-w-md p-6 shadow-2xl relative border border-white/15">
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <h2 className="text-lg font-semibold text-white">
            Timer & Clock Settings
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-5 space-y-4 text-sm">
          <div>
            <label
              htmlFor="focus-duration-input"
              className="block text-white/70 font-medium mb-1.5"
            >
              Focus Duration (minutes)
            </label>
            <input
              id="focus-duration-input"
              type="number"
              min="1"
              max="120"
              value={focusMin}
              onChange={(e) => setFocusMin(Number(e.target.value))}
              className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-amber-400 font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="short-break-input"
                className="block text-white/70 font-medium mb-1.5"
              >
                Short Break (min)
              </label>
              <input
                id="short-break-input"
                type="number"
                min="1"
                max="60"
                value={shortBreakMin}
                onChange={(e) => setShortBreakMin(Number(e.target.value))}
                className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-amber-400 font-mono"
              />
            </div>
            <div>
              <label
                htmlFor="long-break-input"
                className="block text-white/70 font-medium mb-1.5"
              >
                Long Break (min)
              </label>
              <input
                id="long-break-input"
                type="number"
                min="1"
                max="90"
                value={longBreakMin}
                onChange={(e) => setLongBreakMin(Number(e.target.value))}
                className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-amber-400 font-mono"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 flex items-center justify-between">
            <label
              htmlFor="use-24-hour-format"
              className="text-white/80 font-medium cursor-pointer"
            >
              Use 24-Hour Time Format
            </label>
            <input
              id="use-24-hour-format"
              type="checkbox"
              checked={use24Hour}
              onChange={(e) => onToggle24Hour(e.target.checked)}
              className="w-4 h-4 rounded accent-amber-400 cursor-pointer"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-medium transition-colors shadow-lg shadow-amber-500/20"
          >
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
}
