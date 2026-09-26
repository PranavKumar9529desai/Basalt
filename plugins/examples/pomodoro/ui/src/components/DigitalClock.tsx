import { useEffect, useState } from "react";

interface DigitalClockProps {
  use24Hour?: boolean;
}

export function DigitalClock({ use24Hour = false }: DigitalClockProps) {
  const [time, setTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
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
      {/* Inspired by Image 0: Glassmorphism Card with large typography */}
      <div className="glass-panel rounded-3xl px-8 py-8 md:px-14 md:py-12 max-w-4xl w-full flex flex-col shadow-2xl relative overflow-hidden transition-all duration-300 hover:shadow-cyan-500/10">
        <div className="text-lg md:text-2xl font-light tracking-wide text-white/90 italic mb-2">
          {dayName} {year}-{month}-{date}
        </div>

        <div className="flex items-baseline justify-between w-full">
          <div className="text-6xl sm:text-7xl md:text-9xl font-normal tracking-tight text-white font-mono flex items-center leading-none">
            <span>{hours}</span>
            <span className="text-white/60 mx-1 animate-pulse">:</span>
            <span>{minutes}</span>
            <span className="text-white/60 mx-1 animate-pulse">:</span>
            <span>{seconds}</span>
          </div>

          {!use24Hour && (
            <div className="text-2xl md:text-4xl font-light italic text-white/80 ml-4 font-mono self-end mb-2">
              {ampm}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
