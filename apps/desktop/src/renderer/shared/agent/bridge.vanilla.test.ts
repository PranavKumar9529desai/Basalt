import { describe, expect, it } from "vitest";
import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  mountVanillaSegmentedControl,
  mountVanillaToggle,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { ensureUiBridge, uiAct, uiQuery, uiSnapshot } from "./bridge";

describe("vanilla controls through the UI SDK bridge tools", () => {
  it("keeps the same snapshot, query and act surface as mounted React primitives", async () => {
    ensureUiBridge(true);
    const root = document.createElement("div");
    document.body.appendChild(root);

    let pinned = false;
    const toggle = mountVanillaToggle({
      ariaLabel: "Pin Vanilla Command",
      pressed: false,
      onPressedChange: (next) => {
        pinned = next;
        toggle.update({ pressed: next });
      },
    });
    root.appendChild(toggle.element);

    const input = mountVanillaInput({
      ariaLabel: "Vanilla prompt",
      value: "query",
      attributes: {
        "aria-controls": "vanilla-results",
        "aria-expanded": true,
        "aria-autocomplete": "list",
      },
      onValueChange: (value) => input.update({ value }),
    });
    root.appendChild(input.element);

    let pressedButton = 0;
    const button = mountVanillaButton({
      onClick: () => {
        pressedButton += 1;
      },
    });
    button.element.textContent = "Vanilla row";
    root.appendChild(button.element);

    let kind: string | null = "all";
    const segmented = mountVanillaSegmentedControl({
      ariaLabel: "File kind",
      value: "all",
      items: [
        { value: "all", text: "all" },
        { value: "image", text: "image" },
      ],
      onValueChange: (next) => {
        kind = next;
        segmented.update({ value: next });
      },
    });
    root.appendChild(segmented.element);

    let dialogOpen = true;
    const dialog = mountVanillaDialog({
      open: true,
      className: "vanilla-dialog",
      overlayClassName: "vanilla-overlay",
      onOpenChange: (open) => {
        dialogOpen = open;
        dialog.setOpen(open);
      },
    });
    root.appendChild(dialog.content[0]!);
    const dialogButton = mountVanillaButton({
      onClick: () => {},
    });
    dialogButton.element.textContent = "Dialog action";
    dialog.content[0]!.appendChild(dialogButton.element);
    await Promise.resolve();

    const snapshot = uiSnapshot(50);
    expect(snapshot.items.map((entry) => entry.component)).toEqual(
      expect.arrayContaining(["toggle", "input", "button", "segmented-control", "dialog"]),
    );

    const toggleEntry = snapshot.items.find((entry) => entry.label === "Pin Vanilla Command");
    expect(toggleEntry).toMatchObject({
      component: "toggle",
      actions: ["setPressed"],
      pressed: false,
    });

    const inputEntry = snapshot.items.find((entry) => entry.label === "Vanilla prompt");
    expect(inputEntry).toMatchObject({
      component: "input",
      actions: ["setValue", "clear"],
      value: "query",
    });

    const buttonEntry = snapshot.items.find(
      (entry) => entry.component === "button" && entry.label === "Vanilla row",
    );
    expect(buttonEntry?.actions).toEqual(["press"]);

    const segmentedEntry = snapshot.items.find((entry) => entry.label === "File kind");
    expect(segmentedEntry).toMatchObject({
      component: "segmented-control",
      actions: ["setValue"],
      value: "all",
    });
    expect(segmentedEntry?.items?.map((item) => item.value)).toEqual(["all", "image"]);

    const dialogEntry = snapshot.items.find((entry) => entry.component === "dialog");
    expect(dialogEntry?.open).toBe(true);
    expect(dialogEntry?.actions).toEqual(["setOpen", "press"]);

    const query = await uiQuery({ kind: "toggle", text: "Pin Vanilla" });
    expect(query.items.map((entry) => entry.label)).toEqual(["Pin Vanilla Command"]);

    const toggleAct = await uiAct({
      steps: [{ ref: toggleEntry!.ref, action: "setPressed", args: [true] }],
    });
    expect(toggleAct.ok).toBe(true);
    expect(pinned).toBe(true);
    expect(toggle.element.getAttribute("aria-pressed")).toBe("true");

    const inputAct = await uiAct({
      steps: [{ ref: inputEntry!.ref, action: "setValue", args: ["updated"] }],
    });
    expect(inputAct.ok).toBe(true);
    expect((input.element as HTMLInputElement).value).toBe("updated");

    const buttonAct = await uiAct({
      steps: [{ ref: buttonEntry!.ref, action: "press" }],
    });
    expect(buttonAct.ok).toBe(true);
    expect(pressedButton).toBe(1);

    const segmentedAct = await uiAct({
      steps: [{ ref: segmentedEntry!.ref, action: "setValue", args: ["image"] }],
    });
    expect(segmentedAct.ok).toBe(true);
    expect(kind).toBe("image");

    const dialogAct = await uiAct({
      steps: [{ ref: dialogEntry!.ref, action: "setOpen", args: [false] }],
    });
    expect(dialogAct.ok).toBe(true);
    expect(dialogOpen).toBe(false);
    expect(dialog.content).toHaveLength(0);

    toggle.destroy();
    input.destroy();
    button.destroy();
    segmented.destroy();
    dialogButton.destroy();
    dialog.destroy();
    root.remove();
  });
});
