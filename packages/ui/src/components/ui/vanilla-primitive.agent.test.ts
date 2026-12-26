import { describe, expect, it } from "vitest";
import {
  mountVanillaButton,
  mountVanillaCheckbox,
  mountVanillaDialog,
  mountVanillaInput,
  mountVanillaMenu,
  mountVanillaPopover,
  mountVanillaProgress,
  mountVanillaSegmentedControl,
  mountVanillaSelect,
  mountVanillaSlider,
  mountVanillaSwitch,
  mountVanillaToggle,
  mountVanillaTooltip,
} from "./vanilla-primitive";
import { createAgent } from "./agent";

describe("vanilla primitive mounts expose the UI SDK agent surface", () => {
  it("registers toggle, input, button, segmented control and dialog", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let togglePressed = false;
    const toggle = mountVanillaToggle({
      className: "toggle",
      ariaLabel: "Pin Demo",
      pressed: false,
      onPressedChange: (pressed) => {
        togglePressed = pressed;
        toggle.update({ pressed });
      },
    });
    root.appendChild(toggle.element);

    const input = mountVanillaInput({
      className: "input",
      ariaLabel: "Demo input",
      value: "hello",
      attributes: {
        "aria-controls": "demo-results",
        "aria-expanded": true,
        "aria-autocomplete": "list",
        placeholder: "Search...",
      },
      onValueChange: (value) => input.update({ value }),
    });
    root.appendChild(input.element);

    let buttonPressed = 0;
    const button = mountVanillaButton({
      onClick: () => {
        buttonPressed += 1;
      },
    });
    button.element.className = "button";
    button.element.textContent = "Press me";
    root.appendChild(button.element);

    let segmentValue: string | null = "all";
    const segmented = mountVanillaSegmentedControl({
      ariaLabel: "File kind",
      value: "all",
      items: [
        { value: "all", text: "all" },
        { value: "image", text: "image" },
      ],
      onValueChange: (value) => {
        segmentValue = value;
        segmented.update({ value });
      },
    });
    root.appendChild(segmented.element);

    let dialogOpen = true;
    const dialog = mountVanillaDialog({
      open: true,
      className: "dialog",
      overlayClassName: "dialog-overlay",
      onOpenChange: (open) => {
        dialogOpen = open;
        dialog.setOpen(open);
      },
    });
    const dialogContent = dialog.content[0];
    expect(dialogContent).toBeDefined();
    const title = document.createElement("h2");
    title.textContent = "Dialog Title";
    dialogContent!.appendChild(title);
    const titlePart = dialog.instance.part("title", {});
    expect(titlePart).toBeDefined();
    let dialogButtonPressed = 0;
    const dialogButton = mountVanillaButton({
      onClick: () => {
        dialogButtonPressed += 1;
      },
    });
    dialogButton.element.textContent = "Dialog action";
    dialogContent!.appendChild(dialogButton.element);
    await Promise.resolve();

    const snapshot = agent.snapshot();
    const toggleEntry = snapshot.find((entry) => entry.label === "Pin Demo");
    expect(toggleEntry?.component).toBe("toggle");
    expect(toggleEntry?.pressed).toBe(false);
    expect(toggleEntry?.actions).toEqual(["setPressed"]);

    const inputEntry = snapshot.find((entry) => entry.label === "Demo input");
    expect(inputEntry?.component).toBe("input");
    expect(inputEntry?.value).toBe("hello");
    expect(inputEntry?.actions).toEqual(["setValue", "clear"]);
    expect(input.element.getAttribute("aria-controls")).toBe("demo-results");
    expect(input.element.getAttribute("aria-expanded")).toBe("true");
    expect(input.element.getAttribute("aria-autocomplete")).toBe("list");
    expect(input.element.hasAttribute("data-filled")).toBe(true);

    const buttonEntry = snapshot.find(
      (entry) => entry.component === "button" && entry.label === "Press me",
    );
    expect(buttonEntry?.actions).toEqual(["press"]);

    const segmentedEntry = snapshot.find(
      (entry) => entry.label === "File kind",
    );
    expect(segmentedEntry?.component).toBe("segmented-control");
    expect(segmentedEntry?.value).toBe("all");
    expect(segmentedEntry?.actions).toEqual(["setValue"]);
    expect(segmentedEntry?.items?.map((item) => item.value)).toEqual([
      "all",
      "image",
    ]);

    const dialogEntry = snapshot.find((entry) => entry.component === "dialog");
    expect(dialogEntry?.open).toBe(true);
    expect(dialogEntry?.actions).toEqual(["setOpen", "press"]);
    expect(dialogEntry?.text).toEqual(["Dialog Title"]);
    expect(dialogEntry?.buttons).toContain("Dialog action");

    const queryToggle = await agent.query({ kind: "toggle", text: "Pin Demo" });
    expect(Array.isArray(queryToggle)).toBe(true);
    expect(
      (queryToggle as Array<{ label?: string }>).map((entry) => entry.label),
    ).toEqual(["Pin Demo"]);

    const toggleResult = await agent.act({
      steps: [{ ref: toggleEntry!.ref, action: "setPressed", args: [true] }],
    });
    expect(toggleResult.ok).toBe(true);
    expect(togglePressed).toBe(true);
    expect(toggle.element.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.element.hasAttribute("data-pressed")).toBe(true);

    const inputResult = await agent.act({
      steps: [{ ref: inputEntry!.ref, action: "setValue", args: ["world"] }],
    });
    expect(inputResult.ok).toBe(true);
    expect((input.element as HTMLInputElement).value).toBe("world");
    expect(input.element.hasAttribute("data-filled")).toBe(true);

    const clearResult = await agent.act({
      steps: [{ ref: inputEntry!.ref, action: "clear" }],
    });
    expect(clearResult.ok).toBe(true);
    expect((input.element as HTMLInputElement).value).toBe("");
    expect(input.element.hasAttribute("data-filled")).toBe(false);

    const buttonResult = await agent.act({
      steps: [{ ref: buttonEntry!.ref, action: "press" }],
    });
    expect(buttonResult.ok).toBe(true);
    expect(buttonPressed).toBe(1);

    const segmentedResult = await agent.act({
      steps: [
        { ref: segmentedEntry!.ref, action: "setValue", args: ["image"] },
      ],
    });
    expect(segmentedResult.ok).toBe(true);
    expect(segmentValue).toBe("image");
    expect(
      segmented.element.querySelector('[role="radio"][aria-checked="true"]')
        ?.textContent,
    ).toBe("image");

    const dialogPressResult = await agent.act({
      steps: [
        { ref: dialogEntry!.ref, action: "press", args: ["Dialog action"] },
      ],
    });
    expect(dialogPressResult.ok).toBe(true);
    expect(dialogButtonPressed).toBe(1);

    const dialogResult = await agent.act({
      steps: [{ ref: dialogEntry!.ref, action: "setOpen", args: [false] }],
    });
    expect(dialogResult.ok).toBe(true);
    expect(dialogOpen).toBe(false);
    expect((dialog.instance.get() as { open: boolean }).open).toBe(false);
    expect(dialog.content).toHaveLength(0);

    dialogButton.destroy();
    toggle.destroy();
    input.destroy();
    button.destroy();
    segmented.destroy();
    dialog.destroy();
    root.remove();
  });
});

describe("vanilla primitive attribute composition", () => {
  it("merges authored class/style/data attributes with primitive state attributes", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let toggle!: ReturnType<typeof mountVanillaToggle>;
    toggle = mountVanillaToggle({
      ariaLabel: "Merged toggle",
      className: "authored-base",
      pressed: false,
      attributes: {
        className: "authored-extra",
        "data-testid": "merged-toggle",
        style: "color: red; opacity: 0.5",
      },
      onPressedChange: (pressed) => toggle.update({ pressed }),
    });
    root.appendChild(toggle.element);

    expect(toggle.element.classList.contains("authored-base")).toBe(true);
    expect(toggle.element.classList.contains("authored-extra")).toBe(true);
    expect(toggle.element.getAttribute("data-slot")).toBe("toggle");
    expect(toggle.element.getAttribute("data-testid")).toBe("merged-toggle");
    expect(toggle.element.getAttribute("class")).toContain("authored-base");
    expect(toggle.element.getAttribute("class")).toContain("authored-extra");
    expect(toggle.element.getAttribute("style")).toContain("color");
    expect(toggle.element.getAttribute("style")).toContain("opacity");

    toggle.update({
      className: "authored-next",
      pressed: true,
      attributes: {
        "data-testid": "merged-toggle-updated",
        style: "color: blue",
      },
    });
    expect(toggle.element.classList.contains("authored-next")).toBe(true);
    expect(toggle.element.classList.contains("authored-base")).toBe(false);
    expect(toggle.element.getAttribute("data-slot")).toBe("toggle");
    expect(toggle.element.getAttribute("data-pressed")).toBe("");
    expect(toggle.element.getAttribute("data-testid")).toBe(
      "merged-toggle-updated",
    );
    expect(toggle.element.getAttribute("style")).toContain("blue");
    expect(toggle.element.hasAttribute("aria-pressed")).toBe(true);

    await Promise.resolve();
    const entry = agent
      .snapshot()
      .find((item) => item.label === "Merged toggle");
    const result = await agent.act({
      steps: [{ ref: entry!.ref, action: "setPressed", args: [false] }],
    });
    expect(result.ok).toBe(true);
    // The agent's state update keeps authored data/class/style attributes.
    expect(toggle.element.hasAttribute("data-pressed")).toBe(false);
    expect(toggle.element.getAttribute("data-testid")).toBe(
      "merged-toggle-updated",
    );
    expect(toggle.element.classList.contains("authored-next")).toBe(true);
    expect(toggle.element.getAttribute("data-slot")).toBe("toggle");

    toggle.setAttributes({ "data-only": "kept" });
    expect(toggle.element.getAttribute("data-only")).toBe("kept");
    expect(toggle.element.hasAttribute("data-testid")).toBe(false);
    expect(toggle.element.classList.contains("authored-next")).toBe(true);

    toggle.destroy();
    root.remove();
  });
});

describe("vanilla segmented control dynamic items", () => {
  it("paints icon content with canonical styling and updates content in place", () => {
    const segmented = mountVanillaSegmentedControl({
      ariaLabel: "View",
      value: "cards",
      className: "rounded-[var(--sat-radius-sm)]",
      items: [
        { value: "cards", text: "Cards", icon: "layout-grid" },
        { value: "list", text: "List", icon: "list", iconOnly: true },
      ],
    });
    document.body.appendChild(segmented.element);

    expect(segmented.element.className).toContain("border");
    expect(segmented.element.className).toContain("rounded-");
    const indicator = segmented.element.firstElementChild as HTMLElement;
    expect(indicator.className).toContain("pointer-events-none");

    const cards = segmented.items.get("cards")!;
    const list = segmented.items.get("list")!;
    expect(cards.className).toContain("h-6");
    expect(cards.querySelector("svg")).not.toBeNull();
    expect(cards.textContent).toBe("Cards");
    expect(cards.querySelector(".sr-only")).toBeNull();
    expect(list.querySelector("svg")).not.toBeNull();
    expect(list.getAttribute("aria-label")).toBe("List");
    expect(list.querySelector(".sr-only")?.textContent).toBe("List");

    segmented.update({
      items: [
        { value: "cards", text: "Card view", icon: "list" },
        {
          value: "list",
          text: "Row view",
          icon: "layout-grid",
          iconOnly: false,
        },
      ],
    });
    expect(segmented.items.get("cards")).toBe(cards);
    expect(cards.querySelector("svg")).not.toBeNull();
    expect(cards.textContent).toBe("Card view");
    expect(cards.querySelector(".sr-only")).toBeNull();
    expect(list.querySelector("svg")).not.toBeNull();
    expect(list.querySelector(".sr-only")).toBeNull();
    expect(list.getAttribute("aria-label")).toBeNull();
    expect(list.textContent).toBe("Row view");

    segmented.destroy();
    segmented.element.remove();
  });

  it("updates item values, labels, disabled state and order without recreation", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);
    let value: string | null = "all";
    const segmented = mountVanillaSegmentedControl({
      ariaLabel: "Dynamic kind",
      value: "all",
      items: [
        { value: "all", text: "All" },
        { value: "image", text: "Images" },
      ],
      onValueChange: (next) => {
        value = next;
        segmented.update({ value: next });
      },
    });
    root.appendChild(segmented.element);
    const allButton = segmented.items.get("all")!;

    segmented.update({
      items: [
        { value: "image", text: "Pictures" },
        { value: "all", text: "Everything" },
        { value: "doc", text: "Docs", disabled: true },
      ],
    });
    expect([...segmented.items.keys()]).toEqual(["image", "all", "doc"]);
    expect(segmented.items.get("all")).toBe(allButton);
    expect(allButton.textContent).toBe("Everything");
    expect(
      [...segmented.element.querySelectorAll("button")].map(
        (b) => b.textContent,
      ),
    ).toEqual(["Pictures", "Everything", "Docs"]);
    expect(segmented.items.get("doc")!.hasAttribute("disabled")).toBe(true);
    expect(
      segmented.element.querySelector('[role="radio"][aria-checked="true"]')
        ?.textContent,
    ).toBe("Everything");

    await Promise.resolve();
    const entry = agent
      .snapshot()
      .find((item) => item.label === "Dynamic kind");
    expect(entry?.items?.map((item) => item.value)).toEqual([
      "image",
      "all",
      "doc",
    ]);
    const result = await agent.act({
      steps: [{ ref: entry!.ref, action: "setValue", args: ["image"] }],
    });
    expect(result.ok).toBe(true);
    expect(value).toBe("image");
    expect(
      segmented.element.querySelector('[role="radio"][aria-checked="true"]')
        ?.textContent,
    ).toBe("Pictures");

    segmented.update({
      items: [
        { value: "image", text: "Pictures" },
        { value: "doc", text: "Docs", disabled: false },
      ],
    });
    expect(segmented.items.get("doc")!.hasAttribute("disabled")).toBe(false);
    expect(
      segmented.element
        .querySelectorAll('[data-option-input="doc"]')[0]
        ?.hasAttribute("disabled"),
    ).toBe(false);

    segmented.update({ items: [{ value: "image", text: "Pictures" }] });
    expect([...segmented.items.keys()]).toEqual(["image"]);
    expect(segmented.element.querySelectorAll("button")).toHaveLength(1);
    await Promise.resolve();
    const trimmed = agent
      .snapshot()
      .find((item) => item.label === "Dynamic kind");
    expect(trimmed?.items?.map((item) => item.value)).toEqual(["image"]);

    segmented.destroy();
    root.remove();
  });
});

describe("vanilla dialog portal, focus and cleanup", () => {
  it("portals content and backdrop into the container, focuses content and cleans up", async () => {
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    const trigger = document.createElement("button");
    trigger.textContent = "Open trigger";
    document.body.appendChild(trigger);
    document.body.appendChild(container);
    trigger.focus();
    const changes: Array<[boolean, boolean]> = [];
    let dialogOpen = true;
    const dialog = mountVanillaDialog({
      open: true,
      container,
      modal: true,
      className: "dialog-base",
      overlayClassName: "overlay-base",
      contentAttributes: {
        className: "dialog-extra",
        style: "color: red",
        "data-dialog": "yes",
      },
      overlayAttributes: {
        className: "overlay-extra",
        "data-overlay": "yes",
      },
      onContentChange: (content, backdrop) => {
        changes.push([Boolean(content), Boolean(backdrop)]);
        if (content && !content.querySelector(".focus-target")) {
          const focusTarget = document.createElement("button");
          focusTarget.className = "focus-target";
          focusTarget.textContent = "Focus target";
          content.appendChild(focusTarget);
        }
      },
      onOpenChange: (next) => {
        dialogOpen = next;
        dialog.setOpen(next);
      },
    });

    const content = dialog.content[0]!;
    const backdrop = dialog.backdrop[0]!;
    expect(content.parentElement).toBe(container);
    expect(backdrop.parentElement).toBe(container);
    expect(container.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(content.classList.contains("dialog-base")).toBe(true);
    expect(content.classList.contains("dialog-extra")).toBe(true);
    expect(content.getAttribute("data-dialog")).toBe("yes");
    expect(content.getAttribute("style")).toContain("red");
    expect(backdrop.classList.contains("overlay-base")).toBe(true);
    expect(backdrop.classList.contains("overlay-extra")).toBe(true);
    expect(backdrop.getAttribute("data-overlay")).toBe("yes");

    await Promise.resolve();
    await Promise.resolve();
    expect(document.activeElement).toBe(content.querySelector(".focus-target"));

    await Promise.resolve();
    const entry = agent.snapshot().find((item) => item.component === "dialog");
    const closeResult = await agent.act({
      steps: [{ ref: entry!.ref, action: "setOpen", args: [false] }],
    });
    expect(closeResult.ok).toBe(true);
    expect(dialogOpen).toBe(false);
    expect(dialog.content).toHaveLength(0);
    expect(dialog.backdrop).toHaveLength(0);
    expect(container.children).toHaveLength(0);
    expect(changes.at(-1)).toEqual([false, false]);

    dialog.update({
      className: "dialog-next",
      overlayClassName: "overlay-next",
    });
    dialog.setOpen(true);
    expect(dialog.content).toHaveLength(1);
    expect(dialog.backdrop).toHaveLength(1);
    expect(container.children).toHaveLength(2);
    const reopenedContent = dialog.content[0]!;
    expect(reopenedContent.classList.contains("dialog-next")).toBe(true);
    expect(reopenedContent.classList.contains("dialog-base")).toBe(false);
    expect(reopenedContent.classList.contains("dialog-extra")).toBe(true);
    expect(dialog.backdrop[0]!.classList.contains("overlay-next")).toBe(true);
    expect(dialog.backdrop[0]!.classList.contains("overlay-base")).toBe(false);
    expect(dialog.backdrop[0]!.classList.contains("overlay-extra")).toBe(true);

    dialog.destroy();
    expect(container.children).toHaveLength(0);
    expect(changes.at(-1)).toEqual([false, false]);
    trigger.remove();
    container.remove();
  });
});

describe("vanilla menu, tooltip, and progress agent parity", () => {
  it("exposes menu items, open/close, Escape, and action invocation", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    const actions: string[] = [];
    let open = false;
    const menu = mountVanillaMenu({
      ariaLabel: "Vault actions",
      open: false,
      container: root,
      items: [
        { value: "vault-b", label: "Vault B" },
        { kind: "separator" },
        { value: "change", label: "Change vault…" },
      ],
      onAction: (value) => {
        actions.push(value);
      },
      onOpenChange: (next) => {
        open = next;
        menu.setOpen(next);
      },
    });
    menu.trigger!.textContent = "Vault A";
    root.appendChild(menu.trigger!);
    await Promise.resolve();

    expect(menu.content).toBeNull();
    const closedEntry = agent
      .snapshot()
      .find((entry) => entry.component === "menu");
    expect(closedEntry).toBeDefined();
    expect(closedEntry?.open).toBe(false);

    const openResult = await agent.act({
      steps: [{ ref: closedEntry!.ref, action: "setOpen", args: [true] }],
    });
    expect(openResult.ok).toBe(true);
    expect(open).toBe(true);
    expect(menu.content).not.toBeNull();
    expect(menu.content!.querySelectorAll('[role="menuitem"]')).toHaveLength(2);

    const openEntry = agent
      .snapshot()
      .find((entry) => entry.component === "menu");
    expect(openEntry?.open).toBe(true);

    const item = [
      ...menu.content!.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((el) => el.textContent === "Vault B");
    expect(item).toBeDefined();
    item!.click();
    await Promise.resolve();
    expect(actions).toEqual(["vault-b"]);
    expect(open).toBe(false);
    expect(menu.content).toBeNull();

    // Dynamic update + Escape dismissal
    menu.update({
      items: [
        { value: "rename", label: "Rename note" },
        { value: "close", label: "Close tab", destructive: true },
      ],
    });
    menu.setOpen(true);
    await Promise.resolve();
    expect(menu.content!.textContent).toContain("Rename note");
    expect(menu.content!.textContent).toContain("Close tab");
    menu.content!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await Promise.resolve();
    expect(open).toBe(false);
    expect(menu.content).toBeNull();

    menu.destroy();
    root.remove();
  });

  it("mounts tooltip content lazily and cleans up on destroy", async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);

    const btn = mountVanillaButton({
      type: "button",
      ariaLabel: "Reset zoom",
    });
    btn.element.textContent = "120%";
    root.appendChild(btn.element);

    const tooltip = mountVanillaTooltip({
      triggerEl: btn.element,
      text: "Reset app zoom (Ctrl+0)",
      open: false,
      container: root,
    });
    expect(tooltip.content?.getAttribute("role")).toBe("tooltip");
    expect(tooltip.content?.hasAttribute("hidden")).toBe(true);
    expect(btn.element.getAttribute("aria-label")).toBe("Reset zoom");
    expect(btn.element.getAttribute("data-slot")).toBe("button");

    tooltip.update({ open: true });
    await Promise.resolve();
    expect(tooltip.content?.hasAttribute("hidden")).toBe(false);
    expect(tooltip.content?.textContent).toBe("Reset app zoom (Ctrl+0)");

    tooltip.update({ text: "Reset zoom" });
    expect(tooltip.content?.textContent).toBe("Reset zoom");

    tooltip.destroy();
    expect(tooltip.content).toBeNull();
    btn.destroy();
    root.remove();
  });

  it("exposes tooltip open state and setOpen through the agent surface", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.setAttribute("aria-label", "Reset zoom");
    trigger.textContent = "120%";
    root.appendChild(trigger);

    let open = false;
    const tooltip = mountVanillaTooltip({
      triggerEl: trigger,
      text: "Reset app zoom (Ctrl+0)",
      open: false,
      container: root,
      onOpenChange: (next) => {
        open = next;
        tooltip.update({ open: next });
      },
    });
    await Promise.resolve();

    const entry = agent.snapshot().find((item) => item.component === "tooltip");
    expect(entry).toBeDefined();
    expect(entry?.label).toBe("Reset zoom");
    expect(entry?.open).toBe(false);
    expect(entry?.actions).toEqual(["setOpen", "press"]);

    const result = await agent.act({
      steps: [{ ref: entry!.ref, action: "setOpen", args: [true] }],
    });
    expect(result.ok).toBe(true);
    expect(open).toBe(true);
    expect(tooltip.content?.hasAttribute("hidden")).toBe(false);

    tooltip.destroy();
    root.remove();
  });

  it("mounts progress bar with live ARIA value updates and agent visibility", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    const progress = mountVanillaProgress({
      ariaLabel: "Vault indexing",
      value: 40,
      min: 0,
      max: 100,
    });
    root.appendChild(progress.element);
    await Promise.resolve();

    expect(progress.element.getAttribute("role")).toBe("progressbar");
    expect(progress.element.getAttribute("aria-valuenow")).toBe("40");
    expect(progress.indicatorEl.style.width).toBe("40%");

    const entry = agent
      .snapshot()
      .find((item) => item.component === "progress");
    expect(entry?.label).toBe("Vault indexing");

    progress.update({ value: 85 });
    expect(progress.element.getAttribute("aria-valuenow")).toBe("85");
    expect(progress.indicatorEl.style.width).toBe("85%");

    progress.destroy();
    root.remove();
  });
});

describe("vanilla switch, checkbox, slider, select, and popover agent parity", () => {
  it("exposes switch state, ARIA role, toggle action, and cleanup", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let checked = false;
    const sw = mountVanillaSwitch({
      ariaLabel: "Enable snippet",
      checked: false,
      onCheckedChange: (next) => {
        checked = next;
        sw.update({ checked: next });
      },
    });
    root.appendChild(sw.element);
    await Promise.resolve();

    expect(sw.element.getAttribute("role")).toBe("switch");
    expect(sw.element.getAttribute("aria-checked")).toBe("false");

    const entry = agent
      .snapshot()
      .find((item) => item.label === "Enable snippet");
    expect(entry?.component).toBe("switch");
    expect(entry?.checked).toBe(false);

    const res = await agent.act({
      steps: [{ ref: entry!.ref, action: "setChecked", args: [true] }],
    });
    expect(res.ok).toBe(true);
    expect(checked).toBe(true);
    expect(sw.element.getAttribute("aria-checked")).toBe("true");
    expect(sw.element.hasAttribute("data-checked")).toBe(true);

    sw.update({ disabled: true });
    expect(sw.element.hasAttribute("disabled")).toBe(true);

    sw.destroy();
    root.remove();
  });

  it("exposes checkbox checked and indeterminate states with agent parity", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let checked: boolean | "indeterminate" = "indeterminate";
    const cb = mountVanillaCheckbox({
      ariaLabel: "Select row",
      checked: "indeterminate",
      onCheckedChange: (next) => {
        checked = next;
        cb.update({ checked: next });
      },
    });
    root.appendChild(cb.element);
    await Promise.resolve();

    expect(cb.element.getAttribute("role")).toBe("checkbox");
    expect(cb.element.getAttribute("aria-checked")).toBe("mixed");

    const entry = agent.snapshot().find((item) => item.label === "Select row");
    expect(entry?.component).toBe("checkbox");

    const res = await agent.act({
      steps: [{ ref: entry!.ref, action: "setChecked", args: [true] }],
    });
    expect(res.ok).toBe(true);
    expect(checked).toBe(true);
    expect(cb.element.getAttribute("aria-checked")).toBe("true");

    cb.destroy();
    root.remove();
  });

  it("exposes slider live updates, keyboard stepping, and agent setValue", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let value = 16;
    const slider = mountVanillaSlider({
      ariaLabel: "Editor font size",
      value: 16,
      min: 12,
      max: 24,
      step: 1,
      onValueChange: (next) => {
        value = next;
        slider.update({ value: next });
      },
    });
    root.appendChild(slider.element);
    await Promise.resolve();

    expect(slider.thumbInputEl.getAttribute("role")).toBe("slider");
    expect(slider.thumbInputEl.getAttribute("aria-label")).toBe(
      "Editor font size",
    );
    expect(slider.thumbInputEl.value).toBe("16");

    const entry = agent
      .snapshot()
      .find((item) => item.label === "Editor font size");
    expect(entry?.component).toBe("slider");

    const res = await agent.act({
      steps: [{ ref: entry!.ref, action: "setValue", args: [20] }],
    });
    expect(res.ok).toBe(true);
    expect(value).toBe(20);
    expect(slider.thumbInputEl.value).toBe("20");

    slider.thumbInputEl.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await Promise.resolve();
    expect(value).toBe(21);

    slider.destroy();
    root.remove();
  });

  it("exposes select trigger, dynamic items, Escape, and agent selection", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let value: string | null = "dark";
    let open = false;
    const select = mountVanillaSelect({
      ariaLabel: "Base color scheme",
      value: "dark",
      open: false,
      container: root,
      items: [
        { value: "dark", label: "Dark" },
        { value: "light", label: "Light" },
        { value: "nord", label: "Nord" },
      ],
      onValueChange: (next) => {
        value = next;
        select.update({ value: next });
      },
      onOpenChange: (next) => {
        open = next;
        select.setOpen(next);
      },
    });
    root.appendChild(select.trigger);
    await Promise.resolve();

    expect(select.trigger.getAttribute("role")).toBe("combobox");
    expect(select.valueEl.textContent).toBe("Dark");
    expect(select.content).toBeNull();

    const entry = agent
      .snapshot()
      .find((item) => item.label === "Base color scheme");
    expect(entry?.component).toBe("select");

    const openRes = await agent.act({
      steps: [{ ref: entry!.ref, action: "setOpen", args: [true] }],
    });
    expect(openRes.ok).toBe(true);
    expect(open).toBe(true);
    expect(select.content).not.toBeNull();
    expect(select.content!.querySelectorAll('[role="option"]')).toHaveLength(3);

    const pickRes = await agent.act({
      steps: [{ ref: entry!.ref, action: "setValue", args: ["nord"] }],
    });
    expect(pickRes.ok).toBe(true);
    expect(value).toBe("nord");
    expect(select.valueEl.textContent).toBe("Nord");

    select.update({
      items: [
        { value: "nord", label: "Nord Theme" },
        { value: "solar", label: "Solarized" },
      ],
    });
    expect(select.valueEl.textContent).toBe("Nord Theme");

    select.setOpen(true);
    await Promise.resolve();
    select.content!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await Promise.resolve();
    expect(open).toBe(false);
    expect(select.content).toBeNull();

    select.destroy();
    root.remove();
  });

  it("exposes popover lazy portal content, Escape dismissal, and cleanup", async () => {
    const agent = createAgent({ allow: () => true });
    const root = document.createElement("div");
    document.body.appendChild(root);

    let open = false;
    const popover = mountVanillaPopover({
      ariaLabel: "Font picker",
      open: false,
      container: root,
      onContentChange: (content) => {
        if (content && !content.querySelector("input")) {
          const input = document.createElement("input");
          input.setAttribute("aria-label", "Search fonts");
          content.appendChild(input);
        }
      },
      onOpenChange: (next) => {
        open = next;
        popover.setOpen(next);
      },
    });
    popover.trigger.textContent = "Default";
    root.appendChild(popover.trigger);
    await Promise.resolve();

    expect(popover.content).toBeNull();
    const entry = agent.snapshot().find((item) => item.component === "popover");
    expect(entry?.open).toBe(false);

    const openRes = await agent.act({
      steps: [{ ref: entry!.ref, action: "setOpen", args: [true] }],
    });
    expect(openRes.ok).toBe(true);
    expect(open).toBe(true);
    expect(popover.content).not.toBeNull();
    expect(popover.content!.querySelector("input")).not.toBeNull();

    popover.content!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await Promise.resolve();
    expect(open).toBe(false);
    expect(popover.content).toBeNull();

    popover.destroy();
    root.remove();
  });
});

describe("vanilla primitive default root classes and style objects", () => {
  it("preserves default root classes when className is explicitly undefined", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);

    const sw = mountVanillaSwitch({ className: undefined });
    const cb = mountVanillaCheckbox({ className: undefined });
    const slider = mountVanillaSlider({ className: undefined });
    const progress = mountVanillaProgress({ className: undefined });
    root.append(sw.element, cb.element, slider.element, progress.element);

    expect(sw.element.className).toContain("relative inline-block h-5 w-9");
    expect(sw.thumbEl.className).toContain("absolute top-1/2 left-0");
    expect(cb.element.className).toContain("peer h-[18px] w-[18px]");
    expect(slider.element.className).toContain(
      "relative flex w-full touch-none",
    );
    expect(progress.element.className).toContain("flex flex-col gap-1");

    sw.destroy();
    expect(sw.element.isConnected).toBe(false);
    expect(root.contains(sw.element)).toBe(false);
    cb.destroy();
    slider.destroy();
    progress.destroy();
    root.remove();
  });

  it("normalizes camelCase style object keys to CSS properties", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const toggle = mountVanillaToggle({
      ariaLabel: "Accent swatch",
      pressed: false,
      attributes: {
        style: { backgroundColor: "#7c3aed", fontSize: "12px" },
      },
    });
    root.appendChild(toggle.element);

    expect(toggle.element.getAttribute("style")).toContain("background-color");
    expect(toggle.element.getAttribute("style")).not.toContain(
      "backgroundcolor",
    );
    expect(toggle.element.style.backgroundColor).not.toBe("");
    expect(toggle.element.style.fontSize).not.toBe("");

    toggle.update({
      attributes: { style: { backgroundColor: "#2563eb" } },
    });
    expect(toggle.element.style.backgroundColor).not.toBe("");
    expect(toggle.element.getAttribute("style")).not.toContain("font-size");

    toggle.destroy();
    root.remove();
  });
});
