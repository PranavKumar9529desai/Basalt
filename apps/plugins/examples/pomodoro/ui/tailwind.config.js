/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        sat: {
          surface1: "var(--sat-surface-1)",
          surface2: "var(--sat-surface-2)",
          surface3: "var(--sat-surface-3)",
          textPrimary: "var(--sat-text-primary)",
          textSecondary: "var(--sat-text-secondary)",
          textMuted: "var(--sat-text-muted)",
          accent: "var(--sat-accent-primary)",
          accentHover: "var(--sat-accent-strong)",
          border: "var(--sat-layout-border)",
        },
      },
      fontFamily: {
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
    },
  },
  plugins: [],
};
