import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../ui/agent";
import { SearchablePicker } from "./SearchablePicker";
import type { SearchablePickerOption } from "./types";

// One bridge per file, created before the first render (spec §5.5).
const agent = createAgent({ allow: () => true });

const OPTIONS: SearchablePickerOption[] = [
  { id: "title", label: "Title" },
  { id: "status", label: "Status" },
];

function snapshotInputLabel(): string | undefined {
  const input = agent
    .snapshot()
    .filter((component) => !component.offPage)
    .find((component) => component.component === "input");
  expect(input).toBeDefined();
  return input?.label;
}

describe("SearchablePicker agent naming", () => {
  afterEach(() => {
    cleanup();
  });

  it("derives Find or create from the create placeholder and is agent-addressable", async () => {
    render(<SearchablePicker options={OPTIONS} onCreate={vi.fn()} />);
    expect(snapshotInputLabel()).toBe("Find or create");
    // The visible placeholder keeps its ellipsis; only the name is derived.
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("Find or create\u2026");

    const result = await agent.act({
      steps: [{ ref: "Find or create", action: "setValue", args: ["Priority"] }],
    });
    expect(result.ok).toBe(true);
    expect(screen.getByRole("textbox", { name: "Find or create" })).toBeTruthy();
  });

  it("searchLabel overrides the derived name", () => {
    render(
      <SearchablePicker
        options={OPTIONS}
        onCreate={vi.fn()}
        searchLabel="Find or create property"
      />,
    );
    expect(snapshotInputLabel()).toBe("Find or create property");
  });

  it("keeps the derived name for a distinctive placeholder", () => {
    render(<SearchablePicker options={OPTIONS} searchPlaceholder={"Filter folders\u2026"} />);
    expect(snapshotInputLabel()).toBe("Filter folders");
  });

  it("derives Search from the default placeholder", () => {
    render(<SearchablePicker options={OPTIONS} />);
    expect(snapshotInputLabel()).toBe("Search");
  });
});
