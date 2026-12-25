import { createIconSvg } from "@workspace/icons";
import type { ThemeMeta } from "@workspace/theme/manifest";
import { mountVanillaButton } from "../ui/vanilla-primitive";
import { MINI_CARD_WIDTH, MINI_GEOMETRY } from "./mini-geometry";

export interface ThemePreviewCardOptions {
  theme: ThemeMeta;
  isSelected?: boolean;
  onClick?: (event: MouseEvent) => void;
  className?: string;
  width?: number;
}

export interface ThemePreviewCardHandle {
  update(next: Partial<ThemePreviewCardOptions>): void;
  destroy(): void;
}

const BASE_ZOOM = MINI_CARD_WIDTH / MINI_GEOMETRY.width;

const ROLE_STYLES = {
  compact: {
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
  },
  body: {
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
  },
  label: {
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
  },
} as const;

function styledDiv(style: Partial<CSSStyleDeclaration>): HTMLDivElement {
  const el = document.createElement("div");
  Object.assign(el.style, style);
  return el;
}

function iconSpan(name: string, size: number, style?: Partial<CSSStyleDeclaration>): HTMLSpanElement {
  const span = document.createElement("span");
  span.style.display = "inline-flex";
  span.style.alignItems = "center";
  span.style.justifyContent = "center";
  if (style) Object.assign(span.style, style);
  const icon = createIconSvg(name, { size });
  if (icon) span.appendChild(icon);
  return span;
}

function buildMiniDock(): HTMLDivElement {
  const dock = styledDiv({
    width: `${MINI_GEOMETRY.dock}px`,
    height: "100%",
    background: "var(--sat-surface-2)",
    borderRight: "1px solid var(--sat-layout-divider)",
    display: "flex",
    flexDirection: "column",
    minHeight: "0",
    overflow: "hidden",
  });
  const band = styledDiv({
    height: `${MINI_GEOMETRY.band}px`,
    display: "flex",
    alignItems: "center",
    gap: "2px",
    padding: "0 8px",
    borderBottom: "1px solid var(--sat-layout-divider)",
  });
  ["file-plus", "folder-plus", "sort-ascending", "layout-sidebar-left-collapse"].forEach(
    (name, index) => {
      const button = styledDiv({
        width: "26px",
        height: "24px",
        display: "grid",
        placeItems: "center",
        borderRadius: "5px",
        background: index === 0 ? "var(--sat-surface-3)" : "transparent",
        color:
          index === 0
            ? "var(--sat-text-primary)"
            : "var(--sat-text-muted)",
      });
      button.appendChild(iconSpan(name, 14));
      band.appendChild(button);
    },
  );
  dock.appendChild(band);

  const tree = styledDiv({
    padding: "6px 6px 0",
    display: "flex",
    flexDirection: "column",
    gap: "1px",
  });
  const nodes: Array<{
    kind: "folder" | "note";
    label: string;
    open?: boolean;
    depth?: number;
    selected?: boolean;
  }> = [
    { kind: "folder", label: "Daily", open: true },
    { kind: "folder", label: "Architecture", open: false },
    { kind: "folder", label: "Research", open: true },
    { kind: "note", label: "Basalt Workspace", depth: 1, selected: true },
    { kind: "note", label: "Tantivy Search Index", depth: 1 },
    { kind: "note", label: "WASM Component Host", depth: 1 },
    { kind: "note", label: "Theme Tokens", depth: 1 },
    { kind: "folder", label: "Templates", open: false },
  ];
  for (const node of nodes) {
    const selected = Boolean(node.selected);
    const isFolder = node.kind === "folder";
    const row = styledDiv({
      height: `${MINI_GEOMETRY.row}px`,
      display: "flex",
      alignItems: "center",
      gap: "6px",
      paddingLeft: `${6 + (node.depth ?? 0) * 16}px`,
      paddingRight: "6px",
      borderRadius: "5px",
      background: selected
        ? "color-mix(in oklch, var(--sat-accent-fill) 14%, var(--sat-surface-2))"
        : "transparent",
      color: selected
        ? "var(--sat-text-primary)"
        : isFolder
          ? "var(--sat-text-secondary)"
          : "var(--sat-text-muted)",
      fontWeight: selected ? "600" : "400",
    });
    Object.assign(row.style, ROLE_STYLES.body);
    if (isFolder) {
      const chevron = iconSpan("chevron-right", 11, {
        flexShrink: "0",
        transform: node.open ? "rotate(90deg)" : "",
      });
      row.appendChild(chevron);
    } else {
      row.appendChild(styledDiv({ width: "11px", flexShrink: "0" }));
    }
    row.appendChild(iconSpan(isFolder ? "folder" : "file-text", 13));
    const label = document.createElement("span");
    label.style.overflow = "hidden";
    label.style.textOverflow = "ellipsis";
    label.style.whiteSpace = "nowrap";
    label.textContent = node.label;
    row.appendChild(label);
    tree.appendChild(row);
  }
  dock.appendChild(tree);
  return dock;
}

function buildMiniPanes(): HTMLDivElement {
  const panes = styledDiv({
    display: "flex",
    flexDirection: "column",
    flex: "1",
    minHeight: "0",
    background: "var(--sat-editor-background)",
  });
  const tabs = styledDiv({
    height: `${MINI_GEOMETRY.band}px`,
    display: "flex",
    alignItems: "flex-end",
    gap: "2px",
    paddingLeft: "8px",
    background: "var(--sat-surface-2)",
    borderBottom: "1px solid var(--sat-layout-divider)",
  });
  const activeTab = styledDiv({
    height: `${MINI_GEOMETRY.tab}px`,
    display: "flex",
    alignItems: "center",
    gap: "7px",
    padding: "0 10px",
    color: "var(--sat-text-primary)",
  });
  activeTab.className = "sat-tab-active";
  Object.assign(activeTab.style, ROLE_STYLES.compact);
  activeTab.append(
    iconSpan("file-text", 13),
    document.createTextNode("Basalt Workspace"),
    iconSpan("x", 12, { color: "var(--sat-text-muted)" }),
  );
  const inactiveTab = styledDiv({
    height: `${MINI_GEOMETRY.tab}px`,
    display: "flex",
    alignItems: "center",
    gap: "7px",
    padding: "0 10px",
    color: "var(--sat-text-muted)",
  });
  Object.assign(inactiveTab.style, ROLE_STYLES.compact);
  inactiveTab.textContent = "Architecture Drawing";
  const plus = iconSpan("plus", 13, {
    width: "22px",
    height: `${MINI_GEOMETRY.tab}px`,
    color: "var(--sat-text-muted)",
  });
  tabs.append(activeTab, inactiveTab, plus);

  const leafHeader = styledDiv({
    position: "relative",
    height: `${MINI_GEOMETRY.leafHeader}px`,
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "0 12px",
    borderBottom: "1px solid var(--sat-layout-divider)",
    color: "var(--sat-text-muted)",
  });
  Object.assign(leafHeader.style, ROLE_STYLES.compact);
  leafHeader.append(
    iconSpan("chevron-left", 13),
    iconSpan("chevron-right", 13, { opacity: "0.5" }),
  );
  const headerTitle = document.createElement("span");
  headerTitle.style.position = "absolute";
  headerTitle.style.left = "50%";
  headerTitle.style.transform = "translateX(-50%)";
  headerTitle.style.color = "var(--sat-text-secondary)";
  headerTitle.textContent = "Basalt Workspace";
  leafHeader.append(headerTitle, styledDiv({ flex: "1" }), iconSpan("dots", 13));

  const prose = styledDiv({
    flex: "1",
    minHeight: "0",
    overflow: "hidden",
    padding: "20px 36px",
    fontFamily: "var(--sat-font-prose)",
    fontSize: "var(--sat-editor-font-size)",
    lineHeight: "var(--sat-type-leading-prose)",
  });
  const readable = styledDiv({
    maxWidth: "var(--sat-editor-readable-width)",
    margin: "0 auto",
  });
  const title = styledDiv({
    fontSize: "var(--sat-editor-title-size)",
    fontWeight: "var(--sat-editor-title-weight)",
    lineHeight: "var(--sat-editor-title-line-height)",
    color: "var(--sat-text-primary)",
    marginBottom: "14px",
  });
  title.textContent = "Basalt Workspace";
  const paragraph = document.createElement("p");
  paragraph.style.margin = "0 0 12px";
  paragraph.style.color = "var(--sat-text-primary)";
  paragraph.textContent =
    "Obsidian-class desktop Markdown workspace powered by Electron and a Rust core, engineered for sub-16ms input latency.";
  const heading = styledDiv({
    fontSize: "var(--sat-editor-h2-size)",
    fontWeight: "var(--sat-editor-h2-weight)",
    lineHeight: "var(--sat-editor-h2-line-height)",
    letterSpacing: "var(--sat-editor-h2-letter-spacing)",
    color: "var(--sat-editor-heading2)",
    margin: "18px 0 8px",
  });
  heading.textContent = "Core Architectural Features";
  const list = document.createElement("ul");
  list.style.margin = "0 0 14px";
  list.style.paddingLeft = "2px";
  list.style.listStyle = "none";
  list.style.color = "var(--sat-text-primary)";
  for (const [name, rest] of [
    ["Single-Renderer", " CodeMirror 6 unified live preview"],
    ["Tantivy", " native full-text and Nucleo fuzzy search"],
    ["WASM", " force simulation for the link graph"],
  ]) {
    const li = document.createElement("li");
    li.style.marginBottom = "4px";
    li.style.paddingLeft = "16px";
    li.style.textIndent = "-16px";
    const bullet = document.createElement("span");
    bullet.style.color = "var(--sat-list-bullet-color)";
    bullet.style.display = "inline-block";
    bullet.style.width = "16px";
    bullet.textContent = "•";
    const strong = document.createElement("strong");
    strong.style.fontWeight = "600";
    strong.textContent = name ?? "";
    li.append(bullet, strong, document.createTextNode(rest ?? ""));
    list.appendChild(li);
  }
  const code = styledDiv({
    background: "var(--sat-editor-code-bg)",
    border: "1px solid var(--sat-layout-divider)",
    borderRadius: "7px",
    padding: "10px 12px",
    fontFamily: "var(--sat-font-mono)",
    fontSize: "var(--sat-type-compact)",
    lineHeight: "1.55",
    color: "var(--sat-text-secondary)",
  });
  code.textContent =
    'const vault = await openVault("~/Notes"); // Native Rust search — sub-150ms recall on 25k notes';
  readable.append(title, paragraph, heading, list, code);
  prose.appendChild(readable);
  panes.append(tabs, leafHeader, prose);
  return panes;
}

function buildMiniStatusBar(): HTMLDivElement {
  const bar = styledDiv({
    height: `${MINI_GEOMETRY.status}px`,
    display: "flex",
    alignItems: "center",
    gap: "14px",
    padding: "0 12px",
    background: "var(--sat-surface-2)",
    borderTop: "1px solid var(--sat-layout-divider)",
    color: "var(--sat-text-muted)",
  });
  Object.assign(bar.style, ROLE_STYLES.label);
  const ready = document.createElement("span");
  ready.style.display = "flex";
  ready.style.alignItems = "center";
  ready.style.gap = "5px";
  const dot = styledDiv({
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    background: "var(--sat-state-success)",
  });
  ready.append(dot, document.createTextNode("Ready"));
  for (const text of ["358 words", "2,517 characters"]) {
    const span = document.createElement("span");
    span.textContent = text;
    bar.appendChild(span);
  }
  const spacer = styledDiv({ flex: "1" });
  const line = document.createElement("span");
  line.textContent = "Ln 14, Col 2";
  const encoding = document.createElement("span");
  encoding.textContent = "UTF-8";
  bar.prepend(ready);
  bar.append(spacer, line, encoding);
  return bar;
}

function buildMiniature(theme: ThemeMeta): HTMLDivElement {
  const miniature = styledDiv({
    width: `${MINI_GEOMETRY.width}px`,
    height: `${MINI_GEOMETRY.height}px`,
    display: "flex",
    flexDirection: "column",
    background: "var(--sat-surface-1)",
    color: "var(--sat-text-primary)",
    fontFamily: "var(--sat-font-sans)",
    textAlign: "left",
  });
  miniature.setAttribute("aria-hidden", "true");
  miniature.setAttribute("inert", "");
  miniature.style.zoom = String(BASE_ZOOM);
  miniature.style.width = `${MINI_GEOMETRY.width}px`;
  miniature.dataset.themePreviewMini = theme.id;

  const frame = styledDiv({
    width: "100%",
    height: "100%",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    background: "var(--sat-surface-1)",
  });
  const ribbon = styledDiv({
    height: `${MINI_GEOMETRY.ribbon}px`,
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "0 8px",
    background: "var(--sat-surface-2)",
    borderRight: "1px solid var(--sat-layout-divider)",
    color: "var(--sat-text-muted)",
  });
  ribbon.className = "sat-ribbon";
  ribbon.style.height = `${MINI_GEOMETRY.band}px`;
  ribbon.style.borderRight = "none";
  ribbon.style.borderBottom = "1px solid var(--sat-layout-divider)";
  for (const name of [
    "layout-sidebar-left-collapse",
    "star",
    "search",
    "sitemap",
    "layout-board-split",
    "calendar-event",
    "pencil",
  ]) {
    const item = styledDiv({
      width: "26px",
      height: "26px",
      display: "grid",
      placeItems: "center",
      borderRadius: "5px",
      color: name === "search" ? "var(--sat-accent-primary)" : "var(--sat-text-muted)",
    });
    item.appendChild(iconSpan(name, 15));
    ribbon.appendChild(item);
  }

  const body = styledDiv({
    flex: "1",
    minHeight: "0",
    display: "flex",
  });
  body.append(buildMiniDock(), buildMiniPanes());
  frame.append(ribbon, body, buildMiniStatusBar());
  miniature.appendChild(frame);
  return miniature;
}

/**
 * Native theme preview card (ADR-0151): real app chrome tokens and miniature
 * layout, with the card host element owned by the caller.
 */
export function mountThemePreviewCard(
  host: HTMLElement,
  initial: ThemePreviewCardOptions,
): ThemePreviewCardHandle {
  let current: ThemePreviewCardOptions = { ...initial };
  let destroyed = false;
  let miniature: HTMLDivElement | null = null;

  const cardButton = mountVanillaButton({
    type: "button",
    className:
      "absolute inset-0 z-10 cursor-pointer border-0 bg-transparent p-0",
    onClick: (event) => current.onClick?.(event as MouseEvent),
  });

  const render = (): void => {
    if (destroyed) return;
    const theme = current.theme;
    const isSelected = current.isSelected ?? false;
    const width = current.width ?? MINI_CARD_WIDTH;
    const zoom = width / MINI_GEOMETRY.width || BASE_ZOOM;

    host.dataset.theme = theme.id;
    host.dataset.themeMode = theme.mode;
    host.style.width = `${width}px`;
    host.style.height = `${Math.round(MINI_GEOMETRY.height * zoom)}px`;
    host.className = `relative block shrink-0 cursor-pointer overflow-hidden rounded-[10px] border text-left select-none transition-[border-color,box-shadow] duration-150 ${
      isSelected
        ? "border-[var(--sat-accent-fill)] ring-2 ring-[var(--sat-accent-fill)]/60 shadow-[0_18px_44px_-12px_rgba(0,0,0,0.65)]"
        : "border-[var(--sat-layout-border)] shadow-[0_10px_28px_-14px_rgba(0,0,0,0.6)] hover:border-[var(--sat-text-muted)]/40"
    } ${current.className ?? ""}`;

    cardButton.update({ ariaLabel: `${theme.label} theme preview` });
    if (cardButton.element.parentElement !== host) {
      host.appendChild(cardButton.element);
    }
    if (!miniature || miniature.dataset.themePreviewMini !== theme.id) {
      miniature?.remove();
      miniature = buildMiniature(theme);
      miniature.style.zoom = String(zoom);
      host.appendChild(miniature);
    } else {
      miniature.style.zoom = String(zoom);
      miniature.style.width = `${MINI_GEOMETRY.width}px`;
      if (miniature.parentElement !== host) host.appendChild(miniature);
    }
  };

  render();

  return {
    update(next) {
      if (destroyed) return;
      current = { ...current, ...next };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cardButton.destroy();
      cardButton.element.remove();
      miniature?.remove();
      miniature = null;
      host.replaceChildren();
    },
  };
}
