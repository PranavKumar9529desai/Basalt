import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemePickerModal } from "./ThemePickerModal";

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
vi.mock("../lib/useLiveThemePreview", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../lib/useLiveThemePreview")>();
  return {
    ...actual,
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
    expect(screen.getByText("Dark")).toBeTruthy();
    expect(
      screen.getAllByText("Basalt Workspace").length,
    ).toBeGreaterThan(0);
  });

  it("calls revert when clicking the backdrop", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);

    const backdrop = screen.getByLabelText("Close backdrop");
    fireEvent.click(backdrop);
    expect(mockRevert).toHaveBeenCalledTimes(1);
  });
});
