import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FileTreeSkeleton } from "./FileTreeSkeleton";

describe("FileTreeSkeleton", () => {
  afterEach(() => {
    cleanup();
  });

  it("announces itself as busy with the default loading label", () => {
    render(<FileTreeSkeleton />);
    const skeleton = screen.getByRole("status", { name: "Loading files…" });
    expect(skeleton.tagName).toBe("OUTPUT");
    expect(skeleton.getAttribute("aria-busy")).toBe("true");
    expect(skeleton.getAttribute("aria-label")).toBe("Loading files…");
  });

  it("announces a caller-provided loading label", () => {
    render(<FileTreeSkeleton label="Loading notes…" />);
    const skeleton = screen.getByLabelText("Loading notes…");
    expect(skeleton.getAttribute("aria-busy")).toBe("true");
    expect(skeleton.getAttribute("aria-label")).toBe("Loading notes…");
  });
});
