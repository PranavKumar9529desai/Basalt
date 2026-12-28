/**
 * Programmatic layout audit for mounted UI surfaces (`layout_audit`).
 */

import { collectAnimations, collectDragEvidence } from "./motionEvidence";

export const AUDIT_SURFACES = [
  "quick-switcher",
  "command-palette",
  "search",
  "settings",
  "editor",
  "sidebar-left",
  "sidebar-right",
  "tab-bar",
  "workspace",
  "bookmarks",
  "recent",
  "insert-menu",
  "table-picker",
  "dialog",
] as const;

export type AuditSurface = (typeof AUDIT_SURFACES)[number];

interface NodeDescriptor {
  tag: string;
  role: string | null;
  id: string | null;
  textSample: string;
}

const INTERACTIVE_SELECTOR =
  'button, a[href], input, textarea, select, [role="option"], [role="menuitem"], [role="tab"], [role="treeitem"]';
const ROW_SELECTOR = '[role="option"], [role="treeitem"], [role="tab"]';
const CLIPPING_OVERFLOW: ReadonlySet<string> = new Set(["hidden", "clip", "auto", "scroll"]);

function resolveSurfaceRoot(surface: string): HTMLElement | null {
  if (!(AUDIT_SURFACES as readonly string[]).includes(surface)) {
    throw new Error(
      `layout_audit: unknown surface "${surface}"; valid: ${AUDIT_SURFACES.join(", ")}`,
    );
  }
  switch (surface as AuditSurface) {
    case "quick-switcher":
      return (
        document
          .querySelector<HTMLElement>(
            'input[aria-controls="quick-switcher-results"]',
          )
          ?.closest<HTMLElement>('[role="dialog"]') ?? null
      );
    case "command-palette":
      return (
        document
          .querySelector<HTMLElement>(
            'input[aria-controls="command-palette-results"]',
          )
          ?.closest<HTMLElement>('[role="dialog"]') ?? null
      );
    case "search":
      return (
        document
          .querySelector<HTMLElement>(
            '[role="dialog"] input[aria-controls="search-result-list"]',
          )
          ?.closest<HTMLElement>('[role="dialog"]') ?? null
      );
    case "settings":
      return (
        document
          .querySelector<HTMLElement>('input[placeholder="Search settings..."]')
          ?.closest<HTMLElement>('[role="dialog"]') ?? null
      );
    case "editor":
      return (
        document.querySelector<HTMLElement>(
          ".workspace-leaf.mod-active .cm-editor",
        ) ??
        document.querySelector<HTMLElement>(".workspace-leaf .cm-editor") ??
        document.querySelector<HTMLElement>(".cm-editor")
      );
    case "sidebar-left":
      return (
        document.querySelector<HTMLElement>(
          ".workspace-split.mod-sidedock.mod-left-split",
        ) ?? document.querySelector<HTMLElement>('[data-dock-panel="left"]')
      );
    case "sidebar-right":
      return (
        document.querySelector<HTMLElement>(
          ".workspace-split.mod-sidedock.mod-right-split",
        ) ?? document.querySelector<HTMLElement>('[data-dock-panel="right"]')
      );
    case "tab-bar":
      return document.querySelector<HTMLElement>('[role="tablist"]');
    case "workspace":
      return document.querySelector<HTMLElement>(
        "[data-basalt-workspace-frame]",
      );
    case "bookmarks":
      return (
        document.querySelector<HTMLElement>('[data-bookmark-tree="true"]') ??
        document.querySelector<HTMLElement>('[data-view-type="bookmarks"]')
      );
    case "recent": {
      const first = document.querySelector<HTMLElement>(
        "li[data-recent-path]",
      );
      return (
        first?.parentElement?.parentElement ??
        document.querySelector<HTMLElement>('[data-view-type="recent-files"]')
      );
    }
    case "insert-menu":
      return document.querySelector<HTMLElement>(".basalt-insert-menu");
    case "table-picker": {
      const grids = Array.from(
        document.querySelectorAll<HTMLElement>(".prompt-grid[data-menu-grid]"),
      );
      return grids.find((grid) => isVisible(grid)) ?? null;
    }
    case "dialog": {
      const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[role="dialog"], [role="alertdialog"]',
        ),
      ).filter((dialog) => isVisible(dialog));
      return dialogs[dialogs.length - 1] ?? null;
    }
  }
}

function isVisible(el: HTMLElement): boolean {
  if (el.hidden || el.closest('[aria-hidden="true"], [hidden]')) return false;
  let current: HTMLElement | null = el;
  while (current && current !== document.body) {
    const style = getComputedStyle(current);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    ) {
      return false;
    }
    current = current.parentElement;
  }
  return true;
}

const SURFACE_ROW_SELECTORS: Record<string, string> = {
  bookmarks: '[data-bookmark-row="true"]',
  recent: "li[data-recent-path]",
  "insert-menu": "[data-insert-index]",
  "table-picker": ".prompt-grid-cell",
};

function rowElementsFor(surface: string, root: HTMLElement): HTMLElement[] {
  const selector = SURFACE_ROW_SELECTORS[surface] ?? ROW_SELECTOR;
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

function isSrOnly(
  el: HTMLElement,
  rect: DOMRect,
  style: CSSStyleDeclaration,
): boolean {
  if (el.classList.contains("sr-only")) return true;
  return (
    rect.width <= 1 &&
    rect.height <= 1 &&
    style.overflow === "hidden" &&
    style.position === "absolute"
  );
}

function describeNode(el: HTMLElement): NodeDescriptor {
  return {
    tag: el.tagName.toLowerCase(),
    role: el.getAttribute("role"),
    id: el.id || null,
    textSample: (el.textContent ?? "").trim().slice(0, 48),
  };
}

function hasClippingAncestor(el: HTMLElement, root: HTMLElement): boolean {
  let current: HTMLElement | null = el;
  while (current) {
    const ox = getComputedStyle(current).overflowX;
    if (CLIPPING_OVERFLOW.has(ox)) return true;
    if (current === root) break;
    current = current.parentElement;
  }
  return false;
}

function isRowTruncated(row: HTMLElement): boolean {
  const candidates = [
    row,
    ...row.querySelectorAll<HTMLElement>("span, div, p"),
  ];
  for (const node of candidates) {
    const style = getComputedStyle(node);
    const clips =
      style.textOverflow === "ellipsis" || style.whiteSpace === "nowrap";
    if (
      clips &&
      node.clientWidth > 0 &&
      node.scrollWidth > node.clientWidth + 1
    ) {
      return true;
    }
  }
  return false;
}

export function layoutAudit(args: {
  surface: string;
  maxIssues?: number;
}): unknown {
  const maxIssues = Math.max(
    1,
    Math.min(100, Math.trunc(args.maxIssues ?? 25)),
  );
  const root = resolveSurfaceRoot(args.surface);
  const motion = () => {
    const animations = collectAnimations(root, 40);
    const drag = collectDragEvidence();
    return {
      animations,
      animationCount: animations.length,
      dragGhosts: drag.dragGhosts,
      dropIndicators: drag.dropIndicators,
      dragShield: drag.dragShield,
    };
  };
  if (!root) {
    const emptyMotion = motion();
    return {
      surface: args.surface,
      mounted: false,
      ok: false,
      box: null,
      counts: {
        horizontalOverflow: 0,
        clippedBleed: 0,
        zeroSizeInteractive: 0,
        overlappingSiblings: 0,
        rows: 0,
        wrappedRows: 0,
        truncatedRows: 0,
      },
      horizontalOverflow: [],
      clippedBleed: [],
      zeroSizeInteractive: [],
      overlappingSiblings: [],
      truncated: false,
      ...emptyMotion,
    };
  }

  const rootRect = root.getBoundingClientRect();
  const horizontalOverflow: unknown[] = [];
  const clippedBleed: unknown[] = [];
  const zeroSizeInteractive: unknown[] = [];
  const overlappingSiblings: unknown[] = [];
  let overflowCount = 0;
  let bleedCount = 0;
  let zeroCount = 0;
  let overlapCount = 0;

  const elements = [root, ...root.querySelectorAll<HTMLElement>("*")];
  for (const el of elements) {
    if (!isVisible(el)) continue;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();

    if (
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 1 &&
      (style.overflowX === "auto" || style.overflowX === "scroll")
    ) {
      overflowCount += 1;
      if (horizontalOverflow.length < maxIssues) {
        horizontalOverflow.push({
          ...describeNode(el),
          overflowX: style.overflowX,
          clientWidth: Math.round(el.clientWidth),
          scrollWidth: Math.round(el.scrollWidth),
          deltaPx: Math.round(el.scrollWidth - el.clientWidth),
        });
      }
    }

    if (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > rootRect.right + 2 &&
      !hasClippingAncestor(el, root)
    ) {
      bleedCount += 1;
      if (clippedBleed.length < maxIssues) {
        clippedBleed.push({
          ...describeNode(el),
          elementRight: Math.round(rect.right),
          rootRight: Math.round(rootRect.right),
          deltaPx: Math.round(rect.right - rootRect.right),
        });
      }
    }

    if (el.matches(INTERACTIVE_SELECTOR)) {
      if (el instanceof HTMLInputElement && el.type === "hidden") {
        continue;
      }
      if (isSrOnly(el, rect, style)) continue;
      if (rect.width < 1 || rect.height < 1) {
        zeroCount += 1;
        if (zeroSizeInteractive.length < maxIssues) {
          zeroSizeInteractive.push({
            ...describeNode(el),
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
          });
        }
      }
    }
  }

  let rows = 0;
  let wrappedRows = 0;
  let truncatedRows = 0;
  const rowGroups = new Map<
    Element,
    Array<{ el: HTMLElement; rect: DOMRect }>
  >();

  for (const row of rowElementsFor(args.surface, root)) {
    if (!isVisible(row) || row.closest("[data-closing-overlay]")) continue;
    rows += 1;
    const rect = row.getBoundingClientRect();
    const style = getComputedStyle(row);
    const parsedLineHeight = Number.parseFloat(style.lineHeight);
    const fontSize = Number.parseFloat(style.fontSize) || 14;
    const lineHeight = Number.isFinite(parsedLineHeight)
      ? parsedLineHeight
      : fontSize * 1.3;
    const padY =
      (Number.parseFloat(style.paddingTop) || 0) +
      (Number.parseFloat(style.paddingBottom) || 0);
    const innerHeight = Math.max(0, rect.height - padY);
    if (innerHeight > lineHeight * 1.6) wrappedRows += 1;
    if (isRowTruncated(row)) truncatedRows += 1;

    const groupKey =
      row.closest('[role="listbox"], [role="tree"], [role="tablist"]') ??
      row.parentElement;
    if (groupKey) {
      const bucket = rowGroups.get(groupKey) ?? [];
      bucket.push({ el: row, rect });
      rowGroups.set(groupKey, bucket);
    }
  }

  for (const entries of rowGroups.values()) {
    entries.sort(
      (a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left,
    );
    for (let i = 0; i < entries.length; i += 1) {
      const a = entries[i]!;
      for (let j = i + 1; j < entries.length; j += 1) {
        const b = entries[j]!;
        if (b.rect.top >= a.rect.bottom - 1) break;
        const overlapX =
          Math.min(a.rect.right, b.rect.right) -
          Math.max(a.rect.left, b.rect.left);
        const overlapY =
          Math.min(a.rect.bottom, b.rect.bottom) -
          Math.max(a.rect.top, b.rect.top);
        if (overlapX > 1 && overlapY > 1) {
          overlapCount += 1;
          if (overlappingSiblings.length < maxIssues) {
            overlappingSiblings.push({
              first: describeNode(a.el),
              second: describeNode(b.el),
              overlapX: Math.round(overlapX),
              overlapY: Math.round(overlapY),
            });
          }
        }
      }
    }
  }

  const ok =
    overflowCount === 0 &&
    bleedCount === 0 &&
    zeroCount === 0 &&
    overlapCount === 0;
  const truncated =
    overflowCount > maxIssues ||
    bleedCount > maxIssues ||
    zeroCount > maxIssues ||
    overlapCount > maxIssues;

  return {
    surface: args.surface,
    mounted: true,
    ok,
    box: {
      x: Math.round(rootRect.x),
      y: Math.round(rootRect.y),
      width: Math.round(rootRect.width),
      height: Math.round(rootRect.height),
    },
    counts: {
      horizontalOverflow: overflowCount,
      clippedBleed: bleedCount,
      zeroSizeInteractive: zeroCount,
      overlappingSiblings: overlapCount,
      rows,
      wrappedRows,
      truncatedRows,
    },
    horizontalOverflow,
    clippedBleed,
    zeroSizeInteractive,
    overlappingSiblings,
    truncated,
    ...motion(),
  };
}
