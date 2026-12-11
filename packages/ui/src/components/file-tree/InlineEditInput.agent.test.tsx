/**
 * Agent snapshot seam for InlineEditInput rename commit: the sr-only
 * submit is snapshot-visible and pressable, setValue + press commits
 * exactly once with the trimmed value, and Escape -> blur does not commit.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../ui/agent";
import { InlineEditInput } from "./InlineEditInput";
import type { FileNode } from "./types";

const agent = createAgent();

const node: FileNode = {
  id: "notes/a.md",
  path: "notes/a.md",
  name: "a.md",
  depth: 0,
};

function expectChromeLess(el: HTMLElement) {
  const tokens = el.className.split(/\s+/);
  // A zero-width border wins over any adapter border color/width token.
  const zeroBorder = tokens.some(
    (token) => token === "border-0" || token === "border-none",
  );
  const invalid = el.getAttribute("aria-invalid") !== null;
  const chrome = tokens.filter((token) => {
    if (token === "border") return !zeroBorder;
    if (
      token.startsWith("border-") &&
      token !== "border-0" &&
      token !== "border-none"
    ) {
      return !zeroBorder;
    }
    if (token.includes("ring-") && !token.endsWith("ring-0")) {
      // aria-invalid ring tokens never paint on a valid rename input.
      return !(token.startsWith("aria-invalid:") && !invalid);
    }
    if (token.startsWith("shadow-") && token !== "shadow-none") return true;
    if (token.startsWith("bg-") && token !== "bg-transparent") return true;
    return false;
  });
  expect(chrome).toEqual([]);
}

describe("InlineEditInput agent snapshot", () => {
  afterEach(() => {
    cleanup();
  });

  it("exposes the sr-only submit and commits trimmed value once via setValue + press", async () => {
    const onCommitEdit = vi.fn();
    const onCancelEdit = vi.fn();
    render(
      <InlineEditInput
        node={node}
        onCommitEdit={onCommitEdit}
        onCancelEdit={onCancelEdit}
      />,
    );

    const input = agent
      .snapshot()
      .find((item) => item.label === 'Rename "a.md"' && !item.offPage);
    expect(input).toBeTruthy();
    expect(input!.actions).toContain("setValue");

    const submit = agent
      .snapshot()
      .find(
        (item) => item.label === 'Confirm rename of "a.md"' && !item.offPage,
      );
    expect(submit).toBeTruthy();
    expect(submit!.actions).toContain("press");

    const set = await agent.act({
      steps: [{ ref: input!.ref, action: "setValue", args: ["  b.md  "] }],
    });
    expect(set.ok).toBe(true);

    const pressed = await agent.act({
      steps: [{ ref: submit!.ref, action: "press" }],
    });
    expect(pressed.ok).toBe(true);
    expect(onCommitEdit).toHaveBeenCalledTimes(1);
    expect(onCommitEdit).toHaveBeenCalledWith(node, "b.md");
    expect(onCancelEdit).not.toHaveBeenCalled();
  });

  it("renders a chrome-less rename input (no border, ring, shadow or fill)", () => {
    render(<InlineEditInput node={node} onCommitEdit={vi.fn()} />);
    expectChromeLess(screen.getByLabelText('Rename "a.md"'));
  });

  it("Escape cancels and a following blur does not commit", () => {
    const onCommitEdit = vi.fn();
    const onCancelEdit = vi.fn();
    render(
      <InlineEditInput
        node={node}
        onCommitEdit={onCommitEdit}
        onCancelEdit={onCancelEdit}
      />,
    );

    const input = screen.getByLabelText<HTMLInputElement>('Rename "a.md"');
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(onCancelEdit).toHaveBeenCalledTimes(1);
    expect(onCommitEdit).not.toHaveBeenCalled();
  });
});
