import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createAgent } from "../ui/agent";
import { SearchInput } from "./search-input";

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

const noop = () => undefined;

describe("SearchInput agent naming", () => {
  afterEach(() => {
    cleanup();
  });

  it.each([
    ["Search\u2026", "Search"],
    ["Type a command...", "Type a command"],
    ["Filter assets\u2026", "Filter assets"],
  ])("derives the label %s -> %s from the placeholder", (placeholder, expected) => {
    render(<SearchInput placeholder={placeholder} value="" onChange={noop} />);
    expect(snapshotInputLabel()).toBe(expected);
    expect(screen.getByRole("textbox").getAttribute("aria-label")).toBe(expected);
  });

  it("falls back to Search when no placeholder is provided", () => {
    render(<SearchInput value="" onChange={noop} />);
    expect(snapshotInputLabel()).toBe("Search");
  });

  it("an explicit aria-label beats the derived placeholder label", () => {
    render(
      <SearchInput
        placeholder={"Search\u2026"}
        aria-label="Search in vault (dock)"
        value=""
        onChange={noop}
      />,
    );
    expect(snapshotInputLabel()).toBe("Search in vault (dock)");
  });

  it("the ariaLabel prop beats the derived label", () => {
    render(
      <SearchInput
        placeholder={"Search\u2026"}
        ariaLabel="Commands"
        value=""
        onChange={noop}
      />,
    );
    expect(snapshotInputLabel()).toBe("Commands");
  });

  it("aria-labelledby suppresses every emitted aria-label", () => {
    render(
      <>
        <span id="search-heading">Vault search</span>
        <SearchInput
          placeholder={"Search\u2026"}
          ariaLabel="Commands"
          aria-labelledby="search-heading"
          value=""
          onChange={noop}
        />
      </>,
    );
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-labelledby")).toBe("search-heading");
    expect(input.hasAttribute("aria-label")).toBe(false);
  });
});
