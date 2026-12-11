import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Input, createInputController } from "./input";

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
