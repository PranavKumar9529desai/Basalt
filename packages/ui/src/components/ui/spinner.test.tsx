import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Spinner } from "./spinner";

describe("Spinner", () => {
  it("is decorative by default: aria-hidden and no status role", () => {
    const { container } = render(<Spinner />);
    expect(screen.queryByRole("status")).toBeNull();
    const ring = container.querySelector("span");
    expect(ring?.getAttribute("aria-hidden")).toBe("true");
    expect(ring?.className).toContain("animate-spin");
  });

  it("announces a status with its label and stays visible to AT", () => {
    render(<Spinner label="Loading notes" />);
    const status = screen.getByRole("status", { name: "Loading notes" });
    expect(status.getAttribute("aria-label")).toBe("Loading notes");
    expect(status.hasAttribute("aria-hidden")).toBe(false);
  });

  it("applies size classes with lg as the default", () => {
    const { container: small } = render(<Spinner size="sm" />);
    expect(small.querySelector("span")?.className).toContain("h-3");
    expect(small.querySelector("span")?.className).toContain("w-3");

    const { container: medium } = render(<Spinner size="md" />);
    expect(medium.querySelector("span")?.className).toContain("h-3.5");
    expect(medium.querySelector("span")?.className).toContain("w-3.5");

    const { container: large } = render(<Spinner />);
    expect(large.querySelector("span")?.className).toContain("h-4");
    expect(large.querySelector("span")?.className).toContain("w-4");
  });

  it("merges a caller className onto the ring", () => {
    const { container } = render(
      <Spinner label="Working" className="border-t-transparent" />,
    );
    const ring = container.querySelector("span");
    expect(ring?.className).toContain("border-t-transparent");
    expect(ring?.className).toContain("rounded-full");
  });
});
