import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Checkbox } from "./checkbox";
import { Label } from "./label";
import { Switch } from "./switch";

describe("Label", () => {
  it("names a native input by htmlFor", () => {
    render(
      <>
        <Label htmlFor="label-name-input">Display name</Label>
        <input id="label-name-input" />
      </>,
    );
    expect(screen.getByLabelText("Display name")).toBe(
      document.getElementById("label-name-input"),
    );
  });

  it("toggles a wrapped checkbox on a label press and names it", () => {
    const onCheckedChange = vi.fn();
    render(
      <Label>
        <Checkbox.Root
          defaultChecked={false}
          onCheckedChange={onCheckedChange}
        >
          <Checkbox.Indicator />
        </Checkbox.Root>{" "}
        Accept terms
      </Label>,
    );
    const checkbox = screen.getByRole("checkbox", { name: "Accept terms" });
    expect(checkbox.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByText(/Accept terms/));
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
  });

  it("toggles a switch named by htmlFor on a label press", () => {
    render(
      <>
        <Switch.Root id="label-switch" defaultChecked={false}>
          <Switch.Thumb />
        </Switch.Root>
        <Label htmlFor="label-switch">Email updates</Label>
      </>,
    );
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByText("Email updates"));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  it("does nothing on a press targeting a disabled control", () => {
    render(
      <Label>
        <Checkbox.Root defaultChecked={false} disabled>
          <Checkbox.Indicator />
        </Checkbox.Root>{" "}
        Disabled option
      </Label>,
    );
    const checkbox = screen.getByRole("checkbox");
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByText(/Disabled option/));
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
  });

  it("keeps the control's own aria-label over the label text", () => {
    render(
      <Label>
        <Checkbox.Root aria-label="Own name" defaultChecked={false}>
          <Checkbox.Indicator />
        </Checkbox.Root>{" "}
        Section label
      </Label>,
    );
    expect(screen.getByRole("checkbox", { name: "Own name" })).toBeTruthy();
    expect(
      screen.queryByRole("checkbox", { name: "Section label" }),
    ).toBeNull();
  });

  it("renders through a caller element given by render", () => {
    render(
      <Label
        htmlFor="label-render-input"
        render={<span data-testid="label-render" />}
      >
        Rendered name
      </Label>,
    );
    // htmlFor belongs on the rendered element's host input below; the span
    // still carries the label slot and text.
    render(<input id="label-render-input" />);
    const rendered = screen.getByTestId("label-render");
    expect(rendered.tagName).toBe("SPAN");
    expect(rendered.getAttribute("data-slot")).toBe("label");
    expect(rendered.textContent).toBe("Rendered name");
  });

  it("renders a standalone label without a control", () => {
    render(<Label>Color</Label>);
    const label = screen.getByText("Color");
    expect(label.getAttribute("data-slot")).toBe("label");
    expect(label.className).toContain("sat-type-compact");
  });
});
