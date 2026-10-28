import { useEffect, useState } from "react";

const ROMAN_NUMERALS = [
  "XII",
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
];

export function AnalogClock() {
  const [time, setTime] = useState(() => new Date());

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) {
        setTime(new Date());
      }
    };
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, []);

  const ms = time.getMilliseconds();
  const seconds = time.getSeconds() + ms / 1000;
  const minutes = time.getMinutes() + seconds / 60;
  const hours = (time.getHours() % 12) + minutes / 60;

  const secDeg = seconds * 6; // 360 / 60
  const minDeg = minutes * 6; // 360 / 60
  const hourDeg = hours * 30; // 360 / 12

  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const monthName = months[time.getMonth()];
  const dayName = days[time.getDay()];
  const dateNum = time.getDate();

  const radius = 175;
  const center = 200;

  return (
    <div className="flex flex-col items-center justify-center h-full w-full p-4 relative z-10">
      {/* Inspired by Image 1: Analog Clock with Roman numerals and golden dial */}
      <div className="relative w-[340px] h-[340px] sm:w-[420px] sm:h-[420px] rounded-full shadow-2xl flex items-center justify-center">
        <svg
          viewBox="0 0 400 400"
          className="w-full h-full drop-shadow-[0_15px_35px_rgba(0,0,0,0.6)]"
        >
          {/* Dial Face Background */}
          <circle
            cx={center}
            cy={center}
            r={radius + 8}
            className="fill-[#141c28]/95 stroke-[#e6b422] stroke-[6]"
          />
          <circle
            cx={center}
            cy={center}
            r={radius}
            className="fill-[#162030]/90 stroke-[#cca01f]/40 stroke-[2]"
          />

          {/* Minute & Hour Ticks */}
          {Array.from({ length: 60 }).map((_, i) => {
            const isHour = i % 5 === 0;
            const angle = (i * 6 * Math.PI) / 180;
            const outerR = radius - 4;
            const innerR = isHour ? radius - 16 : radius - 9;
            const x1 = center + innerR * Math.sin(angle);
            const y1 = center - innerR * Math.cos(angle);
            const x2 = center + outerR * Math.sin(angle);
            const y2 = center - outerR * Math.cos(angle);

            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isHour ? "#e6b422" : "#997b1a"}
                strokeWidth={isHour ? 3 : 1.2}
                strokeLinecap="round"
                opacity={isHour ? 0.95 : 0.6}
              />
            );
          })}

          {/* Roman Numerals */}
          {ROMAN_NUMERALS.map((num, i) => {
            const angle = (i * 30 * Math.PI) / 180;
            const textR = radius - 38;
            const x = center + textR * Math.sin(angle);
            const y = center - textR * Math.cos(angle) + 7;

            return (
              <text
                key={num}
                x={x}
                y={y}
                textAnchor="middle"
                fill="#f0c238"
                fontSize={num.length > 2 ? "20" : "24"}
                fontWeight="700"
                fontFamily="Georgia, serif"
                className="select-none"
              >
                {num}
              </text>
            );
          })}

          {/* Date Sub-badge */}
          <text
            x={center}
            y={center + 50}
            textAnchor="middle"
            fill="#d6a71e"
            fontSize="14"
            fontWeight="500"
            className="select-none font-sans"
          >
            {monthName} {dateNum}
          </text>
          <text
            x={center}
            y={center + 70}
            textAnchor="middle"
            fill="#a68114"
            fontSize="13"
            fontWeight="400"
            className="select-none font-sans uppercase tracking-wider"
          >
            {dayName}
          </text>

          {/* Hour Hand */}
          <g transform={`rotate(${hourDeg} ${center} ${center})`}>
            <polygon
              points={`${center - 5},${center + 15} ${center - 3},${center - 85} ${center},${center - 95} ${center + 3},${center - 85} ${center + 5},${center + 15}`}
              fill="#e6b422"
              className="drop-shadow-md"
            />
          </g>

          {/* Minute Hand */}
          <g transform={`rotate(${minDeg} ${center} ${center})`}>
            <polygon
              points={`${center - 4},${center + 20} ${center - 2},${center - 130} ${center},${center - 142} ${center + 2},${center - 130} ${center + 4},${center + 20}`}
              fill="#f5ca38"
              className="drop-shadow-md"
            />
          </g>

          {/* Second Hand (Smooth sweep) */}
          <g transform={`rotate(${secDeg} ${center} ${center})`}>
            <line
              x1={center}
              y1={center + 28}
              x2={center}
              y2={center - 150}
              stroke="#ffd84d"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx={center} cy={center - 110} r="4" fill="#ffd84d" />
          </g>

          {/* Center Pivot Bezel */}
          <circle
            cx={center}
            cy={center}
            r="9"
            fill="#cca01f"
            stroke="#141c28"
            strokeWidth="2"
          />
          <circle cx={center} cy={center} r="4" fill="#ffd84d" />
        </svg>
      </div>
    </div>
  );
}
