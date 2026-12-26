import { afterEach, describe, expect, it, vi } from "vitest";
import {
  breadcrumbsForPath,
  mountLeafHeaderHistory,
  mountLeafPath,
  type LeafHeaderHistory,
} from "./index";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("leaf header path", () => {
  it("renders slash-separated crumbs and the current title without a vault root", () => {
    const onCrumbClick = vi.fn();
    const handle = mountLeafPath({
      crumbs: breadcrumbsForPath("DSA/notes").crumbs,
      title: { text: "note" },
      onCrumbClick,
    });
    document.body.appendChild(handle.element);

    expect(handle.element.textContent).toBe("DSA/note");
    expect(handle.element.textContent).not.toContain("Vault");
    const crumb = handle.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Folder DSA"]',
    );
    expect(crumb).not.toBeNull();
    expect(crumb!.textContent).toBe("DSA");
    crumb!.click();
    expect(onCrumbClick).toHaveBeenCalledWith(
      { name: "DSA", path: "DSA" },
      expect.any(MouseEvent),
    );

    handle.update({
      crumbs: breadcrumbsForPath("DSA/notes").crumbs,
      title: { text: "renamed" },
    });
    expect(handle.element.textContent).toBe("DSA/renamed");
  });

  it("uses the vault label only at the root", () => {
    expect(breadcrumbsForPath("projects").crumbs).toEqual([]);
    expect(breadcrumbsForPath("projects").lastSegment).toBe("projects");
    expect(breadcrumbsForPath("").lastSegment).toBe("");
    expect(breadcrumbsForPath("a/b/c").crumbs).toEqual([
      { name: "a", path: "a" },
      { name: "b", path: "a/b" },
    ]);
  });
});

describe("leaf header history", () => {
  it("mirrors history state and navigates from the buttons", () => {
    let index = 0;
    const entries = [
      { path: "a.md", title: "A" },
      { path: "b.md", title: "B" },
    ];
    const history: LeafHeaderHistory = {
      canGoBack: () => index > 0,
      canGoForward: () => index < entries.length - 1,
      goBack: () => {
        index -= 1;
        return true;
      },
      goForward: () => {
        index += 1;
        return true;
      },
      goToHistory: () => true,
      getHistorySnapshot: () => ({ entries, index }),
      getTitle: () => entries[index]!.title,
    };
    const handle = mountLeafHeaderHistory(history);
    document.body.appendChild(handle.element);

    const back = handle.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Navigate back"]',
    )!;
    const forward = handle.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Navigate forward"]',
    )!;
    expect(back.hasAttribute("data-disabled")).toBe(true);
    expect(forward.hasAttribute("data-disabled")).toBe(false);

    forward.click();
    expect(index).toBe(1);
    handle.refresh();
    expect(back.hasAttribute("data-disabled")).toBe(false);
    expect(forward.hasAttribute("data-disabled")).toBe(true);

    handle.destroy();
    expect(handle.element.parentElement).toBeNull();
  });
});
