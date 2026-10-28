import { useEffect, useState } from "react";

interface DigitalClockProps {
  use24Hour?: boolean;
}

export function DigitalClock({ use24Hour = false }: DigitalClockProps) {
  const [time, setTime] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const days = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  const dayName = days[time.getDay()];
  const year = time.getFullYear();
  const month = String(time.getMonth() + 1).padStart(2, "0");
  const date = String(time.getDate()).padStart(2, "0");

  const hoursRaw = time.getHours();
  const hours = use24Hour
    ? String(hoursRaw).padStart(2, "0")
    : String(hoursRaw % 12 || 12).padStart(2, "0");
  const minutes = String(time.getMinutes()).padStart(2, "0");
  const seconds = String(time.getSeconds()).padStart(2, "0");
  const ampm = hoursRaw >= 12 ? "pm" : "am";

  return (
    <div className="flex flex-col items-center justify-center h-full w-full p-4 relative z-10">
      {/* Precision Instrument Display Card (matching reference aesthetic with theme tokens) */}
      <div className="backdrop-blur-xl bg-[var(--sat-surface-2,rgba(20,20,24,0.45))] border border-[var(--sat-layout-border,rgba(255,255,255,0.1))] rounded-3xl px-8 py-8 sm:px-14 sm:py-12 max-w-4xl w-full flex flex-col shadow-2xl relative select-none">
        {/* Date Header: Italic Sans */}
        <div className="text-xl sm:text-2xl md:text-3xl font-light italic tracking-tight text-[var(--sat-text-secondary,#a0a0a8)] mb-4 sm:mb-6">
          {dayName} {year}-{month}-{date}
        </div>

        {/* Big Time Numerals & AM/PM */}
        <div className="flex items-baseline justify-between w-full">
          <div className="text-6xl sm:text-8xl md:text-[9.5rem] font-light tracking-tight text-[var(--sat-text-primary,#faf8f0)] tabular-nums flex items-baseline leading-none">
            <span>{hours}</span>
            <span className="text-[var(--sat-text-muted,#71717a)] mx-1 sm:mx-2.5 font-normal select-none">
              :
            </span>
            <span>{minutes}</span>
            <span className="text-[var(--sat-text-muted,#71717a)] mx-1 sm:mx-2.5 font-normal select-none">
              :
            </span>
            <span>{seconds}</span>
          </div>

          {!use24Hour && (
            <div className="text-2xl sm:text-4xl md:text-5xl font-light italic text-[var(--sat-text-secondary,#a0a0a8)] ml-3 sm:ml-5 self-end pb-1 sm:pb-3 select-none">
              {ampm}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
