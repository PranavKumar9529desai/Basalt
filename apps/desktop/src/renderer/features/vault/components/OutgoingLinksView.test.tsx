import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import {
  mountOutgoingLinksView,
  type OutgoingLinksViewHandle,
  type OutgoingLinksViewProps,
} from "./OutgoingLinksView.native";

const mounted: Array<{
  container: HTMLDivElement;
  handle: OutgoingLinksViewHandle;
}> = [];

afterEach(() => {
  for (const { container, handle } of mounted.splice(0)) {
    handle.destroy();
    container.remove();
  }
});

function mountView(props: OutgoingLinksViewProps): OutgoingLinksViewHandle {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountOutgoingLinksView(container, props);
  mounted.push({ container, handle });
  return handle;
}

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
    onOpenLink?: (entry: OutgoingLinkEntry) => void | Promise<boolean>;
    onOpenMatch?: (match: OutgoingUnlinkedMatch) => void;
    onLinkMatch?: (
      match: OutgoingUnlinkedMatch,
      file: string,
    ) => Promise<boolean>;
  } = {},
) {
  return mountView({
    links,
    unlinkedMentions,
    unlinkedExpanded: true,
    onOpenLink: handlers.onOpenLink ?? vi.fn(),
    onOpenMatch: handlers.onOpenMatch ?? vi.fn(),
    onLinkMatch: handlers.onLinkMatch ?? (async () => false),
  });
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
      link("note", {
        subpath: "Intro",
        subpathKind: "heading",
        display: "Intro",
      }),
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

  it("renders candidate files as nowrap truncating full-name chips", () => {
    renderView([], [match], {});
    expect(
      screen.getByRole("button", { name: "Create link to one/alpha.md" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create link to two/beta.md" }),
    ).toBeInTheDocument();
    const chips = screen.getByTestId("outgoing-match-chips");
    expect(chips.className).toContain("flex-nowrap");
    expect(chips.className).toContain("overflow-hidden");
    expect(chips.className).toContain("min-w-0");
    expect(chips.className).not.toContain("flex-wrap");
  });

  it("keeps two long-name candidate chips inside the fixed-height match row", () => {
    const longMatch: OutgoingUnlinkedMatch = {
      ...match,
      files: [
        "a-very-long-folder-name/the-first-candidate-note.md",
        "another-long-folder-name/the-second-candidate-note.md",
      ],
    };
    renderView([], [longMatch], {});
    const chips = screen.getByTestId("outgoing-match-chips");
    const first = screen.getByRole("button", {
      name: "Create link to a-very-long-folder-name/the-first-candidate-note.md",
    });
    expect(chips.className).toContain("flex-nowrap");
    expect(chips.className).toContain("overflow-hidden");
    expect(chips.className).not.toContain("flex-wrap");
    expect(first.className).toContain("min-w-0");
    // The chip label truncates (with the full name on the span) instead of
    // wrapping onto a second line that paints over the next virtual row.
    const label = first.querySelector("span");
    expect(label?.textContent).toBe(
      "a-very-long-folder-name/the-first-candidate-note.md",
    );
    expect(label?.className).toContain("truncate");
    expect(label).not.toHaveAttribute("title");
    expect(label?.textContent).toBe(
      "a-very-long-folder-name/the-first-candidate-note.md",
    );
  });

  it("shows a create-failure alert when opening an unresolved link resolves false", async () => {
    const onOpenLink = vi.fn().mockResolvedValue(false);
    const ghost = link("Ghost", { resolvedPath: null, subtext: "Ghost" });
    renderView([ghost], emptyUnlinked, { onOpenLink });

    fireEvent.click(
      screen.getByRole("button", { name: /Ghost.*not created yet/i }),
    );
    expect(
      await screen.findByText(
        'Couldn\'t create "Ghost" \u2014 the name may not be a valid path.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      'Couldn\'t create "Ghost"',
    );
    // The panel itself stays put so the user can retry or correct the name.
    expect(screen.getByText("Outgoing links")).toBeInTheDocument();
    expect(screen.getByText("Not created yet")).toBeInTheDocument();
  });

  it("has no sort menu (links keep first-occurrence order)", () => {
    renderView([link("alpha")]);
    expect(
      screen.queryByRole("button", { name: "Sort outgoing links" }),
    ).not.toBeInTheDocument();
  });

  it("shows one centered no-matches state when a filter matches nothing", async () => {
    renderView([link("alpha")], [match], {});
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle outgoing links filter" }),
    );
    const filterInput = await screen.findByRole("textbox", {
      name: "Filter outgoing links",
    });
    fireEvent.change(filterInput, { target: { value: "no-such-mention" } });
    expect(screen.getByText(/No matches for/)).toBeInTheDocument();
    expect(screen.queryByText("No matching links.")).not.toBeInTheDocument();
    expect(
      screen.queryByText("No matching unlinked mentions."),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(screen.getAllByText("alpha").length).toBeGreaterThan(0);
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
