import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { themes } from "@workspace/theme/manifest";
import { ThemePickerModal } from "./ThemePickerModal";

const defaultDarkLabel =
  themes.find((t) => t.id === "dark")?.label ?? "Basalt";

// Mock the controller store — everything else (`THEME_PICKER_MODAL_ID`
// included) stays real, so the component's other imports keep resolving.
const mockCommit = vi.fn();
const mockRevert = vi.fn();
const mockSetCandidate = vi.fn();

let mockState = {
  isOpen: true,
  initialThemeId: "dark",
  candidateThemeId: "dark",
  setCandidate: mockSetCandidate,
  commit: mockCommit,
  revert: mockRevert,
};

// The store functions below read `mockState` lazily (call time), never at
// mock-construction time, so the hoisted factory is TDZ-safe.
vi.mock("../lib/useLiveThemePreview", async () => {
  return {
    useLiveThemePreviewStore: Object.assign(
      (selector?: (s: typeof mockState) => any) =>
        selector ? selector(mockState) : mockState,
      {
        getState: () => mockState,
      },
    ),
  };
});

describe("ThemePickerModal", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("does not render when isOpen is false", () => {
    mockState = { ...mockState, isOpen: false };
    const { container } = render(<ThemePickerModal />);
    expect(container.firstChild).toBeNull();
  });

  it("renders carousel and active theme name when open", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);
    expect(screen.getByText(defaultDarkLabel)).toBeTruthy();
    expect(screen.getAllByText("Basalt Workspace").length).toBeGreaterThan(0);
  });

  it("calls revert when the backdrop is pressed", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);

    const backdrop = document.querySelector<HTMLElement>(
      "[data-slot='dialog-backdrop']",
    );
    expect(backdrop).toBeTruthy();
    fireEvent.pointerDown(backdrop as HTMLElement);
    fireEvent.pointerUp(backdrop as HTMLElement);
    expect(mockRevert).toHaveBeenCalledTimes(1);
  });

  it("calls revert exactly once on Escape", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);

    const inside = screen.getByRole("button", {
      name: `${defaultDarkLabel} theme preview`,
      hidden: true,
    });
    fireEvent.keyDown(inside, { key: "Escape" });
    expect(mockRevert).toHaveBeenCalledTimes(1);
  });

  it("confirms the active theme on Enter", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);

    const inside = screen.getByRole("button", {
      name: `${defaultDarkLabel} theme preview`,
      hidden: true,
    });
    fireEvent.keyDown(inside, { key: "Enter" });
    expect(mockCommit).toHaveBeenCalledTimes(1);
  });

  it("keeps the theme-picker modal id on the dialog content", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);

    expect(document.getElementById("basalt-theme-picker-modal")).toBeTruthy();
  });
});
