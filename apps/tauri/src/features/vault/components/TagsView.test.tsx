import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { invoke } from "@tauri-apps/api/core";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TagEntry } from "../types";
import { TagsView } from "./TagsView";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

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

const tag = (tag: string, count: number): TagEntry => ({ tag, count });

describe("TagsView", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue([]);
  });

  it("loads tag counts from get_tag_counts", async () => {
    vi.mocked(invoke).mockResolvedValue([
      tag("ideas", 3),
      tag("project/2026", 2),
    ]);

    render(<TagsView onOpenTag={() => {}} />);

    expect(await screen.findByText("#ideas")).toBeInTheDocument();
    expect(screen.getByText("#project/2026")).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("get_tag_counts");
  });

  it("shows the empty state when the vault has no tags", async () => {
    render(<TagsView onOpenTag={() => {}} />);

    expect(await screen.findByText(/No tags yet/i)).toBeInTheDocument();
  });

  it("opens search with `tag:<tag>` when a pill is clicked", async () => {
    vi.mocked(invoke).mockResolvedValue([tag("ideas", 1)]);
    const onOpenTag = vi.fn();

    render(<TagsView onOpenTag={onOpenTag} />);

    fireEvent.click(await screen.findByText("#ideas"));
    expect(onOpenTag).toHaveBeenCalledWith("ideas");
  });

  it("renders each tag's note count", async () => {
    vi.mocked(invoke).mockResolvedValue([tag("ideas", 7)]);
    render(<TagsView onOpenTag={() => {}} />);

    expect(await waitFor(() => screen.getByText("7"))).toBeInTheDocument();
  });

  it("surfaces an error state when the IPC call fails", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("boom"));
    render(<TagsView onOpenTag={() => {}} />);

    expect(await screen.findByText("Could not load tags.")).toBeInTheDocument();
  });

  it("renames tag directly when there is no clash", async () => {
    vi.mocked(invoke).mockResolvedValue([tag("ideas", 3)]);
    const onOpenTag = vi.fn();
    render(<TagsView onOpenTag={onOpenTag} />);

    fireEvent.contextMenu(await screen.findByText("#ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));

    const input = screen.getByLabelText("Rename tag");
    expect(input).toHaveValue("ideas");

    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(invoke).toHaveBeenCalledWith("tag_rename", {
      oldTag: "ideas",
      newTag: "thoughts",
    });
  });

  it("prompts merge confirmation when renaming onto an existing tag (clash rule)", async () => {
    vi.mocked(invoke).mockResolvedValue([
      tag("ideas", 3),
      tag("thoughts", 5),
    ]);
    render(<TagsView onOpenTag={() => {}} />);

    fireEvent.contextMenu(await screen.findByText("#ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));

    const input = screen.getByLabelText("Rename tag");
    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Merge tags")).toBeInTheDocument();
    expect(
      screen.getByText(/Tag #thoughts already exists/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Merge" }));

    expect(invoke).toHaveBeenCalledWith("tag_rename", {
      oldTag: "ideas",
      newTag: "thoughts",
    });
  });

  it("prompts delete confirmation and deletes tag when confirmed", async () => {
    vi.mocked(invoke).mockResolvedValue([tag("ideas", 3)]);
    render(<TagsView onOpenTag={() => {}} />);

    fireEvent.contextMenu(await screen.findByText("#ideas"));
    fireEvent.click(await screen.findByText("Delete Tag"));

    expect(await screen.findByText("Delete #ideas?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(invoke).toHaveBeenCalledWith("tag_delete", { tag: "ideas" });
  });
});
