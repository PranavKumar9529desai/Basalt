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
  it("bakes the sat layout-border token instead of the bridge bg-border", () => {
    const { container } = render(<Separator />);
    const el = container.querySelector('[data-slot="separator"]');
    expect(el?.className).toContain("bg-[var(--sat-layout-border)]");
    expect((el?.className ?? "").split(" ")).not.toContain("bg-border");
  });

  it("renders through a caller element given by render", () => {
    render(
      <Separator
        decorative={false}
        render={<hr data-testid="sep-custom" />}
      />,
    );
    const el = screen.getByTestId("sep-custom");
    expect(el.getAttribute("data-slot")).toBe("separator");
    expect(el.getAttribute("role")).toBe("separator");
  });
});
