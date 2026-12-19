import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { createAgent } from "../ui/agent";
import {
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
} from "./PaletteShell";

// One bridge per file, created before the first render (spec §5.5).
const agent = createAgent({ allow: () => true });

function snapshotInputLabel(): string | undefined {
  const input = agent
    .snapshot()
    .filter((component) => !component.offPage)
    .find((component) => component.component === "input");
  expect(input).toBeDefined();
  return input?.label;
}

function ControlledCommandsHeader() {
  const [value, setValue] = useState("");
  return (
    <PaletteShellHeader
      placeholder={"Search\u2026"}
      ariaLabel="Commands"
      value={value}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

describe("PaletteShellHeader agent naming", () => {
  afterEach(() => {
    cleanup();
  });

  it.each([
    ["Type a command...", "Type a command"],
    ["Open file\u2026", "Open file"],
    ["Insert template\u2026", "Insert template"],
    ["Search in vault\u2026", "Search in vault"],
  ])("derives the label %s -> %s with no caller naming props", (placeholder, expected) => {
    render(<PaletteShellHeader placeholder={placeholder} />);
    expect(snapshotInputLabel()).toBe(expected);
  });

  it("derives Search from the default placeholder", () => {
    render(<PaletteShellHeader />);
    expect(snapshotInputLabel()).toBe("Search");
  });

  it("ariaLabel prop beats the derived label and is agent-addressable", async () => {
    render(<ControlledCommandsHeader />);
    expect(snapshotInputLabel()).toBe("Commands");

    const result = await agent.act({
      steps: [{ ref: "Commands", action: "setValue", args: ["reload"] }],
    });
    expect(result.ok).toBe(true);
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("reload");
  });

  it("inputProps aria-label beats the ariaLabel prop and derivation", () => {
    render(
      <PaletteShellHeader
        placeholder={"Search\u2026"}
        ariaLabel="Commands"
        inputProps={{ "aria-label": "Explicit search" }}
      />,
    );
    expect(snapshotInputLabel()).toBe("Explicit search");
    expect(screen.getByRole("textbox").getAttribute("aria-label")).toBe("Explicit search");
  });

  it("aria-labelledby suppresses every emitted aria-label", () => {
    render(
      <>
        <span id="palette-search-heading">Vault search</span>
        <PaletteShellHeader
          placeholder={"Search in vault\u2026"}
          ariaLabel="Commands"
          inputProps={{ "aria-labelledby": "palette-search-heading" }}
        />
      </>,
    );
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-label")).toBeNull();
    expect(input.getAttribute("aria-labelledby")).toBe("palette-search-heading");
    expect(snapshotInputLabel()).not.toBe("Search in vault");
    expect(snapshotInputLabel()).not.toBe("Commands");
  });

  it("wires combobox/listbox ARIA and viewport-bounded shell chrome through shared props", () => {
    render(
      <PaletteShell open onOpenChange={() => {}}>
        <PaletteShellHeader
          placeholder="Search files…"
          listboxId="shared-results"
          expanded
          activeDescendant="shared-results-item-1"
          onClear={() => {}}
          onClose={() => {}}
          value="query"
          onChange={() => {}}
        />
        <PaletteShellFooter />
      </PaletteShell>,
    );
    const input = screen.getByRole("combobox");
    expect(input.getAttribute("aria-label")).toBe("Search files");
    expect(input.getAttribute("aria-controls")).toBe("shared-results");
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "shared-results-item-1",
    );
    expect(input.getAttribute("aria-autocomplete")).toBe("list");

    const panel = document.querySelector<HTMLElement>("[data-palette]");
    expect(panel?.className).toContain("overflow-hidden");
    expect(panel?.className).toContain("top-[min(5rem,10vh)]");
    expect(panel?.className).toContain("max-h-[min(70vh,calc(100dvh-2rem))]");
    expect(panel?.className).toContain("max-w-[80vw]");
    expect(panel?.firstElementChild?.className).toContain("flex-col");
    expect(panel?.firstElementChild?.className).toContain("min-h-0");
    const footer = screen.getByText("to open").parentElement?.parentElement;
    expect(footer?.className).toContain("flex-wrap");
    expect(footer?.className).toContain("shrink-0");
  });

  it("focuses the prompt input on open and restores outside focus and text selection on close", async () => {
    function FocusHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <input aria-label="Outside" defaultValue="hello world" />
          <button type="button" onClick={() => setOpen(true)}>
            Open prompt
          </button>
          <PaletteShell open={open} onOpenChange={setOpen}>
            <PaletteShellHeader
              placeholder="Search…"
              listboxId="focus-results"
              expanded={false}
            />
          </PaletteShell>
        </>
      );
    }
    render(<FocusHarness />);
    const outside = screen.getByLabelText("Outside") as HTMLInputElement;
    outside.focus();
    outside.setSelectionRange(2, 7);

    fireEvent.click(screen.getByRole("button", { name: "Open prompt" }));
    const input = await screen.findByRole("combobox");
    await waitFor(() => expect(document.activeElement).toBe(input));

    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => {
      expect(document.activeElement).toBe(outside);
      expect(outside.selectionStart).toBe(2);
      expect(outside.selectionEnd).toBe(7);
    });
  });

  it("dismisses on a genuine backdrop click but ignores a backdrop drag", async () => {
    function BackdropHarness() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <output>{open ? "open" : "closed"}</output>
          <PaletteShell open={open} onOpenChange={setOpen}>
            <PaletteShellHeader
              placeholder="Search…"
              listboxId="focus-results"
              expanded={false}
            />
          </PaletteShell>
        </>
      );
    }
    render(<BackdropHarness />);
    const backdrop = document.querySelector<HTMLElement>(
      "[data-slot='dialog-backdrop']",
    );
    expect(backdrop).toBeTruthy();

    fireEvent.pointerDown(backdrop as HTMLElement, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(document.body, { clientX: 80, clientY: 10 });
    fireEvent.pointerUp(backdrop as HTMLElement, { clientX: 80, clientY: 10 });
    expect(screen.getByText("open")).toBeTruthy();

    fireEvent.pointerDown(backdrop as HTMLElement, { clientX: 10, clientY: 10 });
    fireEvent.pointerUp(backdrop as HTMLElement, { clientX: 10, clientY: 10 });
    await waitFor(() => expect(screen.getByText("closed")).toBeTruthy());
  });
});
