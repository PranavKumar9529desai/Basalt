/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 renders options in
   a non-modal listbox; the rows are plain markup, not focusable widgets. */
import { Icon, resolveIcon, type IconProps } from "@workspace/ui/components/icons";
import type { ComponentType } from "react";
import { HIGHLIGHT_COLORS, type ComposerStepRequest } from "@workspace/editor";
import { cn } from "@workspace/ui/lib/utils";
import {
  ROW_BASE,
  ROW_IDLE,
  ROW_SELECTED,
} from "../lib/composerStyles";

/** Solid swatch dot per highlight color; `default` stays hollow. */
const SWATCH_COLORS: Record<string, string> = Object.fromEntries(
  HIGHLIGHT_COLORS.map((color) => [color.id, color.swatch]),
);

const OPTION_ICONS: Record<string, ComponentType<IconProps>> = {
  "chevrons-up": resolveIcon("chevrons-up")!,
  "chevron-up": resolveIcon("chevron-up")!,
  minus: resolveIcon("minus")!,
  "chevron-down": resolveIcon("chevron-down")!,
  "chevrons-down": resolveIcon("chevrons-down")!,
};

export function ComposerOptionRow({
  option,
  selected,
  active,
  onPick,
}: {
  option: ComposerStepRequest["step"]["options"][number];
  selected: boolean;
  active: boolean;
  onPick: () => void;
}) {
  const OptionIcon = option.icon ? OPTION_ICONS[option.icon] : null;
  return (
    <div
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      onClick={onPick}
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "Enter") onPick();
      }}
      className={cn(
        ROW_BASE,
        "cursor-pointer select-none",
        selected ? ROW_SELECTED : ROW_IDLE,
      )}
    >
      {option.swatch ? (
        <span
          className="size-3.5 shrink-0 rounded-full"
          style={{
            backgroundColor: SWATCH_COLORS[option.swatch] ?? "transparent",
            // `default` is the only hollow swatch; filled dots need no ring.
            boxShadow:
              option.swatch === "default"
                ? "inset 0 0 0 1px var(--sat-layout-border)"
                : "none",
          }}
        />
      ) : (
        OptionIcon && <OptionIcon size={13} stroke={2} className="shrink-0 opacity-70" />
      )}
      <span className="truncate">{option.label}</span>
      {active && (
        <Icon name="check"
          size={12}
          className="ml-auto shrink-0 text-[var(--sat-accent-fill)]"
        />
      )}
    </div>
  );
}
