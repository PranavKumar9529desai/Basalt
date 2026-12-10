import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import { OutgoingLinksView } from "./OutgoingLinksView";

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

function link(rawTarget: string): OutgoingLinkEntry {
  return {
    rawTarget,
    subpath: "",
    resolvedPath: `notes/${rawTarget}.md`,
    subpathKind: "none",
    display: rawTarget,
    subtext: null,
    targetLine: null,
  };
}

const emptyUnlinked: OutgoingUnlinkedMatch[] = [];

describe("OutgoingLinksView", () => {
  it("hides the filter input by default and toggles it from the search icon", async () => {
    render(
      <OutgoingLinksView
        links={[link("alpha"), link("beta")]}
        unlinkedMentions={emptyUnlinked}
        onOpenLink={vi.fn()}
        onOpenMatch={vi.fn()}
        onLinkMatch={async () => false}
      />,
    );

    expect(
      screen.queryByRole("textbox", { name: "Filter outgoing links" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Toggle outgoing links filter" }),
    );
    const filterInput = await screen.findByRole("textbox", {
      name: "Filter outgoing links",
    });
    expect(filterInput).toHaveFocus();

    fireEvent.change(filterInput, { target: { value: "alp" } });
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.queryByText("beta")).not.toBeInTheDocument();

    fireEvent.keyDown(filterInput, { key: "Escape" });
    expect(
      screen.queryByRole("textbox", { name: "Filter outgoing links" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("beta")).toBeInTheDocument();
  });
});
