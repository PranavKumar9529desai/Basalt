import { basenameWithoutMd } from "@workspace/utils";
import { createHighlightedTextElement } from "./highlightDom";
import type { PromptRowHandle, PromptRowViewState } from "./PromptList";
import { buttonVariants } from "../ui/button";
import { mountVanillaButton } from "../ui/vanilla-primitive";
import { cn } from "../../lib/utils";

export interface TemplateRowOptions {
  query: () => string;
}

function templateRowClass(selected: boolean): string {
  const extra = [
    "w-full justify-start gap-2.5 px-4 py-2 h-auto rounded-md",
    selected
      ? "bg-accent text-accent-foreground *:[svg]:text-accent-foreground"
      : "",
  ].join(" ");
  return cn(
    buttonVariants({ variant: "ghost", size: "default", className: extra }),
  );
}

export function createTemplateRow(
  initialState: PromptRowViewState<string> & {
    select: (event?: Event) => void;
  },
  options: TemplateRowOptions,
): PromptRowHandle<string> {
  let name = initialState.item;
  let optionId = initialState.optionId;
  let selected = initialState.selected;
  let lastContentKey = "";
  const selectRow = initialState.select;

  const button = mountVanillaButton({
    id: optionId,
    className: templateRowClass(selected),
    attributes: {
      "data-slot": "button",
      role: "option",
      "aria-selected": selected,
      tabindex: -1,
    },
    onClick: (event) => selectRow(event),
  });
  const label = document.createElement("span");
  label.className = "sat-type-body font-medium truncate";
  button.element.appendChild(label);

  function sync(forceContent = false): void {
    button.update({
      id: optionId,
      className: templateRowClass(selected),
      attributes: {
        "data-slot": "button",
        role: "option",
        "aria-selected": selected,
        tabindex: -1,
      },
    });
    const query = options.query();
    const key = `${name}\u0000${query}`;
    if (!forceContent && key === lastContentKey) return;
    lastContentKey = key;
    const displayName = basenameWithoutMd(name);
    label.replaceChildren(
      createHighlightedTextElement({ text: displayName, query }),
    );
  }

  sync(true);

  return {
    element: button.element,
    update(next) {
      name = next.item;
      optionId = next.optionId;
      selected = next.selected;
      sync();
    },
    destroy() {
      button.destroy();
    },
  };
}
