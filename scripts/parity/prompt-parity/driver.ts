/**
 * DOM + agent-layer helpers shared by prompt-parity states. State setup uses
 * the same public controls a user drives (agent actions for opens/queries,
 * native input events, key events and CDP pointer moves) so the harness runs
 * identically against the React baseline and the vanilla implementation.
 */
import { setTimeout as delay } from "node:timers/promises";
import type { Cdp } from "../../agent/cdp";
import type { Session } from "../../agent/session";

export interface SurfaceSelectors {
  selector: string;
  inputSelector: string;
  listSelector: string;
}

export const PALETTE: SurfaceSelectors = {
  selector: "[data-palette]",
  inputSelector: 'input[aria-controls="command-palette-results"]',
  listSelector: "#command-palette-results",
};

export const SWITCHER: SurfaceSelectors = {
  selector: "[data-palette]",
  inputSelector: 'input[aria-controls="quick-switcher-results"]',
  listSelector: "#quick-switcher-results",
};

export const TEMPLATE_PICKER: SurfaceSelectors = {
  selector: "[data-palette]",
  inputSelector: 'input[aria-controls="template-picker-results"]',
  listSelector: "#template-picker-results",
};

export const CANVAS_NOTE_PICKER: SurfaceSelectors = {
  selector: "[data-palette]",
  inputSelector: 'input[aria-controls="canvas-note-picker-results"]',
  listSelector: "#canvas-note-picker-results",
};

export const CANVAS_ASSET_PICKER: SurfaceSelectors = {
  selector: "[data-palette]",
  inputSelector: 'input[aria-controls="canvas-asset-picker-results"]',
  listSelector: "#canvas-asset-picker-results",
};

export const SEARCH_MODAL: SurfaceSelectors = {
  selector: "[data-search-dialog]",
  inputSelector: 'input[aria-controls="search-result-list"]',
  listSelector: "#search-result-list",
};

export interface SelectedRow {
  id: string;
  text: string;
  pinned: boolean;
  pinTogglePressed: boolean | null;
}

export interface PinToggleState {
  label: string;
  pressed: boolean;
}

export interface SegmentedItemState {
  text: string;
  checked: boolean;
  role: string | null;
}

export interface SegmentedState {
  label: string;
  role: string | null;
  text: string;
  items: SegmentedItemState[];
}

export interface DomSnapshot {
  dialogPresent: boolean;
  dialogVisible: boolean;
  dialogRect: { x: number; y: number; width: number; height: number } | null;
  dialogText: string;
  inputPresent: boolean;
  inputFocused: boolean;
  inputValue: string;
  inputPlaceholder: string;
  activeDescendant: string | null;
  listboxPresent: boolean;
  listboxId: string | null;
  listAriaLabel: string | null;
  listActiveDescendant: string | null;
  rowCount: number;
  visibleRowIds: string[];
  selectedIndex: number | null;
  selectedRow: SelectedRow | null;
  selectedRowHeight: number | null;
  scrollTop: number;
  scrollHeight: number | null;
  clientHeight: number | null;
  loading: boolean;
  highlightedCount: number;
  pinToggles: PinToggleState[];
  createRow: {
    id: string;
    text: string;
    selected: boolean;
    disabled: boolean;
  } | null;
  segmented: SegmentedState | null;
  viewport: { width: number; height: number; dpr: number };
  theme: string | null;
  reducedMotion: boolean;
}

export interface SeedResult {
  tabs: string[];
}

function parseIndex(option: Element): number | null {
  const id = option.id;
  const match =
    /-item-(\d+)$/.exec(id) ??
    /^search-result-(\d+)$/.exec(id) ??
    /-result-(\d+)$/.exec(id);
  if (match) return Number(match[1]);
  if (id.endsWith("-create")) return 0;
  const wrapper = option.closest("[data-index]");
  if (wrapper) {
    const value = wrapper.getAttribute("data-index");
    if (value !== null) return Number(value);
  }
  const own = option.getAttribute("data-index");
  if (own !== null) return Number(own);
  return null;
}

function attrPressed(element: Element): boolean {
  const aria = element.getAttribute("aria-pressed");
  if (aria === "true") return true;
  const data = element.getAttribute("data-pressed");
  return data !== null && data !== "false";
}

const READ_DOM_SCRIPT = `((s) => {
  const dialog = document.querySelector(s.selector);
  const input = document.querySelector(s.inputSelector);
  const list = document.querySelector(s.listSelector);
  const options = list ? Array.from(list.querySelectorAll('[role="option"]')) : [];
  const parseIndex = ${parseIndex.toString()};
  const attrPressed = ${attrPressed.toString()};
  const selected = options.find((option) => option.getAttribute("aria-selected") === "true") ?? null;
  const pinToggles = dialog
    ? Array.from(dialog.querySelectorAll('[aria-label^="Pin "]')).map((el) => ({
        label: el.getAttribute("aria-label") || "",
        pressed: attrPressed(el),
      }))
    : [];
  const toggleFor = (option) => {
    if (!option) return null;
    const toggle = option.querySelector('[aria-label^="Pin "]');
    return toggle ? attrPressed(toggle) : null;
  };
  const createEl = list && list.querySelector('[id$="-create"]');
  const segment = dialog ? dialog.querySelector('[aria-label="File kind"]') : null;
  const segmented = segment
    ? {
        label: segment.getAttribute("aria-label") || "",
        role: segment.getAttribute("role"),
        text: (segment.textContent || "").trim(),
        items: Array.from(segment.querySelectorAll('button, [role="radio"]')).map((el) => ({
          text: (el.textContent || "").trim(),
          checked:
            el.getAttribute("aria-checked") === "true" ||
            el.getAttribute("data-checked") !== null ||
            el.getAttribute("data-state") === "checked",
          role: el.getAttribute("role"),
        })),
      }
    : null;
  const rect = dialog ? dialog.getBoundingClientRect() : null;
  const media = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false;
  const result = {
    dialogPresent: Boolean(dialog),
    dialogVisible: Boolean(rect && rect.width > 0 && rect.height > 0),
    dialogRect: rect
      ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      : null,
    dialogText: dialog ? (dialog.textContent || "") : "",
    inputPresent: Boolean(input),
    inputFocused: Boolean(input && document.activeElement === input),
    inputValue: input ? input.value : "",
    inputPlaceholder: input ? input.getAttribute("placeholder") || "" : "",
    activeDescendant: input ? input.getAttribute("aria-activedescendant") : null,
    listboxPresent: Boolean(list),
    listboxId: list ? list.id : null,
    listAriaLabel: list ? list.getAttribute("aria-label") : null,
    listActiveDescendant: list ? list.getAttribute("aria-activedescendant") : null,
    rowCount: options.length,
    visibleRowIds: options.map((option) => option.id),
    selectedIndex: selected ? parseIndex(selected) : null,
    selectedRow: selected
      ? {
          id: selected.id,
          text: (selected.textContent || "").trim().slice(0, 240),
          pinned: selected.getAttribute("data-pinned") === "true",
          pinTogglePressed: toggleFor(selected),
        }
      : null,
    selectedRowHeight: selected ? Math.round(selected.getBoundingClientRect().height * 10) / 10 : null,
    scrollTop: list ? Math.round(list.scrollTop * 100) / 100 : 0,
    scrollHeight: list ? list.scrollHeight : null,
    clientHeight: list ? list.clientHeight : null,
    loading: Boolean(dialog && dialog.querySelector(".animate-spin")),
    highlightedCount: dialog ? dialog.querySelectorAll(".sat-match").length : 0,
    pinToggles,
    createRow: createEl
      ? {
          id: createEl.id,
          text: (createEl.textContent || "").trim(),
          selected: createEl.getAttribute("aria-selected") === "true",
          disabled: Boolean(createEl.disabled) || createEl.getAttribute("aria-disabled") === "true",
        }
      : null,
    segmented,
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
    theme: document.documentElement.getAttribute("data-theme"),
    reducedMotion: media,
  };
  return JSON.stringify(result);
})`;

export class PromptDriver {
  currentTheme: string | null = null;
  pointer: { x: number; y: number } | null = null;

  constructor(
    readonly api: Session,
    readonly cdp: Cdp,
  ) {}

  async sleep(ms: number): Promise<void> {
    await delay(ms);
  }

  async evalJson<T>(expression: string): Promise<T> {
    const json = await this.cdp.evaluate<string>(`JSON.stringify(${expression})`);
    return JSON.parse(json) as T;
  }

  async evalValue<T>(expression: string): Promise<T> {
    return this.cdp.evaluate<T>(expression);
  }

  async waitFor(
    label: string,
    probe: () => Promise<boolean>,
    timeoutMs = 6_000,
    intervalMs = 50,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastError: unknown = null;
    for (;;) {
      try {
        if (await probe()) return;
      } catch (error) {
        lastError = error;
      }
      if (Date.now() >= deadline) {
        const suffix =
          lastError instanceof Error ? ` (last error: ${lastError.message})` : "";
        throw new Error(`${label}: condition not met within ${timeoutMs}ms${suffix}`);
      }
      await this.sleep(intervalMs);
    }
  }

  async twoFrames(): Promise<void> {
    await this.cdp
      .evaluate(
        "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
        { awaitPromise: true, returnByValue: true },
      )
      .catch(() => undefined);
  }

  async readDom(surface: SurfaceSelectors): Promise<DomSnapshot> {
    const s = {
      selector: surface.selector,
      inputSelector: surface.inputSelector,
      listSelector: surface.listSelector,
    };
    const json = await this.cdp.evaluate<string>(
      `${READ_DOM_SCRIPT}(${JSON.stringify(s)})`,
    );
    return JSON.parse(json) as DomSnapshot;
  }

  async injectCaptureStyle(calibrationCss: string | null): Promise<void> {
    await this.cdp.evaluate(`
      (() => {
        const add = (id, css) => {
          const existing = document.getElementById(id);
          if (existing) existing.remove();
          const style = document.createElement("style");
          style.id = id;
          style.textContent = css;
          document.head.appendChild(style);
        };
        add("prompt-parity-capture-style", "*{caret-color:transparent !important;}");
        ${calibrationCss ? `add("prompt-parity-calibration", ${JSON.stringify(calibrationCss)});` : ""}
        return true;
      })()
    `);
  }

  async clearEmulation(): Promise<void> {
    await this.cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
    await this.cdp
      .send("Emulation.setEmulatedMedia", { features: [] })
      .catch(() => undefined);
    await this.cdp
      .send("Emulation.setFocusEmulationEnabled", { enabled: false })
      .catch(() => undefined);
  }

  async setViewport(width: number, height: number, reducedMotion: boolean): Promise<void> {
    await this.cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await this.cdp.send("Emulation.setEmulatedMedia", {
      features: [
        {
          name: "prefers-reduced-motion",
          value: reducedMotion ? "reduce" : "no-preference",
        },
      ],
    });
    await this.waitFor(
      `viewport ${width}x${height}`,
      async () => {
        const state = await this.evalJson<{
          width: number;
          height: number;
          dpr: number;
          reduced: boolean;
        }>(`({
          width: window.innerWidth,
          height: window.innerHeight,
          dpr: window.devicePixelRatio,
          reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        })`);
        return (
          state.width === width &&
          state.height === height &&
          state.dpr === 1 &&
          state.reduced === reducedMotion
        );
      },
      3_000,
      30,
    );
    await this.twoFrames();
  }

  async applyTheme(theme: string): Promise<void> {
    if (this.currentTheme === theme) {
      const current = await this.cdp.evaluate<string | null>(
        "document.documentElement.getAttribute('data-theme')",
      );
      if (current === theme) return;
    }
    await this.api.call("frame_probe", {
      surface: "app",
      action: `theme:${theme}`,
      ms: 600,
    });
    await this.waitFor(
      `theme ${theme}`,
      async () => {
        const current = await this.cdp.evaluate<string | null>(
          "document.documentElement.getAttribute('data-theme')",
        );
        return current === theme;
      },
      4_000,
      30,
    );
    this.currentTheme = theme;
  }

  async settle(): Promise<void> {
    await this.cdp
      .evaluate("document.fonts.ready.then(() => true)", {
        awaitPromise: true,
        returnByValue: true,
      })
      .catch(() => undefined);
    await this.waitFor(
      "finite animations settled",
      async () =>
        this.evalJson<number>(
          `document
            .getAnimations()
            .filter((animation) => {
              if (animation.playState !== "running") return false;
              const timing = animation.effect && animation.effect.getComputedTiming
                ? animation.effect.getComputedTiming()
                : null;
              return !timing || timing.iterations !== Infinity;
            }).length`,
        ).then((count) => count === 0),
      3_000,
      30,
    );
    await this.twoFrames();
  }

  async movePointer(x: number, y: number): Promise<void> {
    await this.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      button: "none",
    });
    this.pointer = { x, y };
    await this.twoFrames();
  }

  async neutralPointer(): Promise<void> {
    await this.movePointer(2, 2);
  }

  async hoverRow(selector: string): Promise<void> {
    const rect = await this.evalJson<{ x: number; y: number; width: number; height: number } | null>(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      })()`,
    );
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      throw new Error(`hoverRow: row not visible: ${selector}`);
    }
    await this.movePointer(rect.x + rect.width / 2, rect.y + rect.height / 2);
  }

  async setInput(inputSelector: string, value: string): Promise<void> {
    await this.cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(inputSelector)});
      if (!(el instanceof HTMLInputElement)) throw new Error("prompt input not found");
      el.focus({ preventScroll: true });
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (!setter) throw new Error("HTMLInputElement value setter missing");
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    await this.waitFor(
      `input value ${JSON.stringify(value)}`,
      async () =>
        (await this.evalValue<string | null>(
          `document.querySelector(${JSON.stringify(inputSelector)})?.value ?? null`,
        )) === value,
      2_000,
      20,
    );
    await this.twoFrames();
  }

  async key(
    selector: string,
    key: string,
    options: {
      shiftKey?: boolean;
      ctrlKey?: boolean;
      altKey?: boolean;
      metaKey?: boolean;
      code?: string;
    } = {},
  ): Promise<void> {
    const init = {
      key,
      code: options.code ?? key,
      bubbles: true,
      cancelable: true,
      shiftKey: options.shiftKey === true,
      ctrlKey: options.ctrlKey === true,
      altKey: options.altKey === true,
      metaKey: options.metaKey === true,
    };
    await this.cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!(el instanceof HTMLElement)) throw new Error("key target missing: " + ${JSON.stringify(selector)});
      el.focus({ preventScroll: true });
      el.dispatchEvent(new KeyboardEvent("keydown", ${JSON.stringify(init)}));
      return true;
    })()`);
    await this.twoFrames();
  }

  async pressKey(selector: string, key: string, count = 1, options: Parameters<PromptDriver["key"]>[2] = {}): Promise<void> {
    for (let i = 0; i < count; i += 1) {
      await this.key(selector, key, options);
      await this.sleep(25);
    }
    await this.twoFrames();
  }

  async closeAllOverlays(): Promise<void> {
    await this.api.call("command_palette", { open: false }).catch(() => undefined);
    await this.api.call("quick_switcher", { open: false }).catch(() => undefined);
    await this.api.call("search_modal", { open: false }).catch(() => undefined);
    await this.neutralPointer().catch(() => undefined);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const open = await this.evalJson<boolean>(
        `Boolean(document.querySelector('[data-palette], [data-search-dialog], [role="dialog"]'))`,
      );
      if (!open) return;
      await this.cdp.evaluate(`(() => {
        const dialog = document.querySelector('[data-palette], [data-search-dialog], [role="dialog"]');
        const input = dialog ? dialog.querySelector("input") : null;
        const target = input instanceof HTMLElement ? input : null;
        if (target) target.focus({ preventScroll: true });
        const dispatcher = target ?? document.body;
        dispatcher.dispatchEvent(new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }));
        return true;
      })()`);
      await this.sleep(80);
    }
    const stillOpen = await this.evalJson<boolean>(
      `Boolean(document.querySelector('[data-palette], [data-search-dialog], [role="dialog"]'))`,
    );
    if (stillOpen) {
      throw new Error("closeAllOverlays: an overlay refused to close");
    }
  }

  async openPalette(): Promise<void> {
    await this.api.call("command_palette", { open: true });
    await this.waitFor(
      "command palette input focused",
      async () => {
        const snap = await this.readDom(PALETTE);
        return snap.dialogVisible && snap.inputPresent && snap.inputFocused;
      },
      4_000,
    );
  }

  async openSwitcher(query?: string): Promise<void> {
    await this.api.call("quick_switcher", query === undefined ? { open: true } : { open: true, query });
    await this.waitFor(
      "quick switcher input focused",
      async () => {
        const snap = await this.readDom(SWITCHER);
        return snap.dialogVisible && snap.inputPresent && snap.inputFocused;
      },
      4_000,
    );
    await this.waitFor(
      "quick switcher results settled",
      async () => {
        const state = await this.api.call<{
          quickSwitcher: { open: boolean; query: string; loading: boolean };
        }>("ui_state");
        const snap = await this.readDom(SWITCHER);
        return (
          state.quickSwitcher.open &&
          !state.quickSwitcher.loading &&
          !snap.loading &&
          snap.inputValue === (query ?? "")
        );
      },
      6_000,
    );
  }

  async setSwitcherQuery(query: string): Promise<void> {
    await this.setInput(SWITCHER.inputSelector, query);
    await this.waitFor(
      "quick switcher query settled",
      async () => {
        const state = await this.api.call<{
          quickSwitcher: { query: string; loading: boolean };
        }>("ui_state");
        const snap = await this.readDom(SWITCHER);
        return (
          !state.quickSwitcher.loading &&
          !snap.loading &&
          state.quickSwitcher.query === query &&
          snap.inputValue === query
        );
      },
      6_000,
    );
    await this.twoFrames();
  }

  async openTemplatePicker(): Promise<void> {
    const result = await this.api.call<{ executed: boolean }>("command_execute", {
      id: "templates:insert",
    });
    if (!result.executed) throw new Error("templates:insert did not execute");
    await this.waitFor(
      "template picker loaded",
      async () => {
        const state = await this.api.call<{ templatePicker: boolean }>("ui_state");
        const snap = await this.readDom(TEMPLATE_PICKER);
        return state.templatePicker && snap.dialogVisible && snap.inputPresent && snap.inputFocused && !snap.loading;
      },
      5_000,
    );
    await this.waitFor(
      "template list populated",
      async () => (await this.readDom(TEMPLATE_PICKER)).rowCount > 0,
      4_000,
    );
  }

  async setTemplateQuery(query: string): Promise<void> {
    await this.setInput(TEMPLATE_PICKER.inputSelector, query);
    await this.waitFor(
      "template query applied",
      async () => {
        const snap = await this.readDom(TEMPLATE_PICKER);
        return snap.inputValue === query && !snap.loading;
      },
      4_000,
    );
  }

  async ensureCanvasActive(): Promise<void> {
    const isCanvasActive = async (): Promise<boolean> => {
      const tabs = await this.api.call<{
        items: Array<{ side: string; path: string; active: boolean }>;
      }>("list_tabs", {});
      return tabs.items.some(
        (row) =>
          row.side === "main" &&
          row.active &&
          row.path === "Boards/Prompt Board.canvas",
      );
    };
    if (!(await isCanvasActive())) {
      await this.api.call("tab_activate", {
        path: "Boards/Prompt Board.canvas",
      });
      await this.waitFor(
        "canvas tab active",
        isCanvasActive,
        8_000,
      );
      // Let the workspace leaf focus/reveal settle before the picker opens;
      // otherwise the late leaf focus can steal focus from the modal input.
      await this.waitFor(
        "canvas view visible",
        async () =>
          this.evalJson<boolean>(
            `(() => {
              const flows = Array.from(document.querySelectorAll(".react-flow"));
              return flows.some((el) => {
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              });
            })()`,
          ),
        8_000,
      );
      await this.twoFrames();
      await this.sleep(200);
    }
  }

  async openCanvasPicker(kind: "note" | "asset"): Promise<void> {
    await this.ensureCanvasActive();
    const id = kind === "note" ? "canvas:open-note-picker" : "canvas:open-asset-picker";
    const result = await this.api.call<{ executed: boolean }>("command_execute", { id });
    if (!result.executed) throw new Error(`${id} did not execute`);
    const surface = kind === "note" ? CANVAS_NOTE_PICKER : CANVAS_ASSET_PICKER;
    await this.waitFor(
      `${kind} picker opened`,
      async () => {
        const snap = await this.readDom(surface);
        return snap.dialogVisible && snap.inputPresent && snap.inputFocused;
      },
      5_000,
    );
    await this.waitFor(
      `${kind} picker results loaded`,
      async () => {
        const snap = await this.readDom(surface);
        return !snap.loading && snap.rowCount > 0;
      },
      5_000,
    );
  }

  async setCanvasPickerQuery(kind: "note" | "asset", query: string): Promise<void> {
    const surface = kind === "note" ? CANVAS_NOTE_PICKER : CANVAS_ASSET_PICKER;
    await this.setInput(surface.inputSelector, query);
    await this.waitFor(
      `${kind} picker query settled`,
      async () => {
        const snap = await this.readDom(surface);
        return snap.inputValue === query && !snap.loading;
      },
      5_000,
    );
    await this.twoFrames();
  }

  async setAssetKind(kind: string): Promise<void> {
    await this.cdp.evaluate(`(() => {
      const root = document.querySelector('[aria-label="File kind"]');
      if (!root) throw new Error("File kind control not found");
      const items = Array.from(root.querySelectorAll('button, [role="radio"]'));
      const target = items.find((el) => (el.textContent || "").trim().toLowerCase() === ${JSON.stringify(kind.toLowerCase())});
      if (!target) throw new Error("File kind item not found: " + ${JSON.stringify(kind)});
      target.click();
      return true;
    })()`);
    await this.waitFor(
      `file kind ${kind}`,
      async () => {
        const snap = await this.readDom(CANVAS_ASSET_PICKER);
        const item = snap.segmented?.items.find(
          (entry) => entry.text.toLowerCase() === kind.toLowerCase(),
        );
        return Boolean(item?.checked);
      },
      3_000,
    );
    await this.waitFor(
      "asset kind results settled",
      async () => {
        const snap = await this.readDom(CANVAS_ASSET_PICKER);
        return !snap.loading;
      },
      5_000,
    );
    await this.twoFrames();
  }

  async setAssetQuery(query: string): Promise<void> {
    await this.setCanvasPickerQuery("asset", query);
  }

  async openSearch(query?: string): Promise<void> {
    await this.api.call(
      "search_modal",
      query === undefined ? { open: true } : { open: true, query },
    );
    await this.waitFor(
      "search modal input focused",
      async () => {
        const snap = await this.readDom(SEARCH_MODAL);
        return snap.dialogVisible && snap.inputPresent && snap.inputFocused;
      },
      5_000,
    );
    if (query !== undefined) {
      await this.waitFor(
        "search query settled",
        async () => {
          const state = await this.api.call<{
            searchModal: { open: boolean; query: string; results: number; loading: boolean };
          }>("ui_state");
          const snap = await this.readDom(SEARCH_MODAL);
          return (
            state.searchModal.open &&
            !state.searchModal.loading &&
            !snap.loading &&
            state.searchModal.query === query &&
            snap.inputValue === query
          );
        },
        6_000,
      );
      await this.waitFor(
        "search results and preview settled",
        async () => {
          const snap = await this.readDom(SEARCH_MODAL);
          return (
            snap.rowCount > 0 &&
            !snap.loading &&
            !snap.dialogText.includes("Loading preview…")
          );
        },
        6_000,
      );
    } else {
      await this.waitFor(
        "search empty state settled",
        async () => {
          const state = await this.api.call<{
            searchModal: { open: boolean; results: number; loading: boolean };
          }>("ui_state");
          const snap = await this.readDom(SEARCH_MODAL);
          return (
            state.searchModal.open &&
            !state.searchModal.loading &&
            state.searchModal.results === 0 &&
            !snap.loading &&
            snap.inputValue === ""
          );
        },
        5_000,
      );
    }
  }
}
