// Pure non-React compatibility surface. Legacy React component removed (Stage 4).
import { cn } from "@workspace/ui/lib/utils";
import { createIconSvg } from "@workspace/icons";

const CLEAR_BUTTON_CLASS =
  "absolute top-0 bottom-0 right-0.5 my-auto flex h-full max-h-[30px] w-7 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--sat-text-muted)] transition-colors duration-[140ms] ease-in-out hover:text-[var(--sat-text-primary)] active:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-50";

export type InputClearButtonProps = Record<string, unknown> & {
  label?: string;
  size?: "sm" | "md";
  className?: string;
};

export interface VanillaInputClearButtonOptions {
  label: string;
  size?: "sm" | "md";
  className?: string;
  onClick?: () => void;
}

export function InputClearGlyph(_props: { size?: "sm" | "md" }): null {
  return null;
}

export function InputClearButton(_props: InputClearButtonProps): null {
  return null;
}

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
