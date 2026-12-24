import { describe, expect, it, vi } from "vitest";
import { DisposableStore } from "@workspace/utils/pure";
import { signal } from "@workspace/utils/pure";
import {
  bindAttr,
  bindClass,
  bindKeyedList,
  bindShow,
  bindText,
} from "./dom-signals";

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
});
