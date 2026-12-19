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
