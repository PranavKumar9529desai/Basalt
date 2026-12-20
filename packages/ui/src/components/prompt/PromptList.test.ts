import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPromptList, type PromptList } from "./PromptList";

const VIEWPORT = 120;
const ESTIMATE = 40;

let sizes = new Map<string, number>();

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => VIEWPORT,
  });
});

beforeEach(() => {
  sizes = new Map();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const transpose = /translateY\((-?[\d.]+)px\)/.exec(
        this.getAttribute("style") ?? "",
      );
      const top = transpose ? Number(transpose[1]) : 0;
      const key = (this as HTMLElement).dataset?.reflowKey;
      const height = key ? (sizes.get(key) ?? ESTIMATE) : 0;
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
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function createList(items: readonly string[]) {
  const list: PromptList<string> = createPromptList<string>({
    id: "list",
    ariaLabel: "Items",
    maxHeight: VIEWPORT,
    estimateSize: ESTIMATE,
    getItemKey: (item) => item,
    createRow: (state) => {
      const element = document.createElement("button");
      element.setAttribute("role", "option");
      element.id = state.optionId;
      element.textContent = state.item;
      return { element };
    },
  });
  const scrollTo = vi.fn((options?: ScrollToOptions) => {
    list.element.scrollTop = options?.top ?? 0;
  });
  Object.defineProperty(list.element, "scrollTo", {
    configurable: true,
    value: scrollTo,
  });
  Object.defineProperty(list.element, "clientHeight", {
    configurable: true,
    get: () => VIEWPORT,
  });
  Object.defineProperty(list.element, "scrollHeight", {
    configurable: true,
    get: () =>
      Number.parseFloat(
        list.element.querySelector<HTMLElement>(".px-2 > div")?.style.height ??
          "0",
      ),
  });
  document.body.appendChild(list.element);
  list.update({
    items,
    selectedIndex: 0,
    scrollRequest: null,
    reflowEnabled: false,
  });
  return { list, scrollTo };
}

function wrapper(list: PromptList<string>, key: string): HTMLElement {
  const element = list.element.querySelector<HTMLElement>(
    `[data-reflow-key="${key}"]`,
  );
  if (!element) throw new Error(`missing row ${key}`);
  return element;
}

function spacerHeight(list: PromptList<string>): string {
  return (
    list.element.querySelector<HTMLElement>(".px-2 > div")?.style.height ?? ""
  );
}

describe("PromptList virtualizer seam", () => {
  it("keeps padding, overscan and total size on the canonical virtualizer", () => {
    const items = Array.from({ length: 20 }, (_, index) => `row-${index}`);
    const { list } = createList(items);

    const rows = list.element.querySelectorAll("[data-reflow-key]");
    expect(rows).toHaveLength(11);
    expect(wrapper(list, "row-0").style.transform).toBe("translateY(4px)");
    expect(wrapper(list, "row-1").style.transform).toBe("translateY(44px)");
    expect(wrapper(list, "row-10").style.transform).toBe("translateY(404px)");
    expect(spacerHeight(list)).toBe("808px");
    list.destroy();
  });

  it("remeasures mounted rows dynamically while keeping paddingEnd", () => {
    sizes.set("row-0", 70);
    const items = Array.from({ length: 20 }, (_, index) => `row-${index}`);
    const { list } = createList(items);

    expect(wrapper(list, "row-0").style.transform).toBe("translateY(4px)");
    expect(wrapper(list, "row-1").style.transform).toBe("translateY(74px)");
    expect(spacerHeight(list)).toBe("838px");
    list.destroy();
  });

  it("keeps index-keyed sizes stale when a filter reorders keyed rows", () => {
    sizes.set("a", 80);
    const initial = ["a", "b", "c"];
    const { list } = createList(initial);
    expect(wrapper(list, "a").style.transform).toBe("translateY(4px)");
    expect(wrapper(list, "b").style.transform).toBe("translateY(84px)");
    expect(spacerHeight(list)).toBe("168px");

    sizes.set("a", 40);
    sizes.set("b", 100);
    const reordered = ["b", "a", "c"];
    list.update({
      items: reordered,
      selectedIndex: 0,
      scrollRequest: null,
      reflowEnabled: false,
    });

    expect(wrapper(list, "b").dataset.index).toBe("0");
    expect(wrapper(list, "a").dataset.index).toBe("1");
    expect(wrapper(list, "b").style.transform).toBe("translateY(4px)");
    expect(wrapper(list, "a").style.transform).toBe("translateY(84px)");
    expect(wrapper(list, "c").style.transform).toBe("translateY(124px)");
    expect(spacerHeight(list)).toBe("168px");
    list.destroy();
  });

  it("requests scrolling only offscreen and resets scroll for an empty list", () => {
    const items = Array.from({ length: 20 }, (_, index) => `row-${index}`);
    const { list, scrollTo } = createList(items);

    list.update({
      items,
      selectedIndex: 0,
      scrollRequest: { index: 0, token: 1 },
      reflowEnabled: false,
    });
    expect(scrollTo).not.toHaveBeenCalled();

    list.update({
      items,
      selectedIndex: 15,
      scrollRequest: { index: 15, token: 2 },
      reflowEnabled: false,
    });
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 524 }));

    list.element.scrollTop = 200;
    list.element.dispatchEvent(new Event("scroll"));
    scrollTo.mockClear();
    list.update({
      items: [],
      selectedIndex: -1,
      scrollRequest: null,
      reflowEnabled: false,
    });
    expect(list.element.scrollTop).toBe(0);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    expect(list.element.querySelector('[role="option"]')).toBeNull();
    list.destroy();
  });
});
