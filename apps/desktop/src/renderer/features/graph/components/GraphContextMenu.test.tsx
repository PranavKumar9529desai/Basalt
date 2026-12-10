import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Button } from "@workspace/ui/components/ui/button";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GraphContextMenu } from "./GraphContextMenu";

const menu = { x: 10, y: 20, full: 3 };

function makeProps() {
  return {
    menu,
    onOpen: vi.fn(),
    onOpenInNewTab: vi.fn(),
    onCenter: vi.fn(),
    onOpenLocalGraph: vi.fn(),
    onFilter: vi.fn(),
    onExpand: vi.fn(),
  };
}

function item(name: string): HTMLElement {
  return screen.getByRole("menuitem", { name, hidden: true });
}

async function expectClosed(name = "Open") {
  await waitFor(() => {
    expect(screen.queryByRole("menuitem", { name, hidden: true })).toBeNull();
  });
}

describe("GraphContextMenu", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders node actions and fires the callback on click", async () => {
    const props = makeProps();
    render(<GraphContextMenu {...props} />);

    fireEvent.click(item("Center in Graph"));

    expect(props.onCenter).toHaveBeenCalledWith(3);
    await expectClosed("Center in Graph");
  });

  it("closes on Escape and stays closed for the same target", async () => {
    const props = makeProps();
    const { rerender } = render(<GraphContextMenu {...props} />);

    fireEvent.keyDown(item("Open"), { key: "Escape" });
    await expectClosed();

    rerender(<GraphContextMenu {...props} />);
    expect(screen.queryByRole("menuitem", { name: "Open", hidden: true })).toBeNull();

    // A fresh right-click supplies a new menu object, which reopens.
    rerender(<GraphContextMenu {...props} menu={{ ...menu }} />);
    expect(item("Open")).toBeTruthy();
  });

  it("closes on an outside press", async () => {
    render(
      <>
        <Button type="button">Outside target</Button>
        <GraphContextMenu {...makeProps()} />
      </>,
    );

    const outside = screen.getByRole("button", { name: "Outside target" });
    fireEvent.pointerDown(outside);
    fireEvent.pointerUp(outside);

    await expectClosed();
  });

  it("shows tag actions for a tag target", () => {
    render(<GraphContextMenu {...makeProps()} isTag />);

    expect(item("Filter by tag")).toBeTruthy();
    expect(item("Center in Graph")).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Open", hidden: true })).toBeNull();
  });

  it("shows Reveal in Files without New Tab for a folder target", () => {
    render(<GraphContextMenu {...makeProps()} isFolder />);

    expect(item("Reveal in Files")).toBeTruthy();
    expect(
      screen.queryByRole("menuitem", { name: "Open in New Tab", hidden: true }),
    ).toBeNull();
  });

  it("renders nothing without a menu target", () => {
    render(<GraphContextMenu {...makeProps()} menu={null} />);

    expect(document.querySelector("[role='menu']")).toBeNull();
  });
});
