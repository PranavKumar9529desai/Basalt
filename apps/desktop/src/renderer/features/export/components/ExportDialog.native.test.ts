// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";

import type { PreviewDeps } from "../../search/types";
import { createExportStore, type ExportStore } from "../store";
import { mountExportDialog } from "./ExportDialog.native";

const previewDeps: PreviewDeps = {
  parseFrontmatter: () => null,
  runQuery: async () => {
    throw new Error("unused");
  },
  runTasksQuery: async () => {
    throw new Error("unused");
  },
  resolveAsset: () => null,
  onOpenLink: () => undefined,
  openExternalLink: () => undefined,
};

describe("native ExportDialog", () => {
  let useExportStore: ExportStore;

  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders native fields and drives options through the agent", async () => {
    useExportStore = createExportStore();
    const handle = mountExportDialog({ previewDeps, store: useExportStore });
    expect(document.querySelector('[role="dialog"][aria-label="Export as PDF"]')).toBeNull();

    useExportStore.getState().open("# Note", "note", "note.md");
    expect(
      document.querySelector('[role="dialog"][aria-label="Export as PDF"]'),
    ).not.toBeNull();
    const input = document.querySelector<HTMLInputElement>("#export-file-name");
    expect(input?.value).toBe("note");
    expect(document.querySelector("#include-theme")).not.toBeNull();
    expect(document.querySelector("#include-images")).toBeNull();

    input!.value = "renamed";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(useExportStore.getState().fileName).toBe("renamed");

    const agent = createAgent({ allow: () => true });
    const orientation = agent
      .snapshot()
      .find((item) => item.label === "Orientation" && !item.offPage);
    expect(orientation).toBeTruthy();
    const applied = await agent.act({
      steps: [
        { ref: orientation!.ref, action: "setValue", args: ["landscape"] },
      ],
    });
    expect(applied.ok).toBe(true);
    expect(useExportStore.getState().options.orientation).toBe("landscape");

    const cancel = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Cancel",
    );
    cancel!.click();
    expect(useExportStore.getState().isOpen).toBe(false);
    expect(document.querySelector('[role="dialog"][aria-label="Export as PDF"]')).toBeNull();
    handle.destroy();
  });

  it("closes on Escape through its own dialog key handling", () => {
    useExportStore = createExportStore();
    const handle = mountExportDialog({ previewDeps, store: useExportStore });
    useExportStore.getState().open("# Note", "note", "note.md");
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document
      .querySelector('[role="dialog"][aria-label="Export as PDF"]')!
      .dispatchEvent(event);
    expect(useExportStore.getState().isOpen).toBe(false);
    handle.destroy();
  });
});
