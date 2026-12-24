import { describe, expect, it } from "vitest";
import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  mountVanillaSegmentedControl,
  mountVanillaToggle,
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

    const buttonEntry = snapshot.find((entry) => entry.component === "button" && entry.label === "Press me");
    expect(buttonEntry?.actions).toEqual(["press"]);

    const segmentedEntry = snapshot.find((entry) => entry.label === "File kind");
    expect(segmentedEntry?.component).toBe("segmented-control");
    expect(segmentedEntry?.value).toBe("all");
    expect(segmentedEntry?.actions).toEqual(["setValue"]);
    expect(segmentedEntry?.items?.map((item) => item.value)).toEqual(["all", "image"]);

    const dialogEntry = snapshot.find((entry) => entry.component === "dialog");
    expect(dialogEntry?.open).toBe(true);
    expect(dialogEntry?.actions).toEqual(["setOpen", "press"]);
    expect(dialogEntry?.text).toEqual(["Dialog Title"]);
    expect(dialogEntry?.buttons).toContain("Dialog action");

    const queryToggle = await agent.query({ kind: "toggle", text: "Pin Demo" });
    expect(Array.isArray(queryToggle)).toBe(true);
    expect((queryToggle as Array<{ label?: string }>).map((entry) => entry.label)).toEqual(["Pin Demo"]);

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
      steps: [{ ref: segmentedEntry!.ref, action: "setValue", args: ["image"] }],
    });
    expect(segmentedResult.ok).toBe(true);
    expect(segmentValue).toBe("image");
    expect(
      segmented.element.querySelector('[role="radio"][aria-checked="true"]')?.textContent,
    ).toBe("image");

    const dialogPressResult = await agent.act({
      steps: [{ ref: dialogEntry!.ref, action: "press", args: ["Dialog action"] }],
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
    expect([...segmented.element.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Pictures",
      "Everything",
      "Docs",
    ]);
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
      segmented.element.querySelectorAll('[data-option-input="doc"]')[0]?.hasAttribute(
        "disabled",
      ),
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
    expect(document.activeElement).toBe(
      content.querySelector(".focus-target"),
    );

    await Promise.resolve();
    const entry = agent
      .snapshot()
      .find((item) => item.component === "dialog");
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
