import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { BacklinkEntry } from "../types";
import { BacklinksView } from "./BacklinksView";

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a non-zero viewport so the rows
// are actually rendered and assertable.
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

const entry = (
  name: string,
  mentions: BacklinkEntry["mentions"] = [],
): BacklinkEntry => ({ path: `notes/${name}.md`, name, mentions });

const emptyUnlinked: BacklinkEntry[] = [];
const noLink = async () => false;

describe("BacklinksView", () => {
  it("shows the empty state when there are no backlinks", () => {
    render(
      <BacklinksView
        backlinks={[]}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );
    expect(screen.getByText("No notes link here yet.")).toBeInTheDocument();
    expect(screen.getByText("Unlinked mentions")).toBeInTheDocument();
  });

  it("renders note headings, mention excerpts, and frontmatter-only hints", async () => {
    const backlinks = [
      entry("a", [{ line: 3, excerpt: "See [[b]] for the plan" }]),
      entry("b", [
        { line: 1, excerpt: "Mention one" },
        { line: 7, excerpt: "Mention two" },
      ]),
      entry("c"),
    ];
    render(
      <BacklinksView
        backlinks={backlinks}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    expect(await screen.findByText("a")).toBeInTheDocument();
    expect(screen.getByText("See [[b]] for the plan")).toBeInTheDocument();
    expect(screen.getByText("b")).toBeInTheDocument();
    expect(screen.getByText("Mention one")).toBeInTheDocument();
    expect(screen.getByText("Mention two")).toBeInTheDocument();
    expect(screen.getByText("c")).toBeInTheDocument();
    expect(screen.getByText("Linked in frontmatter")).toBeInTheDocument();
  });

  it("opens the note at the mention line when an excerpt is clicked", async () => {
    const onOpenNote = vi.fn();
    const backlinks = [entry("a", [{ line: 4, excerpt: "Mention here" }])];
    render(
      <BacklinksView
        backlinks={backlinks}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={onOpenNote}
        onLinkMention={noLink}
      />,
    );

    fireEvent.click(await screen.findByText("Mention here"));
    expect(onOpenNote).toHaveBeenCalledWith("notes/a.md", 4);
  });

  it("opens the note itself when its heading is clicked", async () => {
    const onOpenNote = vi.fn();
    const backlinks = [entry("a", [{ line: 1, excerpt: "Some excerpt" }])];
    render(
      <BacklinksView
        backlinks={backlinks}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={onOpenNote}
        onLinkMention={noLink}
      />,
    );

    fireEvent.click(await screen.findByText("a"));
    expect(onOpenNote).toHaveBeenCalledWith("notes/a.md");
  });

  it("filters entries by note name after opening the search bar", async () => {
    render(
      <BacklinksView
        backlinks={[entry("alpha"), entry("beta")]}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "Filter backlinks" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle backlinks filter" }));
    const filterInput = await screen.findByRole("textbox", { name: "Filter backlinks" });
    expect(filterInput).toHaveFocus();
    fireEvent.change(filterInput, {
      target: { value: "alp" },
    });
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.queryByText("beta")).not.toBeInTheDocument();

    fireEvent.keyDown(filterInput, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Filter backlinks" })).not.toBeInTheDocument();
    expect(screen.getByText("beta")).toBeInTheDocument();
  });

  it("reports linked notes and unlinked mention lines in the section headers", () => {
    render(
      <BacklinksView
        backlinks={[entry("a"), entry("b")]}
        unlinkedMentions={[entry("c", [{ line: 2, excerpt: "loose" }])]}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("keeps the section counts equal to the filtered counts", async () => {
    render(
      <BacklinksView
        backlinks={[
          entry("alpha", [{ line: 1, excerpt: "keep this" }]),
          entry("beta", [{ line: 2, excerpt: "drop this" }]),
        ]}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle backlinks filter" }));
    fireEvent.change(await screen.findByLabelText("Filter backlinks"), {
      target: { value: "keep" },
    });
    const linkedSection = screen.getByRole("button", {
      name: /Collapse linked mentions/i,
    });
    expect(within(linkedSection).getByText("1")).toBeInTheDocument();
    expect(within(linkedSection).queryByText("2")).not.toBeInTheDocument();
  });

  it("folds each section from its header", async () => {
    const onToggleUnlinked = vi.fn();
    render(
      <BacklinksView
        backlinks={[entry("a", [{ line: 1, excerpt: "Some excerpt" }])]}
        unlinkedMentions={[
          entry("c", [{ line: 3, excerpt: "loose mention", matchText: "c" }]),
        ]}
        onToggleUnlinked={onToggleUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Collapse linked mentions" }),
    );
    expect(screen.queryByText("Some excerpt")).not.toBeInTheDocument();
    expect(screen.getByText("Linked mentions")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse unlinked mentions" }),
    );
    expect(onToggleUnlinked).toHaveBeenCalled();
  });

  it("keeps the unlinked header available while its data loads lazily", async () => {
    const onToggleUnlinked = vi.fn();
    render(
      <BacklinksView
        backlinks={[entry("a", [{ line: 1, excerpt: "Some excerpt" }])]}
        unlinkedMentions={emptyUnlinked}
        unlinkedExpanded={false}
        onToggleUnlinked={onToggleUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    expect(
      await screen.findByRole("button", { name: "Expand unlinked mentions" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/0 unlinked/)).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Expand unlinked mentions" }),
    );
    expect(onToggleUnlinked).toHaveBeenCalled();
  });

  it("opens rows from spans without native title tooltips", async () => {
    render(
      <BacklinksView
        backlinks={[entry("a", [{ line: 4, excerpt: "Mention here" }])]}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    expect(await screen.findByText("a")).not.toHaveAttribute("title");
    expect(screen.getByText("Mention here")).not.toHaveAttribute("title");
    expect(screen.getByText("L4")).toBeInTheDocument();
  });

  it("filters linked mentions by excerpt text", async () => {
    render(
      <BacklinksView
        backlinks={[
          entry("alpha", [
            { line: 1, excerpt: "keep this" },
            { line: 2, excerpt: "drop this" },
          ]),
        ]}
        unlinkedMentions={emptyUnlinked}
        onOpenNote={() => {}}
        onLinkMention={noLink}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle backlinks filter" }));
    fireEvent.change(await screen.findByLabelText("Filter backlinks"), {
      target: { value: "keep" },
    });
    expect(screen.getByText("keep this")).toBeInTheDocument();
    expect(screen.queryByText("drop this")).not.toBeInTheDocument();
  });

  it("offers a link action for each unlinked mention", async () => {
    const mention = {
      line: 2,
      excerpt: "Read about Basalt",
      matchText: "Basalt",
    };
    const onLinkMention = vi.fn().mockResolvedValue(true);
    render(
      <BacklinksView
        backlinks={[]}
        unlinkedMentions={[entry("source", [mention])]}
        onOpenNote={() => {}}
        onLinkMention={onLinkMention}
      />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Link mention in source" }),
    );
    expect(onLinkMention).toHaveBeenCalledWith("notes/source.md", mention);
  });
});
