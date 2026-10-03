import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { VaultSplash } from "./VaultSplash";

describe("VaultSplash", () => {
  it("renders the brand hero elements and action cards", () => {
    render(
      <VaultSplash
        isIndexing={false}
        status={null}
        onOpenVault={vi.fn()}
        onCreateVault={vi.fn()}
      />,
    );

    // Hero tagline
    expect(
      screen.getByText("High-Performance Markdown Workspace"),
    ).toBeInTheDocument();

    // Two action cards
    expect(screen.getByText("Open Existing Vault")).toBeInTheDocument();
    expect(
      screen.getByText("Choose a folder containing your Markdown files."),
    ).toBeInTheDocument();
    expect(screen.getByText("Create New Vault")).toBeInTheDocument();
    expect(
      screen.getByText("Create a new empty workspace in a new folder."),
    ).toBeInTheDocument();
  });

  it("calls onOpenVault when clicking 'Open Existing Vault'", () => {
    const onOpen = vi.fn();
    render(
      <VaultSplash
        isIndexing={false}
        status={null}
        onOpenVault={onOpen}
      />,
    );

    const openCard = screen.getByText("Open Existing Vault").closest("button");
    expect(openCard).not.toBeNull();
    fireEvent.click(openCard!);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("calls onCreateVault when clicking 'Create New Vault'", () => {
    const onOpen = vi.fn();
    const onCreate = vi.fn();
    render(
      <VaultSplash
        isIndexing={false}
        status={null}
        onOpenVault={onOpen}
        onCreateVault={onCreate}
      />,
    );

    const createCard = screen.getByText("Create New Vault").closest("button");
    expect(createCard).not.toBeNull();
    fireEvent.click(createCard!);

    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("opens Create New Vault dialog when clicking 'Create New Vault'", () => {
    const onOpen = vi.fn();
    render(
      <VaultSplash
        isIndexing={false}
        status={null}
        onOpenVault={onOpen}
      />,
    );

    const createCard = screen.getByText("Create New Vault").closest("button");
    expect(createCard).not.toBeNull();
    fireEvent.click(createCard!);

    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/vault name/i)).toBeInTheDocument();
  });

  it("disables cards and displays indexing state when indexing", () => {
    render(
      <VaultSplash
        isIndexing={true}
        status="Indexing vault…"
        onOpenVault={vi.fn()}
      />,
    );

    expect(screen.getByText("Indexing vault…")).toBeInTheDocument();

    const openCard = screen.getByText("Open Existing Vault").closest("button");
    const createCard = screen.getByText("Create New Vault").closest("button");

    expect(openCard).toBeDisabled();
    expect(createCard).toBeDisabled();
  });

  it("displays error status when indexing has failed", () => {
    render(
      <VaultSplash
        isIndexing={false}
        status="Error: Failed to open directory"
        onOpenVault={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Error: Failed to open directory"),
    ).toBeInTheDocument();
  });
});
