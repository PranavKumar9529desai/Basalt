import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionRoot,
  AccordionTrigger,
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
});
