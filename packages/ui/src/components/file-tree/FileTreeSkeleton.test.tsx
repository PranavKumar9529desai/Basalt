import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FileTreeSkeleton } from "./FileTreeSkeleton";

describe("FileTreeSkeleton", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders with default rowCount and accessibility attributes", () => {
    const { container } = render(<FileTreeSkeleton />);
    const skeleton = screen.getByLabelText("Loading files…");
    expect(skeleton).toBeDefined();
    expect(skeleton.getAttribute("aria-busy")).toBe("true");

    const rows = container.querySelectorAll(".h-6");
    expect(rows.length).toBe(8);
  });

  it("renders custom rowCount and applies custom className", () => {
    const { container } = render(
      <FileTreeSkeleton rowCount={4} className="custom-class" />,
    );
    const skeleton = screen.getByTestId("file-tree-skeleton");
    expect(skeleton.classList.contains("custom-class")).toBe(true);

    const rows = container.querySelectorAll(".h-6");
    expect(rows.length).toBe(4);
  });
});
