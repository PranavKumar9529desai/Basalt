import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Input, InputClear, InputGroup, createInputController } from "./input";

function ControlledInput() {
  const [value, setValue] = useState("");
  return (
    <>
      <Input
        aria-label="Website"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <output>{value || "empty"}</output>
    </>
  );
}

describe("Input", () => {
  it("reports typed text through onChange in a controlled harness", () => {
    render(<ControlledInput />);
    const input = screen.getByLabelText("Website");
    fireEvent.change(input, { target: { value: "hollisgrant.com" } });
    expect(screen.getByText("hollisgrant.com")).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe("hollisgrant.com");
  });

  it("keeps the typed value when uncontrolled", () => {
    const onChange = vi.fn((event: React.ChangeEvent<HTMLInputElement>) => {
      void event;
    });
    render(
      <Input aria-label="Search" defaultValue="start" onChange={onChange} />,
    );
    const input = screen.getByLabelText("Search") as HTMLInputElement;
    expect(input.value).toBe("start");
    fireEvent.change(input, { target: { value: "next" } });
    expect(input.value).toBe("next");
    expect(onChange).toHaveBeenCalledTimes(1);
    const event = onChange.mock.calls[0]?.[0] as
      | React.ChangeEvent<HTMLInputElement>
      | undefined;
    expect(event?.target.value).toBe("next");
  });

  it("forwards a ref to the native input", () => {
    let node: HTMLInputElement | null = null;
    render(
      <Input
        aria-label="Message"
        ref={(element) => {
          node = element;
        }}
      />,
    );
    expect(node).toBeInstanceOf(HTMLInputElement);
    expect(screen.getByLabelText("Message")).toBe(node);
  });
  it("bakes sat tokens instead of shadcn bridge classes", () => {
    render(<Input aria-label="Tokens" defaultValue="x" />);
    const input = screen.getByLabelText("Tokens");
    expect(input.className).toContain("border-[var(--sat-layout-border)]");
    expect(input.className).toContain("text-[var(--sat-text-primary)]");
    expect(input.className).toContain("placeholder:text-[var(--sat-text-muted)]");
    expect(input.className).not.toContain("border-input");
    expect(input.className).not.toContain("text-muted-foreground");
    expect(input.className).not.toContain("dark:");
    expect(input.getAttribute("data-slot")).toBe("input");
  });

  it("reports value changes with details through onValueChange", () => {
    // The vendor field listens on the native input event, which
    // fireEvent.change does not dispatch; fireEvent.input does.
    const onValueChange = vi.fn();
    render(
      <Input
        aria-label="Website"
        defaultValue="start"
        onValueChange={onValueChange}
      />,
    );
    const input = screen.getByLabelText("Website") as HTMLInputElement;
    fireEvent.input(input, { target: { value: "next" } });
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBe("next");
    const details = onValueChange.mock.calls[0]?.[1] as {
      reason: string;
      source: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("input-change");
    expect(typeof details.source).toBe("string");
    expect(typeof details.cancel).toBe("function");
    expect(input.value).toBe("next");
  });

  it("reverts an uncontrolled edit when details.cancel() is called", () => {
    render(
      <Input
        aria-label="Website"
        defaultValue="start"
        onValueChange={(_value, details) => details.cancel()}
      />,
    );
    const input = screen.getByLabelText("Website") as HTMLInputElement;
    fireEvent.input(input, { target: { value: "changed" } });
    expect(input.value).toBe("start");
  });

  it("reads and writes through a vendor controller", () => {
    const controller = createInputController();
    render(
      <Input aria-label="Website" defaultValue="start" controller={controller} />,
    );
    const input = screen.getByLabelText("Website") as HTMLInputElement;
    expect(controller.getValue()).toBe("start");
    controller.setValue("via controller");
    expect(input.value).toBe("via controller");
    controller.clear();
    expect(input.value).toBe("");
    controller.focus();
    expect(document.activeElement).toBe(input);
  });

  it("renders a caller element via render and keeps its handlers", () => {
    const onChange = vi.fn();
    render(
      <Input
        aria-label="Message"
        defaultValue="hi"
        onChange={onChange}
        render={<input data-testid="input-custom" />}
      />,
    );
    const input = screen.getByTestId("input-custom") as HTMLInputElement;
    expect(input.getAttribute("data-slot")).toBe("input");
    expect(input.value).toBe("hi");
    fireEvent.change(input, { target: { value: "next" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("InputGroup and InputClear", () => {
  it("focuses the field when the group's text is pressed", () => {
    render(
      <InputGroup>
        <span>https://</span>
        <Input aria-label="Website" />
      </InputGroup>,
    );
    fireEvent.click(screen.getByText("https://"));
    expect(document.activeElement).toBe(screen.getByLabelText("Website"));
  });

  it("clears through the vendor path and reports the clear-press reason", () => {
    const reasons: string[] = [];
    function Harness() {
      const [value, setValue] = useState("hollis");
      return (
        <InputGroup>
          <Input
            aria-label="Website"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onValueChange={(_value, details) => reasons.push(details.reason)}
          />
          <InputClear aria-label="Clear website" />
        </InputGroup>
      );
    }
    render(<Harness />);
    const clear = screen.getByRole("button", { name: "Clear website" });
    fireEvent.click(clear);
    expect((screen.getByLabelText("Website") as HTMLInputElement).value).toBe("");
    expect(reasons).toContain("clear-press");
    expect(document.activeElement).toBe(screen.getByLabelText("Website"));
    expect(screen.queryByRole("button", { name: "Clear website" })).toBeNull();
  });

  it("clears a filled field on Escape and cancels the outer handler", () => {
    function Harness() {
      const [value, setValue] = useState("query");
      return (
        <InputGroup>
          <Input
            aria-label="Website"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <InputClear aria-label="Clear website" />
        </InputGroup>
      );
    }
    render(<Harness />);
    const input = screen.getByLabelText("Website") as HTMLInputElement;
    const allowed = fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(allowed).toBe(false);
  });

  it("chrome=none drops the border, background, and has-focus ring", () => {
    const { container } = render(
      <InputGroup chrome="none">
        <Input aria-label="Chromeless" />
      </InputGroup>,
    );
    const group = container.querySelector('[data-slot="input-group"]');
    expect(group?.className).not.toContain("border-[var(--sat-layout-border)]");
    expect(group?.className).not.toContain("bg-[var(--sat-surface-1)]");
    expect(group?.className).not.toContain("has-[[data-slot=input]:focus-visible]:ring");
    expect(group?.className).not.toContain("sat-control-focus-ring");
  });

  it("keeps the bordered chrome by default", () => {
    const { container } = render(
      <InputGroup>
        <Input aria-label="Bordered" />
      </InputGroup>,
    );
    const group = container.querySelector('[data-slot="input-group"]');
    expect(group?.className).toContain("border-[var(--sat-layout-border)]");
    expect(group?.className).toContain("has-[[data-slot=input]:focus-visible]:ring");
  });

  it("maps sizes to field heights", () => {
    const { container, rerender } = render(
      <InputGroup size="sm">
        <Input aria-label="Small" />
      </InputGroup>,
    );
    expect(container.querySelector('[data-slot="input-group"]')?.className).toContain(
      "h-7",
    );
    rerender(
      <InputGroup size="lg">
        <Input aria-label="Large" />
      </InputGroup>,
    );
    expect(container.querySelector('[data-slot="input-group"]')?.className).toContain(
      "h-9",
    );
  });
});
