import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemePickerModal } from "./ThemePickerModal";

// Mock the controller store
const mockCommit = vi.fn();
const mockRevert = vi.fn();
const mockSetCandidate = vi.fn();
const mockRegisterCleanup = vi.fn(() => vi.fn());

let mockState = {
  isOpen: true,
  initialThemeId: "dark",
  candidateThemeId: "dark",
  setCandidate: mockSetCandidate,
  commit: mockCommit,
  revert: mockRevert,
  registerCleanup: mockRegisterCleanup,
};

vi.mock("../lib/useLiveThemePreview", () => ({
  useThemePickerController: () => mockState,
}));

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

  it("renders header, carousel, and navigation hints when open", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);
    expect(screen.getByText("Theme Gallery")).toBeTruthy();
    expect(screen.getByText("Quick Jump")).toBeTruthy();
    expect(screen.getByText("Apply Theme")).toBeTruthy();
  });

  it("calls revert when clicking the Esc button or backdrop", () => {
    mockState = { ...mockState, isOpen: true };
    render(<ThemePickerModal />);

    const escBtn = screen.getByLabelText("Close theme picker");
    fireEvent.click(escBtn);
    expect(mockRevert).toHaveBeenCalledTimes(1);

    const backdrop = screen.getByLabelText("Close backdrop");
    fireEvent.click(backdrop);
    expect(mockRevert).toHaveBeenCalledTimes(2);
  });
});
