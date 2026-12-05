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

  it("collapses leading crumbs into a hidden-folder menu when the pane is narrow", async () => {
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        width: 240,
        height: 32,
        top: 0,
        left: 0,
        right: 240,
        bottom: 32,
        toJSON: () => ({}),
      } as DOMRect);
    const onNavigate = vi.fn();

    try {
      const { container } = render(
        <FolderBreadcrumbs folderPath="projects/sub/deep" onNavigate={onNavigate} />,
      );

      expect(
        container.querySelector('[data-breadcrumbs-compact="true"]'),
      ).not.toBeNull();
      expect(screen.queryByRole("button", { name: "projects" })).toBeNull();
      expect(screen.getByRole("button", { name: "sub" })).toBeInTheDocument();
      expect(screen.getByText("deep")).toHaveAttribute("aria-current", "page");

      fireEvent.click(screen.getByRole("button", { name: "Show hidden folders" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "projects" }));
      expect(onNavigate).toHaveBeenLastCalledWith(
        "folder://projects",
        expect.anything(),
      );
    } finally {
      rectSpy.mockRestore();
    }
  });
});
