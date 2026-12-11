import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { TabsPanel as TabsContent } from "@ui-sdk/react/tabs";
import { describe, expect, it, vi } from "vitest";
import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsTrigger,
  createTabsController,
} from "./tabs";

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
  it("renders the vendor slot names, not the old adapter names", () => {
    const { container } = render(<ControlledTabs />);
    expect(container.querySelector('[data-slot="tabs"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="tabs-list"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="tabs-tab"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="tabs-panel"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="tabs-trigger"]')).toBeNull();
    expect(container.querySelector('[data-slot="tabs-content"]')).toBeNull();
  });

  it("bakes sat tokens into the trigger instead of shadcn bridge classes", () => {
    render(<ControlledTabs />);
    const trigger = screen.getByRole("tab", { name: "One" });
    expect(trigger.className).toContain("text-[var(--sat-text-muted)]");
    expect(trigger.className).toContain("bg-[var(--sat-surface-1)]");
    expect(trigger.className).not.toContain("bg-background");
    expect(trigger.className).not.toContain("text-foreground/60");
    expect(trigger.className).not.toContain("ring-ring");
  });

  it("moves focus without selecting under manual activation until Enter", () => {
    render(
      <Tabs defaultValue="one" activation="manual">
        <TabsList aria-label="Manual tabs">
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
      </Tabs>,
    );
    const one = screen.getByRole("tab", { name: "One" });
    const two = screen.getByRole("tab", { name: "Two" });
    one.focus();
    fireEvent.keyDown(one, { key: "ArrowRight" });
    expect(document.activeElement).toBe(two);
    expect(one.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Panel one")).toBeTruthy();

    fireEvent.keyDown(two, { key: "Enter" });
    fireEvent.click(two);
    expect(two.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Panel two")).toBeTruthy();
  });

  it("forwards value-change details and honours cancel()", () => {
    const seen: string[] = [];
    render(
      <Tabs
        defaultValue="one"
        onValueChange={(value, details) => {
          seen.push(value ?? "null");
          expect(details.reason).toBe("item-press");
          details.cancel();
        }}
      >
        <TabsList aria-label="Cancellable tabs">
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
      </Tabs>,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Two" }));
    expect(seen).toEqual(["two"]);
    expect(screen.getByRole("tab", { name: "One" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Panel one")).toBeTruthy();
  });

  it("renders the indicator marker inside the relative list", () => {
    const { container } = render(
      <Tabs defaultValue="one">
        <TabsList aria-label="Indicator tabs">
          <TabsIndicator data-testid="indicator" />
          {TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>,
    );
    const indicator = screen.getByTestId("indicator");
    expect(indicator.getAttribute("data-slot")).toBe("tabs-indicator");
    expect(indicator.className).toContain("absolute");
    expect(indicator.className).toContain("left-(--active-tab-left)");
    expect(
      container.querySelector('[data-slot="tabs-list"]')?.className,
    ).toContain("relative");
  });

  it("swallows an imperative null instead of leaking it to onValueChange", () => {
    const controller = createTabsController<string>();
    const onValueChange = vi.fn();
    render(
      <Tabs defaultValue="one" controller={controller} onValueChange={onValueChange}>
        <TabsList aria-label="Null tabs">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>,
    );
    act(() => {
      controller.setValue(null);
    });
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("drives selection through a vendor controller", () => {
    const controller = createTabsController<string>();
    render(
      <Tabs defaultValue="one" controller={controller}>
        <TabsList aria-label="Controller tabs">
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
      </Tabs>,
    );
    expect(controller.getValue()).toBe("one");
    let result = false;
    act(() => {
      result = controller.setValue("three");
    });
    expect(result).toBe(true);
    expect(controller.getValue()).toBe("three");
    expect(screen.getByText("Panel three")).toBeTruthy();
    act(() => {
      controller.focus();
    });
    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "Three" }),
    );
  });
});
