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

function link(
  rawTarget: string,
  overrides: Partial<OutgoingLinkEntry> = {},
): OutgoingLinkEntry {
  return {
    rawTarget,
    subpath: "",
    resolvedPath: `notes/${rawTarget}.md`,
    subpathKind: "none",
    display: rawTarget,
    subtext: null,
    targetLine: null,
    ...overrides,
  };
}

const emptyUnlinked: OutgoingUnlinkedMatch[] = [];

const match: OutgoingUnlinkedMatch = {
  line: 7,
  startColumn: 4,
  endColumn: 9,
  excerpt: "The alpha note",
  matchText: "alpha",
  files: ["one/alpha.md", "two/beta.md"],
};

function renderView(
  links: OutgoingLinkEntry[],
  unlinkedMentions: OutgoingUnlinkedMatch[] = emptyUnlinked,
  handlers: {
    onOpenLink?: (entry: OutgoingLinkEntry) => void;
    onOpenMatch?: (match: OutgoingUnlinkedMatch) => void;
    onLinkMatch?: (match: OutgoingUnlinkedMatch, file: string) => Promise<boolean>;
  } = {},
) {
  return render(
    <OutgoingLinksView
      links={links}
      unlinkedMentions={unlinkedMentions}
      unlinkedExpanded
      onOpenLink={handlers.onOpenLink ?? vi.fn()}
      onOpenMatch={handlers.onOpenMatch ?? vi.fn()}
      onLinkMatch={handlers.onLinkMatch ?? (async () => false)}
    />,
  );
}

describe("OutgoingLinksView", () => {
  it("hides the filter input by default and toggles it from the search icon", async () => {
    renderView([link("alpha"), link("beta")]);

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

  it("shows the title and total link count in the header", () => {
    renderView([link("alpha"), link("beta")]);
    expect(screen.getByText("Outgoing links")).toBeInTheDocument();
    expect(screen.getByTestId("outgoing-links-count")).toHaveTextContent("2");
  });

  it("renders an unresolved link as a real button that reports the entry", () => {
    const onOpenLink = vi.fn();
    const ghost = link("Ghost", { resolvedPath: null, subtext: "Ghost" });
    renderView([ghost], emptyUnlinked, { onOpenLink });

    expect(screen.getByText("Not created yet")).toBeInTheDocument();
    const button = screen.getByRole("button", {
      name: /Ghost.*not created yet/i,
    });
    fireEvent.click(button);
    expect(onOpenLink).toHaveBeenCalledWith(ghost);
  });

  it("states a missing anchor inline", () => {
    renderView([
      link("Target", {
        subpath: "Gone",
        subpathKind: "missing",
        display: "Gone",
      }),
    ]);
    expect(screen.getByText("Heading not found")).toBeInTheDocument();
  });

  it("shows heading and block kind labels", () => {
    renderView([
      link("note", { subpath: "Intro", subpathKind: "heading", display: "Intro" }),
      link("note", { subpath: "^abc", subpathKind: "block", display: "abc" }),
    ]);
    expect(screen.getByText("heading")).toBeInTheDocument();
    expect(screen.getByText("block")).toBeInTheDocument();
  });

  it("highlights the matched text inside an unlinked excerpt", () => {
    renderView([], [match], {});
    const accent = screen.getByText("alpha");
    expect(accent.className).toContain("accent");
    expect(
      screen.getByRole("button", { name: /The alpha note · line 7/ }),
    ).toBeInTheDocument();
  });

  it("renders candidate files as wrapping full-name chips", () => {
    renderView([], [match], {});
    expect(
      screen.getByRole("button", { name: "Create link to one/alpha.md" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create link to two/beta.md" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("outgoing-match-chips").className).toContain(
      "flex-wrap",
    );
  });

  it("filters unlinked mentions by candidate file path", async () => {
    renderView([], [match], {});
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle outgoing links filter" }),
    );
    const filterInput = await screen.findByRole("textbox", {
      name: "Filter outgoing links",
    });
    fireEvent.change(filterInput, { target: { value: "no-such-mention" } });
    expect(
      screen.queryByRole("button", { name: "Create link to one/alpha.md" }),
    ).not.toBeInTheDocument();

    fireEvent.change(filterInput, { target: { value: "two/beta" } });
    expect(
      screen.getByRole("button", { name: "Create link to two/beta.md" }),
    ).toBeInTheDocument();
  });
});
