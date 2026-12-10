import { cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { createAgent } from "../ui/agent";
import { PaletteShellHeader } from "./PaletteShell";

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
});
