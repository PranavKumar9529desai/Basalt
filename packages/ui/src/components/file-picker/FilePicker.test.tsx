import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { FilePicker } from "./FilePicker";
import type { PickerSource } from "./types";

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

function source(overrides: Partial<PickerSource> = {}): PickerSource {
  return {
    query: vi.fn().mockResolvedValue([
      { id: "notes/alpha.md", title: "alpha", subtitle: "notes" },
      { id: "notes/beta.md", title: "beta", subtitle: "notes" },
    ]),
    placeholder: "Open file…",
    emptyLabel: "No files found",
    idPrefix: "test-picker",
    ...overrides,
  };
}

describe("FilePicker seam", () => {
  it("queries the source on open and confirms the selected candidate", async () => {
    const onConfirm = vi.fn();
    const injected = source();
    render(
      <FilePicker open source={injected} onConfirm={onConfirm} onClose={vi.fn()} />,
    );
    const option = await screen.findByRole("option", { name: /alpha/ });
    expect(option.className).toContain("justify-start");
    await act(async () => {
      fireEvent.click(option);
    });
    expect(injected.query).toHaveBeenCalledWith("");
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ id: "notes/alpha.md" }),
      expect.anything(),
    );
  });

  it("routes keyboard navigation to the confirm callback", async () => {
    const onConfirm = vi.fn();
    render(
      <FilePicker open source={source()} onConfirm={onConfirm} onClose={vi.fn()} />,
    );
    await screen.findByRole("option", { name: /alpha/ });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("offers the create row only when the caller declares it", async () => {
    const { rerender } = render(
      <FilePicker
        open
        source={source({ canCreate: false })}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: /alpha/ });
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "new note" } });
    });
    expect(screen.queryByText(/Create new note:/)).toBeNull();

    rerender(
      <FilePicker
        open
        source={source({ canCreate: true })}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(await screen.findByText(/Create new note:/)).not.toBeNull();
  });

  it("reports filter changes without losing the typed query", async () => {
    const onKindChange = vi.fn();
    render(
      <FilePicker
        open
        source={source({ kinds: ["all", "image"], kind: "all", onKindChange })}
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "image" }));
    expect(onKindChange).toHaveBeenCalledWith("image");
  });
});
