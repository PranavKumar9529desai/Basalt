import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

const CLEAR_GLYPH_PATH =
  "M6 12C9.31371 12 12 9.31371 12 6C12 2.68629 9.31371 0 6 0C2.68629 0 0 2.68629 0 6C0 9.31371 2.68629 12 6 12ZM3.8705 3.09766L6.00003 5.22718L8.12955 3.09766L8.9024 3.8705L6.77287 6.00003L8.9024 8.12955L8.12955 8.9024L6.00003 6.77287L3.8705 8.9024L3.09766 8.12955L5.22718 6.00003L3.09766 3.8705L3.8705 3.09766Z";

/** Filled-disc glyph shared by every clear affordance. */
export function InputClearGlyph({ size = "sm" }: { size?: "sm" | "md" }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 12 12"
      fill="currentColor"
      className={size === "md" ? "size-[17px]" : "size-[13px]"}
    >
      <path fillRule="evenodd" clipRule="evenodd" d={CLEAR_GLYPH_PATH} />
    </svg>
  );
}

export interface InputClearButtonProps
  extends Omit<React.ComponentProps<"button">, "children" | "aria-label"> {
  /** Accessible action name; callers choose clear vs close semantics. */
  label: string;
  /** 13px for fields, 17px for prompt-style inputs. */
  size?: "sm" | "md";
}

const CLEAR_BUTTON_CLASS =
  "absolute top-0 bottom-0 right-0.5 my-auto flex h-full max-h-[30px] w-7 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--sat-text-muted)] transition-colors duration-[140ms] ease-in-out hover:text-[var(--sat-text-primary)] active:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50";

/**
 * Input clear/close affordance with Obsidian's filled-disc glyph.
 *
 * Pointer-down is prevented so clicking keeps the focused input. The button
 * stays out of the tab order; Escape and Backspace remain the keyboard paths
 * for clearing, and palettes own their own key handling.
 */
export function InputClearButton({
  label,
  size = "sm",
  className,
  onMouseDown,
  onPointerDown,
  type = "button",
  ...props
}: InputClearButtonProps) {
  return (
    <button
      type={type}
      data-slot="input-clear-button"
      aria-label={label}
      tabIndex={-1}
      onMouseDown={(event) => {
        event.preventDefault();
        onMouseDown?.(event);
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        onPointerDown?.(event);
      }}
      className={cn(CLEAR_BUTTON_CLASS, className)}
      {...props}
    >
      <InputClearGlyph size={size} />
    </button>
  );
}

export interface VanillaInputClearButtonOptions {
  label: string;
  size?: "sm" | "md";
  className?: string;
  onClick?: () => void;
}

/** Framework-free builder with the same clear/close affordance contract. */
export function createInputClearButtonElement(
  options: VanillaInputClearButtonOptions,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("data-slot", "input-clear-button");
  button.setAttribute("aria-label", options.label);
  button.tabIndex = -1;
  button.className = cn(CLEAR_BUTTON_CLASS, options.className);
  const preventFocusLoss = (event: Event) => event.preventDefault();
  button.addEventListener("mousedown", preventFocusLoss);
  button.addEventListener("pointerdown", preventFocusLoss);
  button.addEventListener("click", () => options.onClick?.());
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute(
    "class",
    options.size === "md" ? "size-[17px]" : "size-[13px]",
  );
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("fill-rule", "evenodd");
  path.setAttribute("clip-rule", "evenodd");
  path.setAttribute("d", CLEAR_GLYPH_PATH);
  svg.appendChild(path);
  button.appendChild(svg);
  return button;
}
