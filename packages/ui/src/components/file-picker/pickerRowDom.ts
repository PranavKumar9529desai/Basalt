import type { PromptRowHandle, PromptRowViewState } from "../prompt/PromptList";
import { createIconSvg, type IconName } from "../icons";
import { createHighlightedTextElement } from "../prompt/highlightDom";
import { buttonVariants } from "../ui/button";
import { mountVanillaButton } from "../ui/vanilla-primitive";
import { cn } from "../../lib/utils";
import type { PickerCandidate } from "./types";

export interface PickerRowOptions {
  query: () => string;
}

const BASE_ROW_CLASS =
  "suggestion-item flex h-auto min-h-[42px] w-full items-center justify-start gap-2 rounded-lg border-0 px-3 py-2 text-left whitespace-normal transition-colors";
const SELECTED_ROW_CLASS =
  "is-selected bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]";
const IDLE_ROW_CLASS = "hover:bg-[var(--sat-surface-2)]";

function pickerRowClass(selected: boolean): string {
  const extra = [
    BASE_ROW_CLASS,
    selected ? SELECTED_ROW_CLASS : IDLE_ROW_CLASS,
  ].join(" ");
  return cn(
    buttonVariants({ variant: "ghost", size: "default", className: extra }),
  );
}

function contentSignature(candidate: PickerCandidate, query: string): string {
  return JSON.stringify([
    candidate.id,
    candidate.title,
    candidate.subtitle ?? null,
    candidate.badge ?? null,
    candidate.trailing ?? null,
    candidate.stacked ?? false,
    candidate.leading ?? null,
    candidate.highlights?.join(",") ?? null,
    query,
  ]);
}

export function createPickerRow(
  initialState: PromptRowViewState<PickerCandidate> & {
    select: (event?: Event) => void;
  },
  options: PickerRowOptions,
): PromptRowHandle<PickerCandidate> {
  let item = initialState.item;
  let optionId = initialState.optionId;
  let selected = initialState.selected;
  let lastContentKey = "";
  let lastLeading: IconName | symbol | undefined = Symbol("unset");
  const selectRow = initialState.select;

  const button = mountVanillaButton({
    id: optionId,
    className: pickerRowClass(selected),
    attributes: {
      "data-slot": "button",
      role: "option",
      "aria-selected": selected,
      tabindex: -1,
    },
    onClick: (event) => selectRow(event),
  });

  function buildContent(candidate: PickerCandidate, query: string): void {
    const children: Node[] = [];
    if (candidate.leading !== undefined && candidate.leading !== null) {
      if (candidate.leading !== lastLeading) lastLeading = candidate.leading;
      const icon = createIconSvg(candidate.leading, {
        size: 16,
        stroke: 1.5,
        className: "size-4 shrink-0 text-[var(--sat-text-muted)]",
      });
      if (icon) children.push(icon);
    }
    const badge = candidate.badge
      ? (() => {
          const el = document.createElement("span");
          el.className =
            "ml-1.5 inline-block shrink-0 rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 align-baseline sat-type-micro font-medium leading-none text-[var(--sat-text-muted)]";
          el.textContent = candidate.badge;
          return el;
        })()
      : null;
    const titleWrap = document.createElement("span");
    titleWrap.className = "font-medium text-[var(--sat-text-primary)]";
    titleWrap.appendChild(
      createHighlightedTextElement({
        text: candidate.title,
        query,
        indices: candidate.highlights,
      }),
    );
    if (candidate.stacked) {
      const stacked = document.createElement("span");
      stacked.className = "flex min-w-0 flex-1 flex-col gap-0.5";
      const top = document.createElement("span");
      top.className = "flex min-w-0 items-center sat-type-body";
      const titleSlot = document.createElement("span");
      titleSlot.className = "min-w-0 break-words";
      titleSlot.appendChild(titleWrap);
      top.appendChild(titleSlot);
      if (badge) top.appendChild(badge);
      stacked.appendChild(top);
      if (candidate.subtitle) {
        const subtitle = document.createElement("span");
        subtitle.className =
          "block min-w-0 break-all sat-type-compact text-[var(--sat-text-muted)]";
        subtitle.textContent = candidate.subtitle;
        stacked.appendChild(subtitle);
      }
      children.push(stacked);
    } else {
      const line = document.createElement("span");
      line.className = "min-w-0 break-words sat-type-body";
      if (candidate.subtitle) {
        const subtitle = document.createElement("span");
        subtitle.className = "text-[var(--sat-text-muted)]";
        // The React row rendered `{subtitle}/` as two adjacent text nodes.
        subtitle.replaceChildren(
          document.createTextNode(candidate.subtitle),
          document.createTextNode("/"),
        );
        line.appendChild(subtitle);
      }
      line.appendChild(titleWrap);
      if (badge) line.appendChild(badge);
      children.push(line);
    }
    if (candidate.trailing) {
      const trailing = document.createElement("span");
      trailing.className =
        "ml-auto shrink-0 sat-type-compact text-[var(--sat-text-muted)]";
      trailing.textContent = candidate.trailing;
      children.push(trailing);
    }
    button.element.replaceChildren(...children);
  }

  function sync(forceContent = false): void {
    button.update({
      id: optionId,
      className: pickerRowClass(selected),
      attributes: {
        "data-slot": "button",
        role: "option",
        "aria-selected": selected,
        tabindex: -1,
      },
    });
    const query = options.query();
    const signature = contentSignature(item, query);
    if (
      forceContent ||
      signature !== lastContentKey ||
      item.leading !== lastLeading
    ) {
      lastContentKey = signature;
      lastLeading = item.leading;
      buildContent(item, query);
    }
  }

  sync(true);

  return {
    element: button.element,
    update(next) {
      item = next.item;
      optionId = next.optionId;
      selected = next.selected;
      sync();
    },
    destroy() {
      button.destroy();
    },
  };
}
