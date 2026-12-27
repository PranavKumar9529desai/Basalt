import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { BacklinkEntry } from "../types";
import {
  mountBacklinksView,
  type BacklinksViewHandle,
  type BacklinksViewProps,
} from "./BacklinksView.native";

// @tanstack/virtual-core measures the scroll element via offsetHeight /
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

const mounted: Array<{
  container: HTMLDivElement;
  handle: BacklinksViewHandle;
}> = [];

afterEach(() => {
  for (const { container, handle } of mounted.splice(0)) {
    handle.destroy();
    container.remove();
  }
});

function renderView(props: BacklinksViewProps): BacklinksViewHandle {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountBacklinksView(container, props);
  mounted.push({ container, handle });
  return handle;
}

const entry = (
  name: string,
  mentions: BacklinkEntry["mentions"] = [],
  path = `notes/${name}.md`,
): BacklinkEntry => ({ path, name, mentions });

const emptyUnlinked: BacklinkEntry[] = [];
const noLink = async () => false;

function expandNote(name: string) {
  fireEvent.click(
    screen.getByRole("button", { name: `Expand mentions in ${name}` }),
  );
}

describe("BacklinksView", () => {
  it("shows the empty state when there are no backlinks at all", () => {
    renderView({
      backlinks: [],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    expect(screen.getByText("No backlinks")).toBeInTheDocument();
    expect(screen.getByText(/will appear here/i)).toBeInTheDocument();
    expect(screen.queryByText("Unlinked mentions")).not.toBeInTheDocument();
  });

  it("shows the shared header with title and total count", async () => {
    renderView({
      backlinks: [entry("a"), entry("b")],
      unlinkedMentions: [entry("c", [{ line: 2, excerpt: "loose" }])],
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    expect(await screen.findByText("Backlinks")).toBeInTheDocument();
    const headerCount = screen.getByTestId("backlinks-total-count");
    expect(headerCount.textContent).toBe("2");
    expect(headerCount.className).toContain("sat-type-micro");
    expect(headerCount.className).toContain("tabular-nums");
    expect(headerCount.className).not.toContain("sat-type-label");
  });

  it("keeps mentions collapsed by default and expands them from the chevron", async () => {
    renderView({
      backlinks: [
        entry("a", [{ line: 3, excerpt: "See [[b]] for the plan" }]),
      ],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    expect(await screen.findByText("a")).toBeInTheDocument();
    expect(
      screen.queryByText("See [[b]] for the plan"),
    ).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Expand mentions in a" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByText("See [[b]] for the plan")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Collapse mentions in a" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("renders frontmatter-only hints when a mention-less note is expanded", async () => {
    renderView({
      backlinks: [entry("c")],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("c");
    expandNote("c");
    expect(screen.getByText("Linked in frontmatter")).toBeInTheDocument();
  });

  it("opens the note at the mention line when an excerpt is clicked", async () => {
    const onOpenNote = vi.fn();
    const backlinks = [entry("a", [{ line: 4, excerpt: "Mention here" }])];
    renderView({
      backlinks,
      unlinkedMentions: emptyUnlinked,
      onOpenNote,
      onLinkMention: noLink,
    });
    await screen.findByText("a");
    expandNote("a");
    fireEvent.click(screen.getByText("Mention here"));
    expect(onOpenNote).toHaveBeenCalledWith("notes/a.md", 4);
  });

  it("opens the note itself when its heading is clicked, without toggling mentions", async () => {
    const onOpenNote = vi.fn();
    const backlinks = [entry("a", [{ line: 1, excerpt: "Some excerpt" }])];
    renderView({
      backlinks,
      unlinkedMentions: emptyUnlinked,
      onOpenNote,
      onLinkMention: noLink,
    });
    fireEvent.click(await screen.findByText("a"));
    expect(onOpenNote).toHaveBeenCalledWith("notes/a.md");
    expect(screen.queryByText("Some excerpt")).not.toBeInTheDocument();
  });

  it("caps visible mentions at three and reveals the rest from the expander", async () => {
    const mentions = [1, 2, 3, 4, 5].map((line) => ({
      line,
      excerpt: `Mention ${line}`,
    }));
    renderView({
      backlinks: [entry("a", mentions)],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("a");
    expandNote("a");
    expect(screen.getByText("Mention 1")).toBeInTheDocument();
    expect(screen.getByText("Mention 3")).toBeInTheDocument();
    expect(screen.queryByText("Mention 4")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "+2 more mentions" }));
    expect(screen.getByText("Mention 4")).toBeInTheDocument();
    expect(screen.getByText("Mention 5")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "+2 more mentions" }),
    ).not.toBeInTheDocument();
  });

  it("highlights the matched text inside an excerpt", async () => {
    const view = renderView({
      backlinks: [
        entry("a", [
          {
            line: 2,
            excerpt: "Read about Basalt today",
            matchText: "basalt",
          },
          { line: 3, excerpt: "Plain excerpt without a match" },
        ]),
      ],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("a");
    expandNote("a");
    const mark = view.element.querySelector("mark");
    expect(mark?.textContent).toBe("Basalt");
    const plainButton = screen.getByRole("button", {
      name: /Plain excerpt without a match/,
    });
    expect(within(plainButton).queryByText("x")).not.toBeInTheDocument();
    expect(view.element.querySelectorAll("mark")).toHaveLength(1);
  });

  it("gives mention rows an accessible name with note, line, and excerpt", async () => {
    renderView({
      backlinks: [entry("alpha", [{ line: 42, excerpt: "Mention here" }])],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("alpha");
    expandNote("alpha");
    expect(
      screen.getByRole("button", { name: "alpha line 42: Mention here" }),
    ).toBeInTheDocument();
    expect(screen.getByText("L42")).toBeInTheDocument();
  });

  it("filters entries by note name after opening the search bar", async () => {
    renderView({
      backlinks: [entry("alpha"), entry("beta")],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    expect(
      screen.queryByRole("textbox", { name: "Filter backlinks" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle backlinks filter" }),
    );
    const filterInput = await screen.findByRole("textbox", {
      name: "Filter backlinks",
    });
    expect(filterInput).toHaveFocus();
    fireEvent.change(filterInput, { target: { value: "alp" } });
    expect(screen.getByText("alpha")).toBeInTheDocument();
    expect(screen.queryByText("beta")).not.toBeInTheDocument();

    fireEvent.keyDown(filterInput, { key: "Escape" });
    expect(
      screen.queryByRole("textbox", { name: "Filter backlinks" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("beta")).toBeInTheDocument();
  });

  it("filters linked mentions by excerpt text", async () => {
    renderView({
      backlinks: [
        entry("alpha", [
          { line: 1, excerpt: "keep this" },
          { line: 2, excerpt: "drop this" },
        ]),
      ],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle backlinks filter" }),
    );
    fireEvent.change(await screen.findByLabelText("Filter backlinks"), {
      target: { value: "keep" },
    });
    expect(screen.getByText("keep this")).toBeInTheDocument();
    expect(screen.queryByText("drop this")).not.toBeInTheDocument();
  });

  it("keeps the section counts equal to the filtered counts", async () => {
    renderView({
      backlinks: [
        entry("alpha", [{ line: 1, excerpt: "keep this" }]),
        entry("beta", [{ line: 2, excerpt: "drop this" }]),
      ],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Toggle backlinks filter" }),
    );
    fireEvent.change(await screen.findByLabelText("Filter backlinks"), {
      target: { value: "keep" },
    });
    const linkedSection = screen.getByRole("button", {
      name: /Collapse linked mentions/i,
    });
    expect(within(linkedSection).getByText("1")).toBeInTheDocument();
    expect(within(linkedSection).queryByText("2")).not.toBeInTheDocument();
  });

  it("sorts by most mentions from the sort menu", async () => {
    const view = renderView({
      backlinks: [
        entry("alpha", [{ line: 1, excerpt: "one" }]),
        entry("beta", [
          { line: 1, excerpt: "one" },
          { line: 2, excerpt: "two" },
          { line: 3, excerpt: "three" },
        ]),
      ],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("alpha");
    const orderBefore = view.element.textContent ?? "";
    expect(orderBefore.indexOf("alpha")).toBeLessThan(
      orderBefore.indexOf("beta"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Sort backlinks" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /Most mentions/ }),
    );
    const orderAfter = view.element.textContent ?? "";
    expect(orderAfter.indexOf("beta")).toBeLessThan(
      orderAfter.indexOf("alpha"),
    );
  });

  it("collapses every folder and note group from collapse-all", async () => {
    renderView({
      backlinks: [
        entry("a", [{ line: 1, excerpt: "Some excerpt" }], "projects/a.md"),
        entry("b", [{ line: 1, excerpt: "Other excerpt" }], "notes/b.md"),
      ],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("a");
    expandNote("a");
    expect(screen.getByText("Some excerpt")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(screen.queryByText("Some excerpt")).not.toBeInTheDocument();
    expect(screen.queryByText("a")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Expand folder projects/ }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("folds each section from its header", async () => {
    const onToggleUnlinked = vi.fn();
    renderView({
      backlinks: [entry("a", [{ line: 1, excerpt: "Some excerpt" }])],
      unlinkedMentions: [
        entry("c", [{ line: 3, excerpt: "loose mention", matchText: "c" }]),
      ],
      unlinkedExpanded: true,
      onToggleUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    await screen.findByText("a");
    expandNote("a");
    expect(screen.getByText("Some excerpt")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse linked mentions" }),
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
    renderView({
      backlinks: [entry("a", [{ line: 1, excerpt: "Some excerpt" }])],
      unlinkedMentions: emptyUnlinked,
      unlinkedExpanded: false,
      onToggleUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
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
    renderView({
      backlinks: [entry("a", [{ line: 4, excerpt: "Mention here" }])],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    expect(await screen.findByText("a")).not.toHaveAttribute("title");
    expandNote("a");
    expect(screen.getByText("Mention here")).not.toHaveAttribute("title");
    expect(screen.getByText("L4")).toBeInTheDocument();
  });

  it("offers a link action for each unlinked mention", async () => {
    const mention = {
      line: 2,
      excerpt: "Read about Basalt",
      matchText: "Basalt",
    };
    const onLinkMention = vi.fn().mockResolvedValue(true);
    renderView({
      backlinks: [],
      unlinkedMentions: [entry("source", [mention])],
      unlinkedExpanded: true,
      onOpenNote: () => {},
      onLinkMention,
    });
    const chip = await screen.findByRole("button", {
      name: "Link mention in source",
    });
    expect(chip.textContent).toContain("Basalt");
    fireEvent.click(chip);
    expect(onLinkMention).toHaveBeenCalledWith("notes/source.md", mention);
  });

  it("starts the unlinked section collapsed by default", async () => {
    renderView({
      backlinks: [entry("a", [{ line: 1, excerpt: "Some excerpt" }])],
      unlinkedMentions: [
        entry("c", [{ line: 3, excerpt: "loose mention", matchText: "c" }]),
      ],
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    expect(
      await screen.findByRole("button", { name: "Expand unlinked mentions" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Link mention in c" }),
    ).not.toBeInTheDocument();
  });

  it("positions virtual rows absolutely and preserves existing row nodes on toggle", async () => {
    renderView({
      backlinks: [entry("a", [{ line: 1, excerpt: "Mention in [[target]]" }])],
      unlinkedMentions: emptyUnlinked,
      onOpenNote: () => {},
      onLinkMention: noLink,
    });
    const list = await screen.findByTestId("backlinks-list");
    const inner = list.firstElementChild as HTMLElement;
    expect(inner.style.position).toBe("relative");
    const rowsBefore = [...inner.children] as HTMLElement[];
    expect(rowsBefore.length).toBeGreaterThanOrEqual(3);
    rowsBefore.forEach((row, index) => {
      expect(row.style.position).toBe("absolute");
      expect(row.style.top).toBe("0px");
      expect(row.style.left).toBe("0px");
      expect(row.style.width).toBe("100%");
      expect(row.style.transform).toBe(`translateY(${index * 26}px)`);
    });

    const firstRowBefore = rowsBefore[0];
    expandNote("a");
    expect(inner.firstElementChild).toBe(firstRowBefore);
    expect(screen.getByText("Mention in [[target]]")).toBeInTheDocument();
  });
});
