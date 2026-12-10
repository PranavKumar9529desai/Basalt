import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

Element.prototype.scrollIntoView = () => undefined;
Element.prototype.getAnimations = () => [];

const TABS = [
  { id: "one", label: "One", panel: "Panel one" },
  { id: "two", label: "Two", panel: "Panel two" },
  { id: "three", label: "Three", panel: "Panel three" },
] as const;

function ControlledTabs() {
  const [value, setValue] = useState<string | null>("one");
  return (
    <>
      <Tabs value={value} onValueChange={setValue}>
        <TabsList variant="line" aria-label="Demo tabs">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map((tab) => (
          <TabsContent key={tab.id} value={tab.id}>
            {tab.panel}
          </TabsContent>
        ))}
      </Tabs>
      <output>{value}</output>
    </>
  );
}

describe("Tabs", () => {
  it("selects with ArrowRight/ArrowLeft and shows the matching panel", () => {
    render(<ControlledTabs />);
    const one = screen.getByRole("tab", { name: "One" });
    const two = screen.getByRole("tab", { name: "Two" });
    expect(one.getAttribute("aria-selected")).toBe("true");
    expect(one.hasAttribute("data-selected")).toBe(true);
    expect(screen.getByText("Panel one")).toBeTruthy();
    expect(screen.getByText("one")).toBeTruthy();

    one.focus();
    fireEvent.keyDown(one, { key: "ArrowRight" });
    expect(screen.getByText("two")).toBeTruthy();
    expect(two.getAttribute("aria-selected")).toBe("true");
    expect(two.hasAttribute("data-selected")).toBe(true);
    expect(one.hasAttribute("data-selected")).toBe(false);
    expect(screen.getByText("Panel two")).toBeTruthy();
    expect(screen.queryByText("Panel one")).toBeNull();
    expect(document.activeElement).toBe(two);

    fireEvent.keyDown(two, { key: "ArrowLeft" });
    expect(screen.getByText("one")).toBeTruthy();
    expect(screen.getByText("Panel one")).toBeTruthy();
  });

  it("marks the line variant list", () => {
    render(<ControlledTabs />);
    const list = screen.getByRole("tablist");
    expect(list.getAttribute("data-variant")).toBe("line");
  });
});
