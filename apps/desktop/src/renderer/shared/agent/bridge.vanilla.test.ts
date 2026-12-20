import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  createCommandPaletteSurface,
  type CommandItemProps,
} from "@workspace/ui/components/command-palette";
import { PromptFooter, PromptHeader } from "@workspace/ui/components/prompt";
import {
  createFilePickerSurface,
  type PickerCandidate,
  type PickerControllerState,
  type PickerSource,
} from "@workspace/ui/components/file-picker";
import { ensureUiBridge, uiAct, uiQuery, uiSnapshot } from "./bridge";

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

function active() {
  return uiSnapshot(50).items.filter((entry) => !entry.offPage);
}

describe("migrated prompt surfaces through the UI SDK bridge tools", () => {
  it("keeps the canvas input, toggle, segmented control, row buttons and dialog agent-addressable", async () => {
    ensureUiBridge(true);

    const toggled: string[] = [];
    const commandSurface = createCommandPaletteSurface({
      open: true,
      query: "",
      items: [
        {
          id: "test:theme",
          name: "Theme: Dark mode",
          canPin: true,
          isPinned: false,
        } satisfies CommandItemProps,
      ],
      selectedIndex: 0,
      onTogglePin: (item) => toggled.push(item.id),
    });

    try {
      const input = active().find(
        (entry) => entry.component === "input" && entry.label === "Type a command",
      );
      expect(input?.actions).toEqual(["setValue", "clear"]);
      const toggle = active().find((entry) => entry.label === "Pin Theme: Dark mode");
      expect(toggle).toMatchObject({
        component: "toggle",
        actions: ["setPressed"],
        pressed: false,
      });
      const query = await uiQuery({ kind: "toggle", text: "Pin Theme" });
      expect(query.items.map((entry) => entry.label)).toEqual([
        "Pin Theme: Dark mode",
      ]);
      const toggleAct = await uiAct({
        steps: [{ ref: toggle!.ref, action: "setPressed", args: [true] }],
      });
      expect(toggleAct.ok).toBe(true);
      expect(toggled).toEqual(["test:theme"]);
      const pressed = active().find((entry) => entry.label === "Pin Theme: Dark mode");
      expect(pressed?.pressed).toBe(true);
    } finally {
      commandSurface.destroy();
    }

    const candidates: PickerCandidate[] = [
      { id: "notes/alpha.md", title: "alpha" },
      { id: "notes/beta.md", title: "beta" },
    ];
    const setQuery = vi.fn();
    const controller: PickerControllerState = {
      query: "",
      setQuery,
      results: candidates,
      isLoading: false,
      error: null,
      create: vi.fn(async () => false),
      isCreating: false,
      createError: null,
    };
    const onConfirm = vi.fn();
    let closeSurfaceOnClose = false;
    const onClose = vi.fn(() => {
      if (closeSurfaceOnClose) surface.setOpen(false);
    });
    let surface!: ReturnType<typeof createFilePickerSurface>;
    const source: PickerSource = {
      query: async () => [],
      placeholder: "Open file\u2026",
      emptyLabel: "No files found",
      idPrefix: "bridge-file",
      kinds: ["all", "image"],
      kind: "all",
      onKindChange: (kind) => {
        source.kind = kind;
        surface.update({ source });
      },
      canCreate: false,
    };
    surface = createFilePickerSurface({
      open: true,
      source,
      controller,
      onConfirm,
      onClose,
    });
    try {
      const snapshot = active();
      const inputEntry = snapshot.find((entry) => entry.component === "input");
      expect(inputEntry).toMatchObject({
        label: "Open file",
        actions: ["setValue", "clear"],
      });
      const inputElement = document.querySelector<HTMLInputElement>(
        'input[aria-controls="bridge-file-results"]',
      );
      expect(inputElement).not.toBeNull();

      const setValue = await uiAct({
        steps: [{ ref: inputEntry!.ref, action: "setValue", args: ["alp"] }],
      });
      expect(setValue.ok).toBe(true);
      expect(inputElement?.value).toBe("alp");
      expect(inputElement?.hasAttribute("data-filled")).toBe(true);
      expect(setQuery).toHaveBeenLastCalledWith("alp");
      expect(active().find((entry) => entry.component === "input")?.value).toBe(
        "alp",
      );

      const clear = await uiAct({
        steps: [{ ref: inputEntry!.ref, action: "clear" }],
      });
      expect(clear.ok).toBe(true);
      expect(inputElement?.value).toBe("");
      expect(inputElement?.hasAttribute("data-filled")).toBe(false);
      expect(setQuery).toHaveBeenLastCalledWith("");

      const segmented = active().find((entry) => entry.label === "File kind");
      expect(segmented).toMatchObject({
        component: "segmented-control",
        actions: ["setValue"],
        value: "all",
      });
      const kindAct = await uiAct({
        steps: [{ ref: segmented!.ref, action: "setValue", args: ["image"] }],
      });
      expect(kindAct.ok).toBe(true);
      expect(source.kind).toBe("image");
      expect(active().find((entry) => entry.label === "File kind")?.value).toBe(
        "image",
      );

      const alphaButton = active().find(
        (entry) => entry.component === "button" && entry.label === "alpha",
      );
      expect(alphaButton?.actions).toEqual(["press"]);
      const rowPress = await uiAct({
        steps: [{ ref: alphaButton!.ref, action: "press" }],
      });
      expect(rowPress.ok).toBe(true);
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm.mock.calls[0]?.[0]).toMatchObject({ id: "notes/alpha.md" });

      const dialog = active().find((entry) => entry.component === "dialog");
      expect(dialog).toMatchObject({
        actions: ["setOpen", "press"],
        open: true,
      });
      expect(dialog?.buttons).toEqual(expect.arrayContaining(["beta"]));
      const dialogPress = await uiAct({
        steps: [{ ref: dialog!.ref, action: "press", args: ["beta"] }],
      });
      expect(dialogPress.ok).toBe(true);
      expect(onConfirm).toHaveBeenCalledTimes(2);
      expect(onConfirm.mock.calls[1]?.[0]).toMatchObject({ id: "notes/beta.md" });

      closeSurfaceOnClose = true;
      const close = await uiAct({
        steps: [{ ref: dialog!.ref, action: "setOpen", args: [false] }],
      });
      expect(close.ok).toBe(true);
      expect(onClose).toHaveBeenCalled();
      expect(active().find((entry) => entry.component === "dialog")).toBeUndefined();
    } finally {
      surface.destroy();
    }
  });

  it("drives PromptHeader values through the agent and updates dynamic leading/trailing slots", async () => {
    ensureUiBridge(true);
    const changes: string[] = [];
    const header = new PromptHeader({
      defaultValue: "",
      hasValue: false,
      placeholder: "Search in vault\u2026",
      onValueChange: (value) => changes.push(value),
      onClear: () => changes.push("clear"),
      onClose: () => changes.push("close"),
    });
    document.body.appendChild(header.element);
    try {
      expect(header.element.querySelector('[data-test="lead"]')).toBeNull();
      expect(header.inputElement.className).toContain("px-4");

      const inputEntry = active().find(
        (entry) => entry.component === "input" && entry.label === "Search in vault",
      );
      expect(inputEntry).toBeDefined();
      const set = await uiAct({
        steps: [{ ref: inputEntry!.ref, action: "setValue", args: ["abc"] }],
      });
      expect(set.ok).toBe(true);
      expect(header.inputElement.value).toBe("abc");
      expect(changes).toEqual(["abc"]);
      expect(
        document
          .querySelector('[data-slot="input-clear-button"]')
          ?.getAttribute("aria-label"),
      ).toBe("Clear search");

      const clear = await uiAct({
        steps: [{ ref: inputEntry!.ref, action: "clear" }],
      });
      expect(clear.ok).toBe(true);
      expect(header.inputElement.value).toBe("");
      expect(changes).toEqual(["abc", ""]);

      const leadNode = document.createElement("span");
      leadNode.dataset.test = "lead";
      leadNode.textContent = "L";
      const leading = { kind: "node", node: leadNode } as const;
      header.update({ leadingIcon: leading });
      expect(header.element.querySelector('[data-test="lead"]')).not.toBeNull();
      expect(header.inputElement.className).toContain("px-3");
      expect(header.inputElement.className).not.toContain("px-4");

      header.update({ leadingIcon: undefined });
      expect(header.element.querySelector('[data-test="lead"]')).toBeNull();
      expect(header.inputElement.className).toContain("px-4");

      header.update({ leadingIcon: leading });
      expect(header.element.querySelectorAll('[data-test="lead"]')).toHaveLength(1);
      header.update({ leadingIcon: undefined });
      expect(header.element.querySelector('[data-test="lead"]')).toBeNull();

      header.update({
        leadingIcon: { kind: "glyph", name: "search", size: 14 },
      });
      expect(header.element.querySelector("svg")).not.toBeNull();
      expect(header.inputElement.className).toContain("px-3");
      header.update({
        leadingIcon: undefined,
        trailing: {
          kind: "node",
          node: (() => {
            const trail = document.createElement("span");
            trail.dataset.test = "trail";
            trail.textContent = "T";
            return trail;
          })(),
        },
      });
      expect(header.element.querySelector('[data-test="trail"]')).not.toBeNull();
      expect(header.inputElement.className).toContain("px-4");
      header.update({ trailing: undefined });
      expect(header.element.querySelector('[data-test="trail"]')).toBeNull();
    } finally {
      header.destroy();
    }
  });

  it("rebuilds PromptFooter hints when an icon changes under the same label", () => {
    const first = document.createElement("span");
    first.dataset.icon = "first";
    const second = document.createElement("span");
    second.dataset.icon = "second";
    const firstIcon = { kind: "node", node: first } as const;
    const secondIcon = { kind: "node", node: second } as const;
    const footer = new PromptFooter([{ icon: firstIcon, label: "Open" }]);
    document.body.appendChild(footer.element);
    try {
      expect(footer.element.querySelector('[data-icon="first"]')).not.toBeNull();
      footer.setHints([{ icon: secondIcon, label: "Open" }]);
      expect(footer.element.querySelector('[data-icon="first"]')).toBeNull();
      expect(footer.element.querySelector('[data-icon="second"]')).not.toBeNull();
      footer.setHints([{ icon: { kind: "glyph", name: "folder" }, label: "Open" }]);
      expect(footer.element.querySelector('[data-icon="second"]')).toBeNull();
      expect(footer.element.querySelector("svg")).not.toBeNull();
    } finally {
      footer.destroy();
    }
  });
});
