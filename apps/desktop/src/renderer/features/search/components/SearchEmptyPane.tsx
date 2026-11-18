import type { ReactNode } from "react";

/** Centered placeholder for an empty search pane. */
export function SearchEmptyPane({
  icon,
  text,
}: {
  icon: ReactNode;
  text: string;
}) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-[var(--sat-text-muted)]">
      <div className="opacity-60">{icon}</div>
      <p className="sat-type-body">{text}</p>
    </div>
  );
}
