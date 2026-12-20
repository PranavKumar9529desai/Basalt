// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { insertTemplate } from "../lib/commands";
import { listTemplateNames } from "../lib/templateNames";
import { useTemplatePickerStore } from "../store";
import { TemplatePicker } from "./Picker";

vi.mock("../lib/commands", () => ({
  insertTemplate: vi.fn(async () => {}),
}));

vi.mock("../lib/templateNames", () => ({
  listTemplateNames: vi.fn(async () => []),
}));

const insertMock = vi.mocked(insertTemplate);
const listMock = vi.mocked(listTemplateNames);

const EMPTY_TEXT = "No templates yet — add Markdown files to your template folder";

class ResizeObserverStub {
  private cb: ResizeObserverCallback;
  private firing = false;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(el: Element) {
    if (this.firing) return;
    this.firing = true;
    try {
      this.cb(
        [
          {
            target: el,
            contentRect: el.getBoundingClientRect(),
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        this as unknown as ResizeObserver,
      );
    } finally {
      this.firing = false;
    }
  }
  unobserve() {}
  disconnect() {}
}

function box(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    left: 0,
    top,
    right: 600,
    bottom: top + height,
    width: 600,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

beforeEach(() => {
  vi.clearAllMocks();
  insertMock.mockResolvedValue(undefined);
  listMock.mockResolvedValue(["meeting.md", "daily.md", "alpha.md"]);
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.getAttribute("data-reflow-key") !== null) {
      const match = /translateY\((-?[\d.]+)px\)/.exec(this.getAttribute("style") ?? "");
      return box(match ? Number(match[1]) : 0, 40);
    }
    return box(0, 320);
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    value: 320,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    value: 320,
  });
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value() {
      return {
        finished: Promise.resolve(),
        cancel: () => {},
        finish: () => {},
      } as unknown as Animation;
    },
  });
  useTemplatePickerStore.setState({
    isOpen: false,
    templates: [],
    isLoading: false,
    error: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openPicker() {
  render(<TemplatePicker />);
  await act(async () => {
    useTemplatePickerStore.getState().open();
  });
}

describe("TemplatePicker", () => {
  it("shows no empty-text flash while templates are loading", async () => {
    let resolveList: (names: string[]) => void = () => {};
    listMock.mockImplementation(
      () =>
        new Promise<string[]>((resolve) => {
          resolveList = resolve;
        }),
    );
    render(<TemplatePicker />);
    await act(async () => {
      useTemplatePickerStore.getState().open();
    });

    expect(screen.queryByText(EMPTY_TEXT)).toBeNull();

    await act(async () => {
      resolveList(["meeting.md"]);
    });
    expect(await screen.findByRole("option", { name: "meeting" })).toBeDefined();
  });

  it("lists templates with real option ids behind aria-activedescendant", async () => {
    await openPicker();

    const input = await screen.findByRole("combobox");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "alpha",
      "daily",
      "meeting",
    ]);
    const descendantId = input.getAttribute("aria-activedescendant");
    expect(descendantId).toBe("template-picker-results-item-0");
    const active = document.getElementById(descendantId ?? "");
    expect(active?.getAttribute("aria-selected")).toBe("true");
    expect(active?.textContent).toBe("alpha");
  });

  it("filters by query, wraps selection, and closes before inserting on Enter", async () => {
    const openAtInsert: boolean[] = [];
    insertMock.mockImplementation(async () => {
      openAtInsert.push(useTemplatePickerStore.getState().isOpen);
    });
    await openPicker();
    const input = await screen.findByRole("combobox");

    fireEvent.input(input, { target: { value: "meet" } });
    await waitFor(() => {
      expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
        "meeting",
      ]);
    });

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "template-picker-results-item-0",
    );
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: "Enter" });
    expect(insertMock).toHaveBeenCalledWith("meeting.md");
    expect(openAtInsert).toEqual([false]);
    expect(useTemplatePickerStore.getState().isOpen).toBe(false);
  });

  it("inserts the clicked template and closes", async () => {
    await openPicker();

    fireEvent.click(await screen.findByRole("option", { name: "daily" }));

    expect(insertMock).toHaveBeenCalledWith("daily.md");
    expect(useTemplatePickerStore.getState().isOpen).toBe(false);
  });

  it("navigates and confirms when mounted already open with loaded templates", async () => {
    useTemplatePickerStore.setState({
      isOpen: true,
      templates: ["meeting.md", "daily.md", "alpha.md"],
      isLoading: false,
      error: null,
    });
    render(<TemplatePicker />);
    const input = await screen.findByRole("combobox");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "meeting",
      "daily",
      "alpha",
    ]);

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "template-picker-results-item-1",
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(insertMock).toHaveBeenCalledWith("daily.md");
    expect(useTemplatePickerStore.getState().isOpen).toBe(false);
  });

  it("closes on Escape without inserting", async () => {
    await openPicker();
    const input = await screen.findByRole("combobox");

    fireEvent.keyDown(input, { key: "Escape" });

    expect(useTemplatePickerStore.getState().isOpen).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });
});