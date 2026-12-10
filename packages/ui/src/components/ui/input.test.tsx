import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Input } from "./input";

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
});
