import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionRoot,
  AccordionTrigger,
  createAccordionController,
} from "./accordion";

Element.prototype.scrollIntoView = () => undefined;
Element.prototype.getAnimations = () => [];

const ITEMS = [
  { value: "a", label: "Alpha", panel: "Panel A" },
  { value: "b", label: "Beta", panel: "Panel B" },
  { value: "c", label: "Gamma", panel: "Panel C" },
] as const;

function renderAccordion(defaultValue?: string[]) {
  return render(
    <AccordionRoot defaultValue={defaultValue}>
      {ITEMS.map((item) => (
        <AccordionItem key={item.value} value={item.value}>
          <AccordionHeader>
            <AccordionTrigger>{item.label}</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>{item.panel}</AccordionPanel>
        </AccordionItem>
      ))}
    </AccordionRoot>,
  );
}

// jsdom leaves the button activation click from Enter/Space to the test,
// the same way a browser fires it from the key events.
function pressEnter(button: HTMLElement) {
  button.focus();
  fireEvent.keyDown(button, { key: "Enter", code: "Enter" });
  fireEvent.click(button);
}

function pressSpace(button: HTMLElement) {
  button.focus();
  fireEvent.keyDown(button, { key: " ", code: "Space" });
  fireEvent.keyUp(button, { key: " ", code: "Space" });
  fireEvent.click(button);
}

describe("Accordion", () => {
  it("opens every defaultValue item at once (multi-open)", () => {
    renderAccordion(["a", "b"]);
    expect(screen.getByText("Panel A")).toBeTruthy();
    expect(screen.getByText("Panel B")).toBeTruthy();
    expect(screen.queryByText("Panel C")).toBeNull();
    expect(
      screen.getByRole("button", { name: /Alpha/ }).getAttribute("aria-expanded"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: /Beta/ }).getAttribute("aria-expanded"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: /Gamma/ }).getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("toggles panels with Enter and Space without closing siblings", () => {
    renderAccordion(["a", "b"]);

    pressEnter(screen.getByRole("button", { name: /Gamma/ }));
    expect(screen.getByText("Panel A")).toBeTruthy();
    expect(screen.getByText("Panel B")).toBeTruthy();
    expect(screen.getByText("Panel C")).toBeTruthy();

    pressSpace(screen.getByRole("button", { name: /Alpha/ }));
    expect(screen.queryByText("Panel A")).toBeNull();
    expect(screen.getByText("Panel B")).toBeTruthy();
    expect(screen.getByText("Panel C")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Alpha/ }).getAttribute("aria-expanded"),
    ).toBe("false");
  });
  it("renders the vendor slot names for every part", () => {
    const { container } = renderAccordion(["a"]);
    for (const slot of [
      "accordion",
      "accordion-item",
      "accordion-header",
      "accordion-trigger",
      "accordion-panel",
    ]) {
      expect(container.querySelector('[data-slot="' + slot + '"]')).toBeTruthy();
    }
  });

  it("opens one item at a time when multiple is false", () => {
    render(
      <AccordionRoot multiple={false} defaultValue={["a"]}>
        {ITEMS.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionHeader>
              <AccordionTrigger>{item.label}</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>{item.panel}</AccordionPanel>
          </AccordionItem>
        ))}
      </AccordionRoot>,
    );
    pressEnter(screen.getByRole("button", { name: /Beta/ }));
    expect(screen.queryByText("Panel A")).toBeNull();
    expect(screen.getByText("Panel B")).toBeTruthy();
    expect(screen.queryByText("Panel C")).toBeNull();
  });

  it("keeps the open item open when collapsible is false", () => {
    render(
      <AccordionRoot multiple={false} collapsible={false} defaultValue={["a"]}>
        {ITEMS.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionHeader>
              <AccordionTrigger>{item.label}</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>{item.panel}</AccordionPanel>
          </AccordionItem>
        ))}
      </AccordionRoot>,
    );
    pressEnter(screen.getByRole("button", { name: /Alpha/ }));
    expect(screen.getByText("Panel A")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Alpha/ }).getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("forwards value-change details and honours cancel()", () => {
    const onValueChange = vi.fn();
    render(
      <AccordionRoot
        defaultValue={[]}
        onValueChange={(value, details) => {
          onValueChange(value, details);
          details.cancel();
        }}
      >
        {ITEMS.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionHeader>
              <AccordionTrigger>{item.label}</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>{item.panel}</AccordionPanel>
          </AccordionItem>
        ))}
      </AccordionRoot>,
    );
    pressEnter(screen.getByRole("button", { name: /Alpha/ }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toEqual(["a"]);
    const details = onValueChange.mock.calls[0]?.[1] as {
      reason: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("trigger-press");
    expect(typeof details.cancel).toBe("function");
    expect(screen.queryByText("Panel A")).toBeNull();
  });

  it("drives items through a vendor controller", () => {
    const controller = createAccordionController<string>();
    render(
      <AccordionRoot defaultValue={[]} controller={controller}>
        {ITEMS.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionHeader>
              <AccordionTrigger>{item.label}</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>{item.panel}</AccordionPanel>
          </AccordionItem>
        ))}
      </AccordionRoot>,
    );
    expect(controller.getValue()).toEqual([]);
    let result = false;
    act(() => {
      result = controller.open("b");
    });
    expect(result).toBe(true);
    expect(controller.isOpen("b")).toBe(true);
    expect(screen.getByText("Panel B")).toBeTruthy();
    act(() => {
      controller.close("b");
    });
    expect(controller.isOpen("b")).toBe(false);
    expect(screen.queryByText("Panel B")).toBeNull();
  });
});
