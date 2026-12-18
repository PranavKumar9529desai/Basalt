import { useEffect, useRef, useState } from "react";
import { ComposerGrid } from "./ComposerGrid";
import { moveComposerGridHighlight } from "../lib/composerGrid";

/**
 * Grid picker rendered inside a context-menu flyout: the same cells as the
 * composer's grid step, with a local highlight and keyboard movement. Picking
 * hands the option id back to the command that opened the flyout.
 */
export function MenuGridPicker({
  options,
  columns,
  value,
  onPick,
}: {
  options: readonly { id: string; label: string }[];
  columns: number;
  value?: string;
  onPick: (id: string) => void;
}) {
  const [highlight, setHighlight] = useState(() =>
    Math.max(
      0,
      options.findIndex((option) => option.id === value),
    ),
  );
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    container.current?.focus();
  }, []);

  const move = (delta: number) => {
    setHighlight((index) =>
      moveComposerGridHighlight(index, delta, options.length),
    );
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
        <span className="sat-type-compact font-medium text-[var(--sat-text-muted)]">
          Insert table
        </span>
        <span className="sat-type-compact font-medium tabular-nums text-[var(--sat-text-primary)]">
          {options[highlight]?.label}
        </span>
      </div>
      <ComposerGrid
        options={options.map((option) => ({ ...option, insert: option.id }))}
        columns={columns}
        highlight={highlight}
        onHover={setHighlight}
        onPick={onPick}
        containerRef={container}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") move(1);
          else if (event.key === "ArrowLeft") move(-1);
          else if (event.key === "ArrowDown") move(columns);
          else if (event.key === "ArrowUp") move(-columns);
          else if (event.key === "Enter") {
            const option = options[highlight];
            if (option) onPick(option.id);
          } else {
            return;
          }
          event.preventDefault();
        }}
      />
    </div>
  );
}
