// @vitest-environment jsdom
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  mountDrawingActionBanner,
  mountDrawingConflictBanner,
  mountDrawingHeaderActions,
  type DrawingHeaderActionsOptions,
} from "./drawingChrome";

const cleanups: Array<() => void> = [];

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
});

function findEntry(
  agent: ReturnType<typeof createAgent>,
  label: string,
  component?: string,
) {
  return agent
    .snapshot()
    .find(
      (entry) =>
        entry.label === label &&
        (component === undefined || entry.component === component),
    );
}

function mountHeader(viewMode: "canvas" | "raw" = "canvas") {
  const calls: string[] = [];
  const options: DrawingHeaderActionsOptions = {
    viewMode,
    onToggleViewMode: () => calls.push("toggle-view-mode"),
    onExportSvg: () => calls.push("export-svg"),
    onExportPng: () => calls.push("export-png"),
    onZoomToFit: () => calls.push("zoom-to-fit"),
    onLoadLibraryFromUrl: () => calls.push("load-library"),
  };
  const handle = mountDrawingHeaderActions(options);
  document.body.appendChild(handle.element);
  cleanups.push(() => handle.destroy());
  return { handle, calls };
}

describe("Drawing chrome agent parity", () => {
  it("exposes the settings menu and all canvas-mode actions", async () => {
    const { handle, calls } = mountHeader("canvas");
    await Promise.resolve();
    const agent = createAgent({ allow: () => true });

    const closed = findEntry(agent, "Drawing settings", "menu");
    expect(closed).toBeDefined();
    expect(closed?.open).toBe(false);

    const opened = await agent.act({
      steps: [{ ref: closed!.ref, action: "setOpen", args: [true] }],
    });
    expect(opened.ok).toBe(true);
    await Promise.resolve();

    const open = findEntry(agent, "Drawing settings", "menu");
    expect(open?.open).toBe(true);
    expect(open?.buttons).toEqual(
      expect.arrayContaining([
        "Raw Markdown",
        "Zoom to fit",
        "Export SVG",
        "Export PNG",
        "Load from URL",
      ]),
    );

    const items = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ];
    const clickItem = async (label: string) => {
      const trigger = handle.trigger!;
      if (document.querySelector('[role="menu"]') === null) {
        trigger.click();
        await Promise.resolve();
      }
      const item = [
        ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ].find((el) => el.textContent === label);
      expect(item, label).toBeDefined();
      item!.click();
      await Promise.resolve();
    };

    expect(items).toHaveLength(5);
    await clickItem("Zoom to fit");
    await clickItem("Export SVG");
    await clickItem("Export PNG");
    await clickItem("Load from URL");
    await clickItem("Raw Markdown");
    expect(calls).toEqual([
      "zoom-to-fit",
      "export-svg",
      "export-png",
      "load-library",
      "toggle-view-mode",
    ]);
  });

  it("switches the toggle label to Canvas in raw mode", async () => {
    const { handle } = mountHeader("raw");
    await Promise.resolve();
    const agent = createAgent({ allow: () => true });
    const closed = findEntry(agent, "Drawing settings", "menu");
    expect(closed).toBeDefined();
    const opened = await agent.act({
      steps: [{ ref: closed!.ref, action: "setOpen", args: [true] }],
    });
    expect(opened.ok).toBe(true);
    await Promise.resolve();
    const open = findEntry(agent, "Drawing settings", "menu");
    expect(open?.buttons).toEqual(["Canvas"]);

    handle.update({ viewMode: "canvas" });
    await Promise.resolve();
    const updated = findEntry(agent, "Drawing settings", "menu");
    expect(updated?.buttons).toEqual(
      expect.arrayContaining(["Raw Markdown", "Export SVG", "Load from URL"]),
    );
  });

  it("exposes conflict and action banner buttons to the agent", async () => {
    const calls: string[] = [];
    const conflict = mountDrawingConflictBanner({
      onKeepMine: () => calls.push("keep"),
      onReload: () => calls.push("reload"),
    });
    const action = mountDrawingActionBanner({
      message: "Failed to export SVG: boom",
      tone: "error",
      onDismiss: () => calls.push("dismiss"),
    });
    document.body.append(conflict.element, action.element);
    cleanups.push(() => {
      conflict.destroy();
      action.destroy();
    });
    await Promise.resolve();

    const agent = createAgent({ allow: () => true });
    const keep = findEntry(agent, "Keep mine", "button");
    const reload = findEntry(agent, "Reload from disk", "button");
    const dismiss = findEntry(agent, "Dismiss", "button");
    expect(keep).toBeDefined();
    expect(reload).toBeDefined();
    expect(dismiss).toBeDefined();
    expect(conflict.element.getAttribute("role")).toBe("alert");
    expect(action.element.getAttribute("role")).toBe("alert");
    expect(action.element.getAttribute("data-drawing-action-banner")).toBe(
      "error",
    );

    await agent.act({
      steps: [
        { ref: keep!.ref, action: "press" },
        { ref: reload!.ref, action: "press" },
        { ref: dismiss!.ref, action: "press" },
      ],
    });
    expect(calls).toEqual(["keep", "reload", "dismiss"]);
  });
});
