import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

describe("Badge", () => {
  it("renders children in the badge slot with the default secondary variant", () => {
    const { container } = render(<Badge>New</Badge>);
    const badge = screen.getByText("New");
    expect(badge.getAttribute("data-slot")).toBe("badge");
    expect(badge.className).toContain("bg-[var(--sat-surface-2)]");
    expect(badge.className).toContain("border-[var(--sat-layout-border)]");
    expect(badge.className).toContain("text-[var(--sat-text-secondary)]");
    expect(container.querySelectorAll('[data-slot="badge"]')).toHaveLength(1);
  });

  it("renders the outline variant instead of the secondary surface", () => {
    render(<Badge variant="outline">Draft</Badge>);
    const badge = screen.getByText("Draft");
    expect(badge.className).toContain("text-[var(--sat-text-muted)]");
    expect(badge.className).not.toContain("bg-[var(--sat-surface-2)]");
  });

  it("renders the success and danger state variants", () => {
    render(
      <>
        <Badge variant="success">Loaded</Badge>
        <Badge variant="danger">Failed</Badge>
      </>,
    );
    const loaded = screen.getByText("Loaded");
    expect(loaded.className).toContain("text-[var(--sat-state-success)]");
    expect(loaded.className).toContain("bg-[var(--sat-surface-2)]");
    const failed = screen.getByText("Failed");
    expect(failed.className).toContain("text-[var(--sat-state-danger)]");
    expect(failed.className).toContain("bg-[var(--sat-surface-2)]");
  });

  it("merges a caller className over the variant classes", () => {
    render(
      <Badge className="bg-[var(--sat-accent-primary)] text-[var(--sat-text-inverse)]">
        Hot
      </Badge>,
    );
    const badge = screen.getByText("Hot");
    expect(badge.className).toContain("bg-[var(--sat-accent-primary)]");
    expect(badge.className).not.toContain("bg-[var(--sat-surface-2)]");
    expect(badge.className).toContain("text-[var(--sat-text-inverse)]");
  });

  it("forwards standard span props to the rendered element", () => {
    render(
      <Badge aria-label="2 unread" title="unread">
        2
      </Badge>,
    );
    const badge = screen.getByText("2");
    expect(badge.getAttribute("aria-label")).toBe("2 unread");
    expect(badge.getAttribute("title")).toBe("unread");
  });
});
