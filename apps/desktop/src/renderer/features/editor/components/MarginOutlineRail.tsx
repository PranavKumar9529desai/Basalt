import { EditorView } from "@codemirror/view";
import type { OutlineHeading } from "@workspace/editor/types";
import { Button } from "@workspace/ui/components/ui/button";
import { useEffect, useState } from "react";
import { scanNoteOutlineSync } from "../lib/wikilink-wasm";

const REFRESH_DEBOUNCE_MS = 300;

function tickWidthClass(level: number): string {
  if (level <= 1) return "w-4";
  if (level === 2) return "w-3";
  return "w-2";
}

function sameHeadings(a: OutlineHeading[], b: OutlineHeading[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].level !== b[i].level ||
      a[i].line !== b[i].line ||
      a[i].text !== b[i].text
    ) {
      return false;
    }
  }
  return true;
}

export interface MarginOutlineRailProps {
  view: EditorView | null;
  tabId: string;
}

/**
 * Quiet margin outline rail on wide editor viewports. Shows minimal tick bars
 * at rest and reveals a floating heading jump card on hover or focus-within.
 * Scans headings via the canonical WASM outline scanner on mount, tab switch,
 * and debounced content input.
 */
export function MarginOutlineRail({ view, tabId }: MarginOutlineRailProps) {
  const [headings, setHeadings] = useState<OutlineHeading[]>([]);

  useEffect(() => {
    if (!view) {
      setHeadings([]);
      return;
    }

    const scan = () => {
      const next = scanNoteOutlineSync(view.state.doc.toString()).headings;
      setHeadings((prev) => (sameHeadings(prev, next) ? prev : next));
    };

    scan();

    let timer: number | null = null;
    const scheduleScan = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        scan();
      }, REFRESH_DEBOUNCE_MS);
    };

    const dom = view.contentDOM;
    dom.addEventListener("input", scheduleScan);
    dom.addEventListener("keyup", scheduleScan);
    const observer = new MutationObserver(scheduleScan);
    observer.observe(dom, { childList: true });

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
      dom.removeEventListener("input", scheduleScan);
      dom.removeEventListener("keyup", scheduleScan);
    };
  }, [view, tabId]);

  if (headings.length < 2) return null;

  const jumpToHeading = (heading: OutlineHeading) => {
    if (!view) return;
    const doc = view.state.doc;
    if (heading.line < 1 || heading.line > doc.lines) return;
    const line = doc.line(heading.line);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, {
        y: "start",
        yMargin: 48,
      }),
    });
    view.focus();
  };

  return (
    <nav
      aria-label="Note outline"
      className="group/outline pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end xl:flex"
    >
      <div
        aria-hidden="true"
        className="flex flex-col items-end gap-1.5 px-1.5 py-2 transition-opacity duration-150 group-hover/outline:opacity-0 group-focus-within/outline:opacity-0"
      >
        {headings.map((heading, index) => (
          <span
            key={`${heading.line}-${index}`}
            className={`${tickWidthClass(heading.level)} h-[2px] rounded-full bg-[var(--sat-text-faint)] opacity-45`}
          />
        ))}
      </div>

      <div className="pointer-events-none absolute right-0 top-1/2 flex max-h-[56vh] w-52 -translate-y-1/2 scale-[0.98] flex-col gap-0.5 overflow-y-auto rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1.5 opacity-0 shadow-[var(--sat-shadow-lg)] transition-all duration-150 group-hover/outline:pointer-events-auto group-hover/outline:scale-100 group-hover/outline:opacity-100 group-focus-within/outline:pointer-events-auto group-focus-within/outline:scale-100 group-focus-within/outline:opacity-100 basalt-slim-scroll">
        {headings.map((heading, index) => (
          <Button
            key={`${heading.line}-${index}`}
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => jumpToHeading(heading)}
            style={{ paddingLeft: `${8 + (heading.level - 1) * 10}px` }}
            className="w-full justify-start truncate rounded-[6px] sat-type-compact text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)]"
          >
            <span className="truncate">{heading.text}</span>
          </Button>
        ))}
      </div>
    </nav>
  );
}
