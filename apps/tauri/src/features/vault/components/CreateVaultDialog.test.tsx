import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { CreateVaultDialog } from "./CreateVaultDialog";

describe("CreateVaultDialog", () => {
  it("renders when open and displays title and input fields", () => {
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        defaultParentPath="/home/user/Documents"
      />,
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Create New Vault" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/vault name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/location/i)).toBeInTheDocument();
  });

  it("does not render dialog content when closed", () => {
    render(
      <CreateVaultDialog
        open={false}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("disables Create Vault button when name is empty", () => {
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const createButton = screen.getByRole("button", { name: /create vault/i });
    expect(createButton).toBeDisabled();
  });

  it("shows validation error when vault name contains forbidden characters", () => {
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i);
    fireEvent.change(nameInput, { target: { value: "My/Vault" } });

    expect(
      screen.getByText(/vault name cannot contain special characters/i),
    ).toBeInTheDocument();
    const createButton = screen.getByRole("button", { name: /create vault/i });
    expect(createButton).toBeDisabled();
  });

  it("calls onPickParent when clicking Browse and updates location", async () => {
    const onPickParent = vi.fn().mockResolvedValue("/custom/vaults");
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        onPickParent={onPickParent}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const browseButton = screen.getByRole("button", { name: /browse/i });
    fireEvent.click(browseButton);

    await waitFor(() => {
      expect(onPickParent).toHaveBeenCalledTimes(1);
    });

    const locationInput = screen.getByLabelText(/location/i);
    expect(locationInput).toHaveValue("/custom/vaults");
  });

  it("submits valid name and parent path and closes dialog", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onOpenChange = vi.fn();
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={onOpenChange}
        onSubmit={onSubmit}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i);
    fireEvent.change(nameInput, { target: { value: "Personal Notes" } });

    expect(
      screen.getByText("/home/user/Documents/Personal Notes"),
    ).toBeInTheDocument();

    const createButton = screen.getByRole("button", { name: /create vault/i });
    expect(createButton).not.toBeDisabled();
    fireEvent.click(createButton);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        "/home/user/Documents",
        "Personal Notes",
      );
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("displays error when onSubmit fails", async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValue(new Error("Folder already exists"));
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={onSubmit}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i);
    fireEvent.change(nameInput, { target: { value: "Duplicate" } });

    const createButton = screen.getByRole("button", { name: /create vault/i });
    fireEvent.click(createButton);

    await waitFor(() => {
      expect(screen.getByText("Folder already exists")).toBeInTheDocument();
    });
  });

  it("formats Windows paths with backslash separator in destination preview", () => {
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        defaultParentPath={"C:\\Users\\User\\Documents"}
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i);
    fireEvent.change(nameInput, { target: { value: "Personal Notes" } });

    expect(
      screen.getByText("C:\\Users\\User\\Documents\\Personal Notes"),
    ).toBeInTheDocument();
  });

  it("rejects Windows reserved system names like CON, NUL, AUX", () => {
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i);
    fireEvent.change(nameInput, { target: { value: "CON" } });

    expect(
      screen.getByText(
        /vault name cannot use reserved system device name "CON"/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create vault/i }),
    ).toBeDisabled();
  });

  it("rejects vault names ending with a dot or space", () => {
    render(
      <CreateVaultDialog
        open={true}
        onOpenChange={vi.fn()}
        onSubmit={vi.fn()}
        defaultParentPath="/home/user/Documents"
      />,
    );

    const nameInput = screen.getByLabelText(/vault name/i);
    fireEvent.change(nameInput, { target: { value: "MyVault." } });

    expect(
      screen.getByText(/vault name cannot end with a dot or space/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create vault/i }),
    ).toBeDisabled();
  });
});
