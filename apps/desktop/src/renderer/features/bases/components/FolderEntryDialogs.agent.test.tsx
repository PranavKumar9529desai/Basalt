/**
 * Agent snapshot seam for FolderEntryDialogs (spec §5.5): the rename
 * field is findable by its label and setValue + press submits once; the
 * confirm-delete dialog gates Delete with data-agent-confirm equal to
 * its description, refusing without approval and running with it.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import type { BaseRow } from "../types";
import { FolderEntryDialogs, type FolderEntryDialogState } from "./FolderEntryDialogs";

let approved = true;
const agent = createAgent({
  allow: (step) => (step.confirm ? approved : true),
});

const DELETE_DESCRIPTION =
  "This folder is not empty. Deleting it will also delete all of its contents.";

const folderRow: BaseRow = {
  path: "Archive",
  cells: {},
  group: null,
  is_folder: true,
  child_count: 3,
};

function RenameHarness({ onSubmitRename }: { onSubmitRename: () => void }) {
  const [dialog, setDialog] = useState<FolderEntryDialogState>({
    kind: "rename",
    row: folderRow,
    currentName: "Archive",
    value: "Archive",
  });
  return (
    <FolderEntryDialogs
      dialog={dialog}
      onRenameValueChange={(value) =>
        setDialog((current) =>
          current?.kind === "rename" ? { ...current, value } : current,
        )
      }
      onSubmitRename={onSubmitRename}
      onConfirmDelete={vi.fn()}
      onClose={vi.fn()}
    />
  );
}

function liveButton(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

afterEach(() => {
  cleanup();
  approved = true;
});

describe("FolderEntryDialogs agent snapshot", () => {
  it("rename: finds New name, setValues it, and press submits once", async () => {
    const onSubmitRename = vi.fn();
    render(<RenameHarness onSubmitRename={onSubmitRename} />);

    const input = agent
      .snapshot()
      .find((item) => item.label === "New name" && !item.offPage);
    expect(input).toBeTruthy();
    expect(input!.value).toBe("Archive");
    expect(screen.getByLabelText("New name")).toBeTruthy();

    const renamed = await agent.act({
      steps: [{ ref: input!.ref, action: "setValue", args: ["Archive 2026"] }],
    });
    expect(renamed.ok).toBe(true);

    const afterRename = agent
      .snapshot()
      .find((item) => item.label === "New name" && !item.offPage);
    expect(afterRename!.value).toBe("Archive 2026");

    const dialog = agent
      .snapshot()
      .find((item) => item.buttons?.includes("Rename") && !item.offPage);
    expect(dialog).toBeTruthy();
    expect(dialog!.buttons).toContain("Cancel");
    const pressed = await agent.act({
      steps: [{ ref: dialog!.ref, action: "press", args: ["Rename"] }],
    });
    expect(pressed.ok).toBe(true);
    expect(onSubmitRename).toHaveBeenCalledTimes(1);
  });

  it("confirm-delete: gates Delete with the description, refusing then approving", async () => {
    const onConfirmDelete = vi.fn();
    render(
      <FolderEntryDialogs
        dialog={{
          kind: "confirm-delete",
          title: "Delete “Archive”?",
          description: DELETE_DESCRIPTION,
          paths: ["Archive"],
          singleRow: folderRow,
        }}
        onRenameValueChange={vi.fn()}
        onSubmitRename={vi.fn()}
        onConfirmDelete={onConfirmDelete}
        onClose={vi.fn()}
      />,
    );

    const del = liveButton("Delete");
    expect(del).toBeTruthy();
    expect(del!.confirm).toBe(DELETE_DESCRIPTION);
    expect(liveButton("Cancel")).toBeTruthy();
    expect(screen.getByText(DELETE_DESCRIPTION)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Delete" }).getAttribute("data-agent-confirm"),
    ).toBe(DELETE_DESCRIPTION);

    approved = false;
    const refused = await agent.act({
      steps: [{ ref: del!.ref, action: "press" }],
    });
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain(DELETE_DESCRIPTION);
    expect(onConfirmDelete).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await agent.act({
      steps: [{ ref: del!.ref, action: "press" }],
    });
    expect(confirmed.ok).toBe(true);
    expect(onConfirmDelete).toHaveBeenCalledTimes(1);
  });
});
