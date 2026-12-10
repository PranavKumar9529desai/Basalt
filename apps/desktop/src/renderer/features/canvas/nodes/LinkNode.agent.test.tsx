/**
 * Agent snapshot seam for the canvas LinkNode editor: agent setValue +
 * press of the sr-only submit saves the normalized URL once, and
 * Escape cancels without saving.
 */
import { ReactFlowProvider } from "@xyflow/react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { CanvasContext } from "../lib/CanvasContext";
import { LinkNode } from "./LinkNode";

const agent = createAgent();

function renderLinkNode(
  updateNodeData: (id: string, patch: Record<string, unknown>) => void,
) {
  return render(
    <ReactFlowProvider>
      <CanvasContext.Provider
        value={{ updateNodeData, saveNow: vi.fn() }}
      >
        <LinkNode
          id="n1"
          data={{ url: "https://example.com" }}
          type="canvasLink"
          dragging={false}
          zIndex={0}
          selectable
          deletable
          selected
          draggable={false}
          isConnectable={false}
          positionAbsoluteX={0}
          positionAbsoluteY={0}
        />
      </CanvasContext.Provider>
    </ReactFlowProvider>,
  );
}

describe("LinkNode agent snapshot", () => {
  afterEach(() => {
    cleanup();
  });

  it("saves the normalized URL via agent setValue + press", async () => {
    const updateNodeData = vi.fn();
    renderLinkNode(updateNodeData);
    fireEvent.click(screen.getByRole("button", { name: "Edit URL" }));

    const input = agent
      .snapshot()
      .find((item) => item.label === "Web page address" && !item.offPage);
    expect(input).toBeTruthy();
    const submit = agent
      .snapshot()
      .find(
        (item) =>
          item.label === 'Save web page address "https://example.com"' &&
          !item.offPage,
      );
    expect(submit).toBeTruthy();
    expect(submit!.actions).toContain("press");

    const set = await agent.act({
      steps: [
        { ref: input!.ref, action: "setValue", args: ["  example.org/path  "] },
      ],
    });
    expect(set.ok).toBe(true);
    const pressed = await agent.act({
      steps: [{ ref: submit!.ref, action: "press" }],
    });
    expect(pressed.ok).toBe(true);

    expect(updateNodeData).toHaveBeenCalledTimes(1);
    expect(updateNodeData).toHaveBeenCalledWith("n1", {
      url: "https://example.org/path",
    });
  });

  it("Escape cancels and following blur does not save", () => {
    const updateNodeData = vi.fn();
    renderLinkNode(updateNodeData);
    fireEvent.click(screen.getByRole("button", { name: "Edit URL" }));

    const input = screen.getByLabelText<HTMLInputElement>(
      "Web page address",
    );
    fireEvent.change(input, { target: { value: "https://changed.example" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(updateNodeData).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Web page address")).toBe(null);
  });
});
