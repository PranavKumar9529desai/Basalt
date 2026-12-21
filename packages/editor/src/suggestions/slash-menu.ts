import { Prec, type EditorState } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  keymap,
  type ViewUpdate,
} from "@codemirror/view";
import { createIconSvg } from "@workspace/ui/components/icons";
import { insertEntriesInGroup, searchInsertEntries } from "../insert/catalogue";
import {
  invokeInsert,
  setSlashLatchEffect,
  slashGateOpen,
  slashLatchField,
  slashTokenAt,
  type SlashToken,
} from "../insert/engine";
import { compositionField } from "../preview/composition";
import { insertHostFacet } from "../insert/host";
import { composerSessionField } from "../composer/session";
import type { InsertEntry } from "../insert/types";

/**
 * The `/` insert menu (ADR-0141): a presenter over the insert catalogue.
 *
 * It is editor-owned DOM rather than the stock completion tooltip: the
 * tooltip is a one-line list, and restyling it into a Notion-style card menu
 * produced squeezed labels and inconsistent rows. This menu renders the
 * catalogue directly (section titles, icon grid, labelled rows, footer) while
 * the caret stays in the document and the query is the text after `/`.
 */

const GRID_COLUMNS = 6;

interface MenuSnapshot {
  open: boolean;
  token: SlashToken | null;
  entries: readonly InsertEntry[];
  gridCount: number;
  selected: number;
}

const CLOSED: MenuSnapshot = {
  open: false,
  token: null,
  entries: [],
  gridCount: 0,
  selected: 0,
};

function entriesFor(
  state: EditorState,
  query: string,
): { entries: readonly InsertEntry[]; gridCount: number } {
  const caps = state.facet(insertHostFacet);
  const available = (entry: InsertEntry) =>
    !entry.requires || entry.requires.every((cap) => Boolean(caps?.[cap]));
  if (query.trim()) {
    return {
      entries: searchInsertEntries(query).filter(available),
      gridCount: 0,
    };
  }
  const basic = insertEntriesInGroup("basic").filter(available);
  const common = insertEntriesInGroup("common").filter(available);
  return { entries: [...basic, ...common], gridCount: basic.length };
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

class InsertMenuPlugin {
  private root: HTMLElement | null = null;
  private snapshot: MenuSnapshot = CLOSED;

  constructor(private readonly view: EditorView) {
    view.scrollDOM.addEventListener("scroll", this.reposition, {
      passive: true,
    });
    window.addEventListener("resize", this.reposition);
    this.sync();
  }

  update(update: ViewUpdate): void {
    const composingChanged =
      update.startState.field(compositionField, false) !==
      update.state.field(compositionField, false);
    // Latch and composer-session effects must re-sync too: Esc from the table
    // picker clears the latch and closes the session in effect-only
    // transactions, and the menu has to reopen from them.
    const latchChanged =
      update.startState.field(slashLatchField, false) !==
      update.state.field(slashLatchField, false);
    const sessionChanged =
      Boolean(update.startState.field(composerSessionField, false)?.session) !==
      Boolean(update.state.field(composerSessionField, false)?.session);
    if (
      update.docChanged ||
      update.selectionSet ||
      update.focusChanged ||
      update.viewportChanged ||
      composingChanged ||
      latchChanged ||
      sessionChanged
    ) {
      this.sync();
    }
  }

  destroy(): void {
    this.view.scrollDOM.removeEventListener("scroll", this.reposition);
    window.removeEventListener("resize", this.reposition);
    this.root?.remove();
    this.root = null;
  }

  /** Position in the measure phase: reading layout during an update throws. */
  private readonly reposition = (): void => {
    if (!this.snapshot.open || !this.root) return;
    const token = this.snapshot.token;
    if (!token) return;
    this.view.requestMeasure({
      read: () => {
        if (!this.root || this.snapshot.token?.from !== token.from) return;
        const coords = this.view.coordsAtPos(token.from);
        if (!coords) return;
        const menu = this.root;
        // Coordinates are relative to the editor: the menu lives inside it so
        // the editor's scoped theme styles reach it.
        const frame = this.view.dom.getBoundingClientRect();
        const height = menu.offsetHeight;
        const width = menu.offsetWidth;
        const flip = coords.bottom + 6 + height > frame.bottom;
        const top = flip ? coords.top - 6 - height : coords.bottom + 6;
        const left = Math.min(
          Math.max(frame.left + 4, coords.left),
          Math.max(frame.left + 4, frame.right - width - 4),
        );
        menu.style.top = `${Math.max(frame.top + 4, top) - frame.top}px`;
        menu.style.left = `${left - frame.left}px`;
      },
    });
  };

  private close(): void {
    if (!this.snapshot.open) return;
    this.snapshot = CLOSED;
    this.root?.remove();
    this.root = null;
  }

  private sync(): void {
    const { state } = this.view;
    const head = state.selection.main.head;
    if (!this.view.hasFocus || !slashGateOpen(state, head)) {
      this.close();
      return;
    }
    const token = slashTokenAt(state, head);
    if (!token || state.field(slashLatchField, false) === token.from) {
      this.close();
      return;
    }
    const { entries, gridCount } = entriesFor(state, token.query);
    if (entries.length === 0) {
      this.close();
      return;
    }
    const sameToken =
      this.snapshot.token?.from === token.from &&
      this.snapshot.token?.query === token.query;
    const selected = sameToken
      ? Math.min(this.snapshot.selected, entries.length - 1)
      : 0;
    const changed =
      !this.snapshot.open ||
      !sameToken ||
      selected !== this.snapshot.selected ||
      this.snapshot.entries.length !== entries.length;
    this.snapshot = { open: true, token, entries, gridCount, selected };
    if (changed) this.render();
    this.reposition();
  }

  private activate(index = this.snapshot.selected): boolean {
    const entry = this.snapshot.entries[index];
    const token = this.snapshot.token;
    if (!entry || !token) return false;
    const invocation = {
      kind: "slash" as const,
      token: { from: token.from, to: token.to },
    };
    this.close();
    return invokeInsert(this.view, entry.id, invocation);
  }

  private move(delta: number): void {
    const { entries, gridCount, selected } = this.snapshot;
    if (entries.length === 0) return;
    let next: number;
    if (gridCount > 0 && selected < gridCount) {
      next = selected + delta;
      // Down past the last grid row lands on the first Common row; horizontal
      // and upward moves stay inside the grid.
      if (delta === GRID_COLUMNS && next >= gridCount) next = gridCount;
      else next = Math.max(0, Math.min(gridCount - 1, next));
    } else {
      next = (selected + delta + entries.length) % entries.length;
    }
    this.snapshot = { ...this.snapshot, selected: next };
    this.markSelection();
  }

  private markSelection(): void {
    if (!this.root) return;
    const items =
      this.root.querySelectorAll<HTMLElement>("[data-insert-index]");
    for (const item of items) {
      const index = Number(item.dataset.insertIndex);
      const on = index === this.snapshot.selected;
      item.setAttribute("aria-selected", String(on));
      item.classList.toggle("is-selected", on);
      if (on) item.scrollIntoView({ block: "nearest" });
    }
  }

  private hover(index: number): void {
    if (this.snapshot.selected === index) return;
    this.snapshot = { ...this.snapshot, selected: index };
    this.markSelection();
  }

  private render(): void {
    const { entries, gridCount, selected } = this.snapshot;
    const menu = element("div", "basalt-insert-menu");
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", "Insert blocks");

    const scroll = element("div", "basalt-insert-scroll");
    if (gridCount > 0) {
      const basic = element("section", "basalt-insert-section");
      basic.appendChild(this.sectionTitle("Basic"));
      const cells = element("div", "basalt-insert-grid");
      for (let i = 0; i < gridCount; i++) {
        cells.appendChild(this.cell(entries[i]!, i, selected));
      }
      basic.appendChild(cells);
      scroll.appendChild(basic);

      const common = element("section", "basalt-insert-section");
      common.appendChild(this.sectionTitle("Common"));
      const rows = element("div", "basalt-insert-rows");
      for (let i = gridCount; i < entries.length; i++) {
        rows.appendChild(this.row(entries[i]!, i, selected));
      }
      common.appendChild(rows);
      scroll.appendChild(common);
    } else {
      const rows = element("div", "basalt-insert-rows");
      entries.forEach((entry, index) => {
        rows.appendChild(this.row(entry, index, selected));
      });
      scroll.appendChild(rows);
    }

    menu.appendChild(scroll);
    const footer = element("div", "basalt-insert-footer");
    footer.setAttribute("aria-hidden", "true");
    const closeLabel = element("span", "basalt-insert-footer-label");
    closeLabel.textContent = "Close menu";
    const kbd = element("kbd", "basalt-insert-kbd");
    kbd.textContent = "esc";
    footer.append(closeLabel, kbd);
    menu.appendChild(footer);

    if (this.root) this.root.replaceWith(menu);
    else this.view.dom.appendChild(menu);
    this.root = menu;
  }

  private sectionTitle(text: string): HTMLElement {
    const title = element("div", "basalt-insert-section-title");
    title.textContent = text;
    return title;
  }

  private cell(entry: InsertEntry, index: number, selected: number): HTMLElement {
    const cell = element("div", "basalt-insert-cell");
    cell.setAttribute("role", "option");
    cell.setAttribute("aria-label", entry.label);
    cell.setAttribute("aria-selected", String(index === selected));
    cell.dataset.insertIndex = String(index);
    if (index === selected) cell.classList.add("is-selected");
    const glyph = element("span", "basalt-insert-glyph");
    glyph.replaceChildren(
      createIconSvg(entry.icon, { size: 16, stroke: 2 }) ?? document.createDocumentFragment(),
    );
    cell.appendChild(glyph);
    cell.addEventListener("mousemove", () => this.hover(index));
    cell.addEventListener("mousedown", (event) => event.preventDefault());
    cell.addEventListener("click", () => this.activate(index));
    return cell;
  }

  private row(entry: InsertEntry, index: number, selected: number): HTMLElement {
    const row = element("div", "basalt-insert-row");
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(index === selected));
    row.dataset.insertIndex = String(index);
    if (index === selected) row.classList.add("is-selected");
    const glyph = element("span", "basalt-insert-glyph");
    glyph.replaceChildren(
      createIconSvg(entry.icon, { size: 16, stroke: 2 }) ?? document.createDocumentFragment(),
    );
    const label = element("span", "basalt-insert-label");
    label.textContent = entry.label;
    row.append(glyph, label);
    if (entry.hint) {
      const hint = element("span", "basalt-insert-hint");
      hint.textContent = entry.hint;
      row.appendChild(hint);
    }
    row.addEventListener("mousemove", () => this.hover(index));
    row.addEventListener("mousedown", (event) => event.preventDefault());
    row.addEventListener("click", () => this.activate(index));
    return row;
  }

  /** Key handling for the open menu; runs before the editor's keymaps. */
  handleKey(key: string): boolean {
    if (!this.snapshot.open) return false;
    const { gridCount, selected } = this.snapshot;
    const inGrid = gridCount > 0 && selected < gridCount;
    switch (key) {
      case "Escape": {
        const token = this.snapshot.token;
        if (token) {
          this.view.dispatch({ effects: setSlashLatchEffect.of(token.from) });
        }
        this.close();
        return true;
      }
      case "Enter":
      case "Tab":
        return this.activate();
      case "ArrowDown":
        this.move(inGrid ? GRID_COLUMNS : 1);
        return true;
      case "ArrowUp":
        this.move(inGrid ? -GRID_COLUMNS : -1);
        return true;
      case "ArrowRight":
        if (!inGrid) return false;
        this.move(1);
        return true;
      case "ArrowLeft":
        if (!inGrid) return false;
        this.move(-1);
        return true;
      default:
        return false;
    }
  }
}

export const insertMenuPlugin = ViewPlugin.define(
  (view) => new InsertMenuPlugin(view),
);

function menuKeymap(key: string) {
  return {
    key,
    run: (view: EditorView) => {
      const plugin = view.plugin(insertMenuPlugin) as InsertMenuPlugin | null;
      return plugin?.handleKey(key) ?? false;
    },
  };
}

/** Menu chrome in the app's menu language: the same surface, border, radius,
 *  padding, highlighted-row and type roles as the context menu, so the two
 *  never drift. */
const insertMenuTheme = EditorView.baseTheme({
  ".basalt-insert-menu": {
    position: "fixed",
    zIndex: "60",
    minWidth: "248px",
    maxWidth: "320px",
    padding: "6px",
    borderRadius: "var(--sat-radius-md)",
    border: "1px solid var(--sat-layout-border)",
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-primary)",
    boxShadow: "var(--sat-shadow-lg)",
    fontFamily: "var(--sat-font-sans, system-ui, sans-serif)",
    fontSize: "var(--sat-type-body)",
  },
  ".basalt-insert-scroll": {
    maxHeight: "min(60vh, 420px)",
    overflowY: "auto",
    overscrollBehavior: "contain",
  },
  ".basalt-insert-section-title": {
    padding: "4px 8px",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    color: "var(--sat-text-muted)",
  },
  ".basalt-insert-grid": {
    display: "grid",
    gridTemplateColumns: `repeat(${GRID_COLUMNS}, 36px)`,
    gap: "2px",
    padding: "0 2px 4px",
  },
  ".basalt-insert-cell": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "36px",
    height: "34px",
    borderRadius: "var(--sat-radius-sm)",
    color: "var(--sat-text-secondary)",
    cursor: "pointer",
  },
  ".basalt-insert-cell.is-selected": {
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-primary)",
  },
  ".basalt-insert-rows": {
    display: "flex",
    flexDirection: "column",
    gap: "1px",
  },
  ".basalt-insert-row": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "4px 8px",
    borderRadius: "var(--sat-radius-sm)",
    color: "var(--sat-text-primary)",
    cursor: "pointer",
  },
  ".basalt-insert-row.is-selected": {
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-primary)",
  },
  ".basalt-insert-glyph": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "16px",
    height: "16px",
    flex: "none",
    color: "inherit",
  },
  ".basalt-insert-glyph svg": {
    display: "block",
  },
  ".basalt-insert-label": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".basalt-insert-hint": {
    marginLeft: "auto",
    color: "var(--sat-text-muted)",
    fontFamily: "var(--sat-font-mono, monospace)",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
  },
  ".basalt-insert-footer": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: "4px",
    padding: "6px 8px 2px",
    borderTop: "1px solid var(--sat-layout-border)",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    color: "var(--sat-text-muted)",
  },
  ".basalt-insert-kbd": {
    padding: "1px 5px",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-sm)",
    fontFamily: "var(--sat-font-mono, monospace)",
    fontSize: "var(--sat-type-micro)",
  },
});

export const insertMenuExtension = [
  insertMenuPlugin,
  Prec.highest(
    keymap.of(
      ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Enter", "Tab", "Escape"].map(
        menuKeymap,
      ),
    ),
  ),
  insertMenuTheme,
];
