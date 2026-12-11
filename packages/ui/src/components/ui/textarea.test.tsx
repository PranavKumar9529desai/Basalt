import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Textarea } from "./textarea";
import { createInputController } from "./input";

function ControlledTextarea() {
  const [value, setValue] = useState("");
  return (
    <>
      <Textarea
        aria-label="Notes"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <output>{value || "empty"}</output>
    </>
  );
}

describe("Textarea", () => {
  it("renders sat-token classes and the vendor textarea slot", () => {
    const { container } = render(
      <Textarea aria-label="Notes" defaultValue="hi" />,
    );
    const textarea = screen.getByLabelText("Notes");
    expect(textarea.getAttribute("data-slot")).toBe("textarea");
    expect(textarea.className).toContain("border-[var(--sat-layout-border)]");
    expect(textarea.className).toContain("rounded-[var(--sat-radius-md)]");
    expect(textarea.className).toContain("field-sizing-content");
    expect(textarea.className).toContain("min-h-16");
    expect(textarea.className).not.toContain("border-input");
    expect(textarea.className).not.toContain("text-muted-foreground");
    expect(container.querySelector('[data-slot="textarea"]')).toBe(textarea);
  });

  it("reports typed text through onChange in a controlled harness", () => {
    // jsdom leaves the native activation behaviour of fireEvent.change to
    // React's onChange wiring; assert through the harness output.
    render(<ControlledTextarea />);
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "draft" } });
    expect(document.querySelector("output")?.textContent).toBe("draft");
    expect(textarea.value).toBe("draft");
  });

  it("forwards a ref to the native textarea", () => {
    let node: HTMLTextAreaElement | null = null;
    render(
      <Textarea
        aria-label="Message"
        ref={(element) => {
          node = element;
        }}
      />,
    );
    expect(node).toBeInstanceOf(HTMLTextAreaElement);
    expect(screen.getByLabelText("Message")).toBe(node);
  });

  it("reports value changes with details through onValueChange", () => {
    // The vendor field listens on the native input event, which
    // fireEvent.change does not dispatch; fireEvent.input does.
    const onValueChange = vi.fn();
    render(
      <Textarea
        aria-label="Notes"
        defaultValue="hi"
        onValueChange={onValueChange}
      />,
    );
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: "hello" } });
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBe("hello");
    const details = onValueChange.mock.calls[0]?.[1] as {
      reason: string;
      source: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("input-change");
    expect(typeof details.source).toBe("string");
    expect(typeof details.cancel).toBe("function");
    expect(textarea.value).toBe("hello");
  });

  it("reverts an uncontrolled edit when details.cancel() is called", () => {
    render(
      <Textarea
        aria-label="Notes"
        defaultValue="hi"
        onValueChange={(_value, details) => details.cancel()}
      />,
    );
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: "changed" } });
    expect(textarea.value).toBe("hi");
  });

  it("reads and writes through a vendor input controller", () => {
    const controller = createInputController();
    render(
      <Textarea aria-label="Notes" defaultValue="hi" controller={controller} />,
    );
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    expect(controller.getValue()).toBe("hi");
    controller.setValue("via controller");
    expect(textarea.value).toBe("via controller");
    expect(controller.getValue()).toBe("via controller");
    controller.clear();
    expect(textarea.value).toBe("");
    controller.focus();
    expect(document.activeElement).toBe(textarea);
  });

  it("grows with its text when autoResize is set", () => {
    render(
      <Textarea aria-label="Notes" defaultValue="hi" autoResize />,
    );
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    expect(textarea.getAttribute("style") ?? "").toContain(
      "field-sizing: content",
    );
  });

  it("submits on Enter with submitShortcut and leaves Shift+Enter alone", () => {
    const onSubmit = vi.fn();
    render(
      <Textarea
        aria-label="Notes"
        defaultValue="draft"
        submitShortcut="enter"
        onSubmit={onSubmit}
      />,
    );
    const textarea = screen.getByLabelText("Notes") as HTMLTextAreaElement;
    textarea.focus();
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toBe("draft");
    const details = onSubmit.mock.calls[0]?.[1] as { event?: Event };
    expect(details.event?.type).toBe("keydown");
  });
});
