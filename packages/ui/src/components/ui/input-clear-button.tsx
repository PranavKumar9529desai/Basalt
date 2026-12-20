import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";
import { createIconSvg, Icon } from "../icons";

/** Filled-disc glyph shared by every clear affordance. */
export function InputClearGlyph({ size = "sm" }: { size?: "sm" | "md" }) {
  return (
    <Icon
      name="input-clear"
      size={12}
      focusable="false"
      className={size === "md" ? "size-[17px]" : "size-[13px]"}
    />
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
  const svg = createIconSvg("input-clear", {
    size: 12,
    className: options.size === "md" ? "size-[17px]" : "size-[13px]",
  });
  if (!svg) throw new Error("input-clear icon is missing from the registry");
  svg.setAttribute("focusable", "false");
  button.appendChild(svg);
  return button;
}
