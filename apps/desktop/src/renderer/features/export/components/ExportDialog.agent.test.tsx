/**
 * Agent snapshot seam for ExportDialog naming: Page size / Orientation
 * selects are labelled, and setValue drives the export options from
 * snapshot items (never hardcoded option values).
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import type { PreviewDeps } from "../../search/types";
import { useExportStore } from "../store";
import { ExportDialog } from "./ExportDialog";

const agent = createAgent();

const previewDeps: PreviewDeps = {
  parseFrontmatter: () => null,
  runQuery: async () => {
    throw new Error("unused in test");
  },
  runTasksQuery: async () => {
    throw new Error("unused in test");
  },
  resolveAsset: () => null,
  onOpenLink: () => undefined,
  openExternalLink: () => undefined,
};

describe("ExportDialog agent snapshot", () => {
  it("labels Page size and Orientation selects and applies setValue", async () => {
    useExportStore.getState().open("# Note", "note", "note.md");
    render(<ExportDialog previewDeps={previewDeps} />);

    const pageSize = agent
      .snapshot()
      .find((item) => item.label === "Page size" && !item.offPage);
    const orientation = agent
      .snapshot()
      .find((item) => item.label === "Orientation" && !item.offPage);
    expect(pageSize).toBeTruthy();
    expect(orientation).toBeTruthy();

    const items = pageSize!.items ?? [];
    const next = items.find((item) => item.value !== pageSize!.value);
    expect(next).toBeTruthy();
    const applied = await agent.act({
      steps: [{ ref: pageSize!.ref, action: "setValue", args: [next!.value] }],
    });
    expect(applied.ok).toBe(true);
    expect(useExportStore.getState().options.pageSize).toBe(next!.value);
  });
});
