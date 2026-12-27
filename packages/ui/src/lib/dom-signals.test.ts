import { describe, expect, it, vi } from "vitest";
import { DisposableStore } from "@workspace/utils/pure";
import { signal } from "@workspace/utils/pure";
import {
  bindAttr,
  bindClass,
  bindDisabled,
  bindInputValue,
  bindKeyedList,
  bindShow,
  bindStyle,
  bindText,
} from "./dom-signals";
import { bindVirtualList } from "./dom-signals-virtual";

describe("DOM signal bindings", () => {
  it("binds text and cleans up through DisposableStore", () => {
    const store = new DisposableStore();
    const el = document.createElement("span");
    const label = signal<string | number | null>("hello");
    bindText(el, label, store);
    expect(el.textContent).toBe("hello");
    label.set(null);
    expect(el.textContent).toBe("");
    label.set(42);
    expect(el.textContent).toBe("42");

    store.dispose();
    label.set("ignored");
    expect(el.textContent).toBe("42");
  });

  it("binds attributes with boolean, aria, data and removal semantics", () => {
    const el = document.createElement("button");
    el.setAttribute("data-keep", "yes");
    const disabled = signal<boolean | string | null>(true);
    const expanded = signal(false);
    const title = signal<string | null>("Hello");
    bindAttr(el, "disabled", disabled);
    bindAttr(el, "aria-expanded", expanded);
    bindAttr(el, "title", title);

    expect(el.hasAttribute("disabled")).toBe(true);
    expect(el.getAttribute("disabled")).toBe("");
    expect(el.getAttribute("aria-expanded")).toBe("false");
    expect(el.getAttribute("title")).toBe("Hello");
    expect(el.getAttribute("data-keep")).toBe("yes");

    expanded.set(true);
    title.set(null);
    expect(el.getAttribute("aria-expanded")).toBe("true");
    expect(el.hasAttribute("title")).toBe(false);

    disabled.set(false);
    expect(el.hasAttribute("disabled")).toBe(false);
    disabled.set("disabled");
    expect(el.getAttribute("disabled")).toBe("disabled");
  });

  it("toggles classes while preserving authored classes", () => {
    const el = document.createElement("div");
    el.className = "base keep";
    const active = signal(false);
    bindClass(el, "is-active is-visible", active);
    expect(el.className).toBe("base keep");
    active.set(true);
    expect(el.classList.contains("base")).toBe(true);
    expect(el.classList.contains("keep")).toBe(true);
    expect(el.classList.contains("is-active")).toBe(true);
    expect(el.classList.contains("is-visible")).toBe(true);
    active.set(false);
    expect(el.classList.contains("is-active")).toBe(false);
    expect(el.classList.contains("is-visible")).toBe(false);
    expect(el.className).toBe("base keep");
  });

  it("binds hidden state", () => {
    const el = document.createElement("div");
    const visible = signal(true);
    bindShow(el, visible);
    expect(el.hidden).toBe(false);
    visible.set(false);
    expect(el.hidden).toBe(true);
    visible.set(true);
    expect(el.hidden).toBe(false);
  });

  it("reconciles keyed lists with stable nodes, updates, ordering and destroy", () => {
    const store = new DisposableStore();
    const container = document.createElement("ul");
    const rows = signal([
      { id: "a", text: "A" },
      { id: "b", text: "B" },
    ]);
    const destroyed = vi.fn();
    bindKeyedList(container, rows, {
      key: (item) => item.id,
      create: (item) => {
        const li = document.createElement("li");
        li.dataset.id = item.id;
        li.textContent = item.text;
        return li;
      },
      update: (node, item) => {
        node.textContent = item.text;
      },
      destroy: (node, item) => destroyed(node, item.id),
      disposables: store,
    });

    const initial = [...container.children] as HTMLElement[];
    expect(initial.map((el) => el.dataset.id)).toEqual(["a", "b"]);
    const nodeA = initial[0];

    rows.set([
      { id: "b", text: "B2" },
      { id: "c", text: "C" },
    ]);
    const afterUpdate = [...container.children] as HTMLElement[];
    expect(afterUpdate.map((el) => el.dataset.id)).toEqual(["b", "c"]);
    expect(afterUpdate[0]?.textContent).toBe("B2");
    expect(afterUpdate[1]?.textContent).toBe("C");
    expect(destroyed).toHaveBeenCalledWith(nodeA, "a");

    const nodeB = afterUpdate[0]!;
    rows.update((current) => [...current].reverse());
    const afterReverse = [...container.children] as HTMLElement[];
    expect(afterReverse.map((el) => el.dataset.id)).toEqual(["c", "b"]);
    expect(afterReverse[1]).toBe(nodeB);

    store.dispose();
    expect(container.children).toHaveLength(0);
    expect(destroyed).toHaveBeenCalledTimes(3);
    rows.set([{ id: "z", text: "Z" }]);
    expect(container.children).toHaveLength(0);
  });

  it("binds disabled, input value, and inline style properties", () => {
    const store = new DisposableStore();
    const button = document.createElement("button");
    const disabled = signal(false);
    bindDisabled(button, disabled, store);
    expect(button.disabled).toBe(false);
    disabled.set(true);
    expect(button.disabled).toBe(true);

    const input = document.createElement("input");
    const value = signal("alpha");
    bindInputValue(input, value, store);
    expect(input.value).toBe("alpha");
    value.set("beta");
    expect(input.value).toBe("beta");

    const box = document.createElement("div");
    const width = signal<string | null>("120px");
    bindStyle(box, "width", width, store);
    expect(box.style.getPropertyValue("width")).toBe("120px");
    width.set(null);
    expect(box.style.getPropertyValue("width")).toBe("");

    store.dispose();
    value.set("ignored");
    expect(input.value).toBe("beta");
  });

  it("virtualizes large lists over @tanstack/virtual-core and cleans up", () => {
    const store = new DisposableStore();
    const scrollEl = document.createElement("div");
    const innerEl = document.createElement("div");
    scrollEl.appendChild(innerEl);
    document.body.appendChild(scrollEl);

    const count = signal(500);
    const created: number[] = [];
    const destroyed: Array<string | number> = [];

    const handle = bindVirtualList({
      scrollEl,
      innerEl,
      count,
      estimateSize: () => 32,
      overscan: 2,
      initialRect: { width: 400, height: 160 },
      createRow: (item) => {
        created.push(item.index);
        const row = document.createElement("div");
        row.dataset.index = String(item.index);
        row.textContent = `Row ${item.index}`;
        return row;
      },
      updateRow: (el, item) => {
        el.textContent = `Row ${item.index}`;
      },
      destroyRow: (_el, key) => {
        destroyed.push(key);
      },
      disposables: store,
    });

    expect(innerEl.style.position).toBe("relative");
    expect(innerEl.style.height).toBe(`${500 * 32}px`);
    expect(innerEl.children.length).toBeGreaterThan(0);
    expect(innerEl.children.length).toBeLessThan(20);
    const firstRow = innerEl.children[0] as HTMLElement;
    const secondRow = innerEl.children[1] as HTMLElement;
    expect(firstRow.style.position).toBe("absolute");
    expect(firstRow.style.top).toBe("0px");
    expect(firstRow.style.left).toBe("0px");
    expect(firstRow.style.width).toBe("100%");
    expect(firstRow.style.transform).toBe("translateY(0px)");
    expect(secondRow.style.transform).toBe("translateY(32px)");

    count.set(2);
    expect(innerEl.style.height).toBe(`${2 * 32}px`);
    expect(innerEl.children.length).toBe(2);

    handle.dispose();
    expect(innerEl.children.length).toBe(0);
    expect(destroyed.length).toBeGreaterThan(0);
    scrollEl.remove();
  });
});
