/**
 * Find & replace panel — the UI half of `@codemirror/search`.
 *
 * The search engine (query state, highlighting, replace commands) stays in
 * `@codemirror/search`; this module only replaces CM's stock panel chrome via
 * `SearchConfig.createPanel`. Explicitly NOT Chromium's `findInPage`: that
 * searches the rendered DOM (CM virtualizes the document) and cannot replace.
 *
 * `findModeField` owns replace-row visibility; Cmd+F opens find-only, Cmd+H
 * opens with the replace row revealed, the chevron toggles it.
 */
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import { EditorSelection } from "@codemirror/state";
import { EditorView, runScopeHandlers, type Panel, type ViewUpdate } from "@codemirror/view";
import { button, icon, input } from "./find-dom";
import { findModeField, setFindMode } from "./find-state";
import { FindTooltip } from "./find-tooltip";
import {
  firstMatchIndexFrom,
  indexOfMatch,
  scanMatches,
  type MatchRange,
  type MatchScan,
} from "./match-index";

export class FindPanel implements Panel {
  readonly dom: HTMLElement;

  private readonly searchInput: HTMLInputElement;
  private readonly replaceInput: HTMLInputElement | null;
  private readonly counter: HTMLSpanElement;
  private readonly prevButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;
  private readonly expandButton: HTMLButtonElement | null;
  private readonly replaceRow: HTMLElement | null;
  private readonly replaceButton: HTMLButtonElement | null;
  private readonly replaceAllButton: HTMLButtonElement | null;
  private readonly toggleButtons: Record<"caseSensitive" | "wholeWord" | "regexp", HTMLButtonElement>;
  private readonly tooltip = new FindTooltip();

  private query: SearchQuery;
  /** Last scanned search fields: replace-text edits must not rescan. */
  private scannedSearch: SearchFields;
  private matches: MatchRange[] = [];
  private truncated = false;
  private scan: MatchScan | undefined;
  private scanToken = 0;
  private scanning = false;
  /** Set while a scan that should move the selection to its first match runs. */
  private pendingSelectFirst = false;
  /** CM forbids dispatching a selection while it is applying an update. */
  private inUpdate = false;
  private caseSensitive = false;
  private wholeWord = false;
  private regexp = false;
  /** Caret position when the panel opened: typing a query keeps this origin. */
  private readonly origin: number;
  private recountTimer: number | undefined;

  constructor(private readonly view: EditorView) {
    const state = view.state;
    this.query = getSearchQuery(state);
    this.scannedSearch = searchFieldsOf(this.query);
    this.caseSensitive = this.query.caseSensitive;
    this.wholeWord = this.query.wholeWord;
    this.regexp = this.query.regexp;
    this.origin = state.selection.main.from;

    this.dom = document.createElement("div");
    this.dom.className = "basalt-find";
    this.dom.setAttribute("role", "search");
    this.dom.setAttribute("aria-label", "Find in note");

    const main = document.createElement("div");
    main.className = "basalt-find-main";

    const searchIcon = document.createElement("span");
    searchIcon.className = "basalt-find-icon";
    searchIcon.append(icon("search"));

    this.searchInput = input("basalt-find-input", "Find", "Find");
    this.searchInput.setAttribute("main-field", "true");
    this.searchInput.value = this.query.search;

    this.counter = document.createElement("span");
    this.counter.className = "basalt-find-counter";
    this.counter.setAttribute("aria-live", "polite");

    const nav = document.createElement("div");
    nav.className = "basalt-find-nav";
    this.prevButton = button("basalt-find-nav-button", "Previous match", icon("up"));
    this.nextButton = button("basalt-find-nav-button", "Next match", icon("down"));
    nav.append(this.prevButton, this.nextButton);

    const toggles = document.createElement("div");
    toggles.className = "basalt-find-toggles";
    this.toggleButtons = {
      caseSensitive: button("basalt-find-toggle", "Match case", "Aa"),
      wholeWord: button("basalt-find-toggle", "Whole word", "ab"),
      regexp: button("basalt-find-toggle", "Regular expression", ".*"),
    };
    for (const [key, toggle] of Object.entries(this.toggleButtons)) {
      toggle.setAttribute("aria-pressed", String(this[key as keyof typeof this.toggleButtons]));
      toggle.dataset.toggle = key;
      toggles.append(toggle);
    }

    this.expandButton = state.readOnly
      ? null
      : button("basalt-find-expand", "Show replace", icon("down"));
    const closeButton = button("basalt-find-close", "Close find", icon("close"));

    main.append(searchIcon, this.searchInput, this.counter, nav, toggles);
    if (this.expandButton) main.append(this.expandButton);
    main.append(closeButton);

    if (state.readOnly) {
      this.replaceInput = null;
      this.replaceRow = null;
      this.replaceButton = null;
      this.replaceAllButton = null;
    } else {
      this.replaceRow = document.createElement("div");
      this.replaceRow.className = "basalt-find-replace";
      this.replaceRow.hidden = true;

      const replaceInput = input("basalt-find-input", "Replace with…", "Replace with");
      replaceInput.name = "replace";
      replaceInput.value = this.query.replace;
      this.replaceInput = replaceInput;

      this.replaceButton = button("basalt-find-action", "Replace current match", "Replace");
      this.replaceAllButton = button(
        "basalt-find-action basalt-find-action-primary",
        "Replace all matches",
        "Replace all",
      );
      this.replaceRow.append(replaceInput, this.replaceButton, this.replaceAllButton);
    }

    this.dom.append(main);
    if (this.replaceRow) this.dom.append(this.replaceRow);

    this.bindEvents();
    this.startScan();
  }

  get top(): boolean {
    return true;
  }

  mount(): void {
    this.setReplaceOpen(this.view.state.field(findModeField, false) === "replace", false);
    if (this.replaceRow && !this.replaceRow.hidden) {
      this.replaceInput?.focus();
      this.replaceInput?.select();
    } else {
      this.searchInput.select();
    }
  }

  update(update: ViewUpdate): void {
    this.inUpdate = true;
    try {
      for (const tr of update.transactions) {
        for (const effect of tr.effects) {
          if (effect.is(setSearchQuery)) {
            this.query = effect.value;
            this.syncFromQuery();
            const fields = searchFieldsOf(this.query);
            if (!sameSearchFields(fields, this.scannedSearch)) {
              this.scannedSearch = fields;
              this.startScan();
            }
          } else if (effect.is(setFindMode) && this.replaceRow) {
            this.setReplaceOpen(effect.value === "replace", effect.value === "replace");
          }
        }
      }

      if (update.docChanged) {
        // A doc edit invalidates both the scan and any pending auto-jump; the
        // caret belongs to the user now.
        this.pendingSelectFirst = false;
        this.scan?.cancel();
        this.scheduleRecount();
      } else if (update.selectionSet) {
        this.renderCounter();
      }
    } finally {
      this.inUpdate = false;
    }
  }

  destroy(): void {
    window.clearTimeout(this.recountTimer);
    this.recountTimer = undefined;
    this.scan?.cancel();
    this.scan = undefined;
    this.tooltip.destroy();
  }

  private bindEvents(): void {
    this.dom.addEventListener("keydown", (event) => this.onKeyDown(event));
    this.dom.addEventListener("pointerover", (event) => {
      const target = (event.target as Element | null)?.closest?.("[data-tooltip]");
      if (target instanceof HTMLElement) this.tooltip.show(target);
    });
    this.dom.addEventListener("pointerout", (event) => {
      const target = (event.target as Element | null)?.closest?.("[data-tooltip]");
      const next = event.relatedTarget as Node | null;
      if (target && !(next && target.contains(next))) this.tooltip.hide();
    });
    this.dom.addEventListener("focusin", (event) => {
      const target = (event.target as Element | null)?.closest?.("[data-tooltip]");
      if (target instanceof HTMLElement) this.tooltip.show(target);
    });
    this.dom.addEventListener("focusout", () => this.tooltip.hide());
    // Buttons must not steal focus from the inputs: Enter keeps working after
    // a click, and the editor selection driving replace stays intact.
    this.dom.addEventListener("mousedown", (event) => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    });

    this.searchInput.addEventListener("input", (event) => {
      if ((event as InputEvent).isComposing) return;
      this.commitQuery(true);
    });
    this.replaceInput?.addEventListener("input", (event) => {
      if ((event as InputEvent).isComposing) return;
      this.commitQuery(false);
    });

    this.prevButton.addEventListener("click", () => {
      this.commitQuery(false);
      findPrevious(this.view);
      this.renderCounter();
    });
    this.nextButton.addEventListener("click", () => {
      this.commitQuery(false);
      findNext(this.view);
      this.renderCounter();
    });

    for (const [key, toggle] of Object.entries(this.toggleButtons)) {
      toggle.addEventListener("click", () => {
        const field = key as "caseSensitive" | "wholeWord" | "regexp";
        this[field] = !this[field];
        toggle.setAttribute("aria-pressed", String(this[field]));
        this.commitQuery(true);
      });
    }

    this.expandButton?.addEventListener("click", () => {
      const open = this.replaceRow ? !this.replaceRow.hidden : false;
      this.setReplaceOpen(open, open);
    });

    this.dom.querySelector(".basalt-find-close")?.addEventListener("click", () => {
      closeSearchPanel(this.view);
      this.view.focus();
    });

    this.replaceButton?.addEventListener("click", () => {
      this.commitQuery(false);
      replaceNext(this.view);
      this.startScan();
    });
    this.replaceAllButton?.addEventListener("click", () => {
      this.commitQuery(false);
      replaceAll(this.view);
      this.startScan();
    });
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing) return;

    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();

    if (event.key === "Escape") {
      event.preventDefault();
      closeSearchPanel(this.view);
      this.view.focus();
      return;
    }

    // Cmd+F with the panel focused re-selects the query (browser convention);
    // the app-level binding is skipped while an input has focus.
    if (mod && key === "f") {
      event.preventDefault();
      this.searchInput.focus();
      this.searchInput.select();
      return;
    }
    if (mod && key === "h") {
      event.preventDefault();
      this.setReplaceOpen(true, true);
      return;
    }

    if (event.key === "Enter") {
      if (event.target === this.replaceInput) {
        event.preventDefault();
        this.commitQuery(false);
        if (mod && event.altKey) replaceAll(this.view);
        else replaceNext(this.view);
        this.startScan();
        return;
      }
      if (event.target === this.searchInput) {
        event.preventDefault();
        this.commitQuery(false);
        if (event.shiftKey) findPrevious(this.view);
        else findNext(this.view);
        this.renderCounter();
        return;
      }
    }

    // F3 / Mod-G / Escape scoped bindings from `searchKeymap`.
    if (runScopeHandlers(this.view, event, "search-panel")) {
      event.preventDefault();
      this.renderCounter();
    }
  }

  /** Push the input values into CM's search state. */
  private commitQuery(selectFirst: boolean): void {
    const current = getSearchQuery(this.view.state);
    const next = new SearchQuery({
      search: this.searchInput.value,
      replace: this.replaceInput?.value ?? current.replace,
      caseSensitive: this.caseSensitive,
      wholeWord: this.wholeWord,
      regexp: this.regexp,
      literal: current.literal,
    });

    if (!next.eq(current)) {
      const searchChanged =
        next.search !== current.search ||
        next.caseSensitive !== current.caseSensitive ||
        next.wholeWord !== current.wholeWord ||
        next.regexp !== current.regexp;
      if (searchChanged) {
        this.pendingSelectFirst = selectFirst && next.valid && next.search.length > 0;
      }
      this.view.dispatch({ effects: setSearchQuery.of(next) });
    } else if (selectFirst && next.valid && next.search.length > 0) {
      this.selectFirstMatch();
    }
  }

  /**
   * Select the first match at or after the panel's opening caret, wrapping.
   * Runs on query edits only — typing in the note keeps the user's selection.
   */
  private selectFirstMatch(): void {
    if (this.matches.length === 0) return;
    const match = this.matches[firstMatchIndexFrom(this.matches, this.origin)];
    if (!match) return;
    const { from, to } = this.view.state.selection.main;
    if (from === match.from && to === match.to) return;

    this.view.dispatch({
      selection: EditorSelection.single(match.from, match.to),
      scrollIntoView: true,
      userEvent: "select.search",
    });
  }

  private setReplaceOpen(open: boolean, focusReplace: boolean): void {
    if (!this.replaceRow || !this.expandButton) return;
    this.replaceRow.hidden = !open;
    this.expandButton.setAttribute("aria-expanded", String(open));
    const label = open ? "Hide replace" : "Show replace";
    this.expandButton.dataset.tooltip = label;
    this.expandButton.setAttribute("aria-label", label);

    if (open && focusReplace) {
      this.replaceInput?.focus();
      this.replaceInput?.select();
    } else if (!open) {
      this.searchInput.focus();
      this.searchInput.select();
    }
  }

  private syncFromQuery(): void {
    if (this.searchInput.value !== this.query.search) {
      this.searchInput.value = this.query.search;
    }
    if (this.replaceInput && this.replaceInput.value !== this.query.replace) {
      this.replaceInput.value = this.query.replace;
    }
    this.caseSensitive = this.query.caseSensitive;
    this.wholeWord = this.query.wholeWord;
    this.regexp = this.query.regexp;
    this.toggleButtons.caseSensitive.setAttribute("aria-pressed", String(this.caseSensitive));
    this.toggleButtons.wholeWord.setAttribute("aria-pressed", String(this.wholeWord));
    this.toggleButtons.regexp.setAttribute("aria-pressed", String(this.regexp));
  }

  private scheduleRecount(): void {
    window.clearTimeout(this.recountTimer);
    this.recountTimer = window.setTimeout(() => {
      this.recountTimer = undefined;
      this.startScan();
    }, 80);
  }

  /** Cancels the in-flight scan and starts a fresh one for this state. */
  private startScan(): void {
    this.scan?.cancel();
    const token = ++this.scanToken;
    this.scanning = true;
    this.renderCounter();

    this.scan = scanMatches(this.view.state, this.query, {
      onMatches: (index) => {
        if (token !== this.scanToken) return;
        this.scanning = false;
        this.matches = index.ranges;
        this.truncated = index.truncated;
        this.updateMatchControls();
        this.renderCounter();
        if (this.pendingSelectFirst) {
          if (this.inUpdate) {
            // Dispatching inside `update()` is illegal; run after the current
            // dispatch unwinds.
            queueMicrotask(() => {
              if (token !== this.scanToken || !this.pendingSelectFirst) return;
              this.pendingSelectFirst = false;
              this.selectFirstMatch();
            });
          } else {
            this.pendingSelectFirst = false;
            this.selectFirstMatch();
          }
        }
      },
    });
  }

  private updateMatchControls(): void {
    const hasMatches = this.matches.length > 0;
    this.prevButton.disabled = !hasMatches;
    this.nextButton.disabled = !hasMatches;
    if (this.replaceButton) this.replaceButton.disabled = !hasMatches;
    if (this.replaceAllButton) this.replaceAllButton.disabled = !hasMatches;
  }

  private renderCounter(): void {
    const total = this.matches.length;
    let text = "";

    if (this.scanning) {
      text = "…";
      this.counter.classList.remove("is-empty");
    } else if (!this.query.search) {
      this.counter.classList.remove("is-empty");
    } else if (!this.query.valid) {
      text = "Invalid pattern";
      this.counter.classList.add("is-empty");
    } else if (total === 0) {
      text = "No results";
      this.counter.classList.add("is-empty");
    } else {
      this.counter.classList.remove("is-empty");
      const selection = this.view.state.selection.main;
      const active = indexOfMatch(this.matches, selection.from, selection.to);
      const suffix = this.truncated ? "+" : "";
      text = active >= 0 ? `${active + 1} / ${total}${suffix}` : `${total}${suffix}`;
    }

    if (this.counter.textContent !== text) this.counter.textContent = text;
  }
}

interface SearchFields {
  search: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
}

function searchFieldsOf(query: SearchQuery): SearchFields {
  return {
    search: query.search,
    caseSensitive: query.caseSensitive,
    wholeWord: query.wholeWord,
    regexp: query.regexp,
  };
}

function sameSearchFields(a: SearchFields, b: SearchFields): boolean {
  return (
    a.search === b.search &&
    a.caseSensitive === b.caseSensitive &&
    a.wholeWord === b.wholeWord &&
    a.regexp === b.regexp
  );
}

export function createFindPanel(view: EditorView): Panel {
  return new FindPanel(view);
}
