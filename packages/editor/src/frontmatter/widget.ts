import type {
  FrontmatterEditFn,
  FrontmatterEntry,
  FrontmatterFetch,
  FrontmatterModel,
  FrontmatterValue,
} from "../types";
import { createIconSvg } from "@workspace/ui/components/icons";
import { createFrontmatterIcon } from "./icons";
import { coerce, displayValue, hasType, inferValue } from "./value-utils";
import { isNullValue } from "./utils";
import {
  internalBlockCapabilities,
  type BlockUi,
} from "../block-widgets/registry";

let nextSuggestionsAnchor = 0;

/** Render `text`, tinting the first query match like the editor completion. */
function appendMatchedSuggestion(
  el: HTMLElement,
  text: string,
  query: string,
): void {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) {
    el.textContent = text;
    return;
  }
  if (at > 0) el.append(document.createTextNode(text.slice(0, at)));
  const match = document.createElement("span");
  match.className = "cm-fm-suggestion-match";
  match.textContent = text.slice(at, at + query.length);
  el.append(match, document.createTextNode(text.slice(at + query.length)));
}

interface FrontmatterPanelDeps {
  edit?: FrontmatterEditFn;
  fetch?: FrontmatterFetch;
  isCollapsed?: () => boolean;
  setCollapsed?: (collapsed: boolean) => void;
}

/**
 * Inline live frontmatter editor. Replaces the YAML frontmatter block in the
 * editor canvas (a CodeMirror replacement decoration) without altering the
 * document — surgical span edits stay valid (ADR-015 rule 4). Edits dispatch
 * through the injected `edit` callback; the model re-parses and the widget
 * re-renders.
 */
class FrontmatterPanel {
  private readonly capabilities;

  constructor(
    readonly model: FrontmatterModel,
    readonly deps: FrontmatterPanelDeps,
    ui: BlockUi<unknown>,
  ) {
    this.capabilities = internalBlockCapabilities(ui);
  }

  /** Dispatch a surgical span edit through the owning view. */
  private editWith(
    key: string,
    value?: FrontmatterValue,
    newKey?: string,
  ): void {
    this.deps.edit?.(this.capabilities, key, value, newKey);
  }

  element(): HTMLElement {
    const root = document.createElement("div");
    root.className = "cm-frontmatter-properties";

    const header = document.createElement("div");
    header.className = "cm-frontmatter-properties-header";
    header.tabIndex = 0;
    header.setAttribute("role", "button");
    header.setAttribute(
      "aria-expanded",
      String(!(this.deps.isCollapsed?.() ?? false)),
    );

    const chevron = document.createElement("span");
    chevron.className = "cm-fm-collapse-icon";
    chevron.replaceChildren(
      createIconSvg("chevron-down", { size: 14, stroke: 2 }) ??
        document.createDocumentFragment(),
    );

    const title = document.createElement("span");
    title.className = "cm-frontmatter-properties-title";
    title.textContent = "Properties";

    const setCollapsed = (collapsed: boolean, persist = true) => {
      root.classList.toggle("is-collapsed", collapsed);
      header.setAttribute("aria-expanded", String(!collapsed));
      if (persist) this.deps.setCollapsed?.(collapsed);
    };
    setCollapsed(this.deps.isCollapsed?.() ?? false, false);

    header.append(chevron, title);
    header.addEventListener("click", () => {
      setCollapsed(!root.classList.contains("is-collapsed"));
    });
    header.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setCollapsed(!root.classList.contains("is-collapsed"));
    });
    root.appendChild(header);

    const rows = document.createElement("div");
    rows.className = "cm-frontmatter-properties-rows";
    for (const entry of this.model.entries) {
      rows.appendChild(this.renderEntry(entry));
    }
    root.appendChild(rows);
    root.appendChild(this.renderAddRow());

    // Keep property navigation inside the widget. Native Tab/Shift+Tab still
    // follows DOM order, while arrows provide the same row-to-row movement as
    // Obsidian without taking control away from text inputs.
    root.addEventListener("keydown", (event) => {
      const e = event as KeyboardEvent;
      const target = e.target as HTMLElement | null;
      if (!target?.matches(".cm-fm-key, .cm-fm-value")) return;
      if (e.key === "Escape") {
        target.blur();
        e.preventDefault();
        return;
      }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const fields = Array.from(
        root.querySelectorAll<HTMLElement>(".cm-fm-key, .cm-fm-value"),
      );
      const index = fields.indexOf(target);
      const next = fields[index + (e.key === "ArrowDown" ? 1 : -1)];
      if (next) {
        next.focus();
        next.scrollIntoView({ block: "nearest" });
        e.preventDefault();
      } else if (e.key === "ArrowUp" && index === 0) {
        const title = root
          .closest(".cm-scroller")
          ?.querySelector<HTMLElement>("[data-basalt-inline-title]");
        if (title) {
          title.focus();
          e.preventDefault();
        }
      }
    });
    return root;
  }

  private diagnosticFor(entry: FrontmatterEntry): string | null {
    for (const d of this.model.diagnostics) {
      const lo = entry.keySpan.start;
      const hi = entry.valueSpan.end;
      if (d.span.start >= lo && d.span.end <= hi) return d.message;
    }
    return null;
  }

  private renderEntry(entry: FrontmatterEntry): HTMLElement {
    const row = document.createElement("div");
    row.className = "cm-fm-row";

    const err = this.diagnosticFor(entry);
    if (err) {
      row.classList.add("cm-fm-error");
      row.title = err;
    }

    const icon = createFrontmatterIcon(entry);

    const keyInput = document.createElement("input");
    keyInput.className = "cm-fm-key";
    keyInput.setAttribute("aria-label", "Property key");
    keyInput.value = entry.key;
    const commitKey = () => {
      const nk = keyInput.value.trim();
      if (nk && nk !== entry.key) this.editWith(entry.key, entry.value, nk);
    };
    keyInput.addEventListener("blur", commitKey);
    keyInput.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") keyInput.blur();
    });

    const valueEl = this.renderValue(entry);

    row.append(icon, keyInput, valueEl);
    return row;
  }

  private renderValue(entry: FrontmatterEntry): HTMLElement {
    const v = entry.value;
    if (hasType(v, "checkbox")) {
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "cm-fm-value cm-fm-checkbox";
      cb.checked = v.value;
      cb.addEventListener("change", () =>
        this.editWith(entry.key, { type: "checkbox", value: cb.checked }),
      );
      return cb;
    }
    if (
      (entry.key === "tags" || entry.key === "aliases") &&
      hasType(v, "text")
    ) {
      const items = v.value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .map(inferValue);
      return this.renderList(entry.key, items);
    }
    if (hasType(v, "list")) {
      return this.renderList(entry.key, v.items);
    }
    const input = document.createElement("input");
    const date = hasType(v, "date");
    const dateTime = hasType(v, "datetime");
    input.type = date ? "date" : dateTime ? "datetime-local" : "text";
    input.className = "cm-fm-value";
    input.setAttribute("aria-label", "Property value");
    input.value = dateTime ? displayValue(v).slice(0, 16) : displayValue(v);
    if (isNullValue(v)) {
      input.classList.add("cm-fm-empty");
      input.placeholder = "Empty";
    }
    const commit = () =>
      this.editWith(entry.key, coerce(input.value, entry.value));
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") input.blur();
    });
    return input;
  }

  private renderList(key: string, items: FrontmatterValue[]): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-fm-list";

    for (const item of items) {
      const chip = document.createElement("span");
      chip.className = "cm-fm-chip";
      chip.textContent = displayValue(item);
      const x = document.createElement("button");
      x.className = "cm-fm-chip-x";
      x.type = "button";
      x.textContent = "✕";
      x.addEventListener("click", () => {
        const next = items.filter((it) => it !== item);
        this.editWith(key, { type: "list", items: next });
      });
      chip.appendChild(x);
      wrap.appendChild(chip);
    }

    const add = document.createElement("input");
    add.type = "text";
    add.className = "cm-fm-value cm-fm-list-add";
    add.placeholder = "add…";
    add.setAttribute("aria-label", "Add value");

    // Vault autocomplete for Obsidian's tag/alias fields.
    if (key === "tags" || key === "aliases") {
      add.setAttribute("role", "combobox");
      add.setAttribute("aria-autocomplete", "list");
      const suggestions = document.createElement("div");
      suggestions.className = "cm-fm-suggestions";
      // A manual popover renders the list in the browser top layer, outside
      // the Properties widget's containment stacking context and later block
      // widgets' paint order. Anchor positioning tracks the editor scroll.
      suggestions.setAttribute("popover", "manual");
      suggestions.hidden = true;
      const anchorName = `--cm-fm-suggestions-${++nextSuggestionsAnchor}`;
      wrap.style.setProperty("anchor-name", anchorName);
      suggestions.style.setProperty("position-anchor", anchorName);
      let shown = false;
      let popoverOpen = false;
      const showSuggestions = () => {
        if (shown) return;
        shown = true;
        suggestions.hidden = false;
        if (
          suggestions.isConnected &&
          typeof suggestions.showPopover === "function"
        ) {
          suggestions.showPopover();
          popoverOpen = true;
        }
      };
      const hideSuggestions = () => {
        if (!shown) return;
        shown = false;
        if (popoverOpen) {
          popoverOpen = false;
          suggestions.hidePopover();
        }
        suggestions.hidden = true;
      };
      // Autocomplete is a host call (a vault `invoke` per keystroke), so it
      // is debounced and generation-guarded: a slow early response must not
      // overwrite the list for what the user has since typed.
      let gen = 0;
      let debounce: number | undefined;
      const populate = async () => {
        const mine = ++gen;
        const prefix = add.value.trim().replace(/^#/, "");
        const tags =
          key === "tags"
            ? await this.deps.fetch?.onFetchTags?.(prefix)
            : undefined;
        const links =
          key === "aliases"
            ? await this.deps.fetch?.onFetchLinks?.(add.value)
            : undefined;
        if (mine !== gen) return; // superseded by a newer keystroke
        const opts: string[] =
          key === "tags" ? (tags ?? []) : (links ?? []).map((l) => l.name);
        const present = new Set(items.map(displayValue));
        const query = add.value.trim().replace(/^#/, "");
        suggestions.replaceChildren(
          ...opts
            .filter((o) => !present.has(o))
            .map((o) => {
              const option = document.createElement("button");
              option.type = "button";
              option.className = "cm-fm-suggestion";
              appendMatchedSuggestion(option, o, query);
              option.addEventListener("mousedown", (event) =>
                event.preventDefault(),
              );
              option.addEventListener("click", () => {
                add.value = o;
                add.focus();
                hideSuggestions();
              });
              return option;
            }),
        );
        if (suggestions.childElementCount === 0) hideSuggestions();
        else showSuggestions();
      };
      add.addEventListener("focus", populate);
      add.addEventListener("input", () => {
        window.clearTimeout(debounce);
        debounce = window.setTimeout(populate, 120);
      });
      add.addEventListener("blur", () => {
        window.clearTimeout(debounce);
        gen++; // drop an in-flight fetch for a field being left
        window.setTimeout(hideSuggestions, 120);
      });
      wrap.appendChild(suggestions);
    }

    add.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") {
        const val = add.value.trim();
        if (val) {
          this.editWith(key, {
            type: "list",
            items: [...items, inferValue(val)],
          });
          add.value = "";
        }
      }
    });
    wrap.appendChild(add);
    return wrap;
  }

  private renderAddRow(): HTMLElement {
    const row = document.createElement("div");
    row.className = "cm-fm-row cm-fm-add";

    const action = document.createElement("button");
    action.type = "button";
    action.className = "cm-fm-add-action";
    action.textContent = "+ Add property";

    const keyInput = document.createElement("input");
    keyInput.className = "cm-fm-key";
    keyInput.placeholder = "property";
    keyInput.setAttribute("aria-label", "New property key");

    const valInput = document.createElement("input");
    valInput.className = "cm-fm-value";
    valInput.placeholder = "value";
    valInput.setAttribute("aria-label", "New property value");

    const editor = document.createElement("div");
    editor.className = "cm-fm-add-editor";
    editor.append(keyInput, valInput);
    editor.hidden = true;

    const add = () => {
      const k = keyInput.value.trim();
      const raw = valInput.value;
      if (k) {
        this.editWith(
          k,
          raw.trim() === "" ? { type: "null" } : inferValue(raw),
        );
        keyInput.value = "";
        valInput.value = "";
      }
    };
    keyInput.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") valInput.focus();
    });
    valInput.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key === "Enter") add();
    });

    action.addEventListener("click", () => {
      action.hidden = true;
      editor.hidden = false;
      keyInput.focus();
    });

    row.append(action, editor);
    return row;
  }
}

/** Build the Properties panel DOM for a parsed model. The kernel owns the
 *  widget lifecycle; this only produces the element. */
export function mountFrontmatter(
  model: FrontmatterModel,
  deps: FrontmatterPanelDeps,
  ui: BlockUi<unknown>,
): HTMLElement {
  return new FrontmatterPanel(model, deps, ui).element();
}
