import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Separator } from "./separator";

describe("Separator", () => {
  it("is decorative by default, hidden from assistive technology", () => {
    const { container } = render(<Separator />);
    expect(screen.queryByRole("separator")).toBeNull();
    expect(
      container.querySelector('[data-slot="separator"]')?.getAttribute("role"),
    ).toBe("none");
  });

  it("announces a horizontal separator when not decorative", () => {
    render(<Separator decorative={false} />);
    const separator = screen.getByRole("separator");
    expect(separator.getAttribute("aria-orientation")).toBe("horizontal");
    expect(separator.getAttribute("data-slot")).toBe("separator");
  });

  it("announces a vertical separator when not decorative", () => {
    render(<Separator orientation="vertical" decorative={false} />);
    const separator = screen.getByRole("separator");
    expect(separator.getAttribute("aria-orientation")).toBe("vertical");
    expect(separator.getAttribute("data-slot")).toBe("separator");
  });
});
