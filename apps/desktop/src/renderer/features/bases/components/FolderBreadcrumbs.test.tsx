import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FolderBreadcrumbs } from "./FolderBreadcrumbs";

describe("FolderBreadcrumbs", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders clickable ancestor breadcrumbs and navigates to parent folders on click", () => {
    const onNavigate = vi.fn();
    render(
      <FolderBreadcrumbs
        folderPath="projects/sub/deep"
        onNavigate={onNavigate}
      />,
    );

    const vaultBtn = screen.getByRole("button", { name: "Vault" });
    const projectsBtn = screen.getByRole("button", { name: "projects" });
    const subBtn = screen.getByRole("button", { name: "sub" });
    const current = screen.getByText("deep");

    expect(current).toHaveAttribute("aria-current", "page");

    fireEvent.click(vaultBtn);
    expect(onNavigate).toHaveBeenLastCalledWith("folder://", expect.anything());

    fireEvent.click(projectsBtn);
    expect(onNavigate).toHaveBeenLastCalledWith(
      "folder://projects",
      expect.anything(),
    );

    fireEvent.click(subBtn, { ctrlKey: true });
    expect(onNavigate).toHaveBeenLastCalledWith(
      "folder://projects/sub",
      expect.objectContaining({ ctrlKey: true }),
    );
  });

  it("renders Vault as current when folderPath is empty", () => {
    render(<FolderBreadcrumbs folderPath="" onNavigate={vi.fn()} />);

    const vault = screen.getByText("Vault");
    expect(vault).toHaveAttribute("aria-current", "page");
  });
});
