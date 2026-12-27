import { themes, themeMode } from "@workspace/theme/manifest";

type ThemeId = (typeof themes)[number]["id"];

interface DocHeading {
  depth: number;
  text: string;
  slug: string;
}

interface DocPage {
  url: string;
  slug: string;
  title: string;
  description: string;
  section: string;
  sectionLabel: string;
  group: string;
  headings: DocHeading[];
  text: string;
}

interface CommandEntry {
  id: string;
  name: string;
  shortcut: string;
  category: string;
  url: string;
}

interface SettingEntry {
  key: string;
  type: string;
  defaultValue: string;
  description: string;
  category: string;
  url: string;
}

interface DocsMeta {
  pages: DocPage[];
  commands: CommandEntry[];
  settings: SettingEntry[];
}

type PaletteKind = "action" | "page" | "section" | "command" | "setting" | "theme";

interface PaletteItem {
  kind: PaletteKind;
  group: string;
  label: string;
  sub?: string;
  eyebrow?: string;
  url?: string;
  icon?: string;
  active?: boolean;
  action?: () => void;
}

declare global {
  interface Window {
    __basaltDocsBoot?: boolean;
    __basaltDocsTheme?: (id: string) => void;
  }
}

const THEME_KEY = "basalt-docs-theme";
const THEME_IDS = new Set<string>(themes.map((theme) => theme.id));

const ICON_PAGE =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M3 2.5h7.2L13 5.3v8.2H3V2.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"></path><path d="M5.4 7.2h5.2M5.4 9.8h4.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path></svg>';
const ICON_HASH =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M6.2 2.4 4.8 13.6M11.2 2.4 9.8 13.6M2.6 5.8h11M2.4 10.2h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path></svg>';
const ICON_COMMAND =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2.4" stroke="currentColor" stroke-width="1.3"></rect><path d="M5.4 6.2h5.2M5.4 9.8h3.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path></svg>';
const ICON_SETTING =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="2.1" stroke="currentColor" stroke-width="1.3"></circle><path d="M8 2.2v1.5M8 12.3v1.5M2.2 8h1.5M12.3 8h1.5M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path></svg>';
const ICON_THEME =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke="currentColor" stroke-width="1.3"></circle><path d="M8 3.4a4.6 4.6 0 0 1 0 9.2Z" fill="currentColor"></path></svg>';
const ICON_CHECK =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M3.2 8.4 6.4 11.4 12.8 4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>';
const ICON_COPY =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><rect x="5.2" y="5.2" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.3"></rect><path d="M10.8 5V4.2c0-.8-.6-1.4-1.4-1.4H4.2c-.8 0-1.4.6-1.4 1.4v5.2c0 .8.6 1.4 1.4 1.4H5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"></path></svg>';
const ICON_LINK =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M6.5 9.5 9.5 6.5M5.2 7.2 3.9 8.5a2.1 2.1 0 0 0 3 3l1.3-1.3M10.8 8.8l1.3-1.3a2.1 2.1 0 0 0-3-3L7.8 5.8" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"></path></svg>';

let metaPromise: Promise<DocsMeta> | null = null;
let pagefindPromise: Promise<PagefindModule | null> | null = null;

interface PagefindModule {
  options?: (opts: Record<string, unknown>) => Promise<void>;
  search: (query: string) => Promise<{
    results: { data: () => Promise<{ url: string; excerpt?: string; meta?: { title?: string } }> }[];
  }>;
}

function emptyMeta(): DocsMeta {
  return { pages: [], commands: [], settings: [] };
}

function loadMeta(): Promise<DocsMeta> {
  if (!metaPromise) {
    metaPromise = fetch("/docs-meta.json")
      .then((response) => {
        if (!response.ok) throw new Error("docs-meta unavailable");
        return response.json() as Promise<DocsMeta>;
      })
      .catch(() => {
        metaPromise = null;
        return emptyMeta();
      });
  }
  return metaPromise;
}

function loadPagefind(): Promise<PagefindModule | null> {
  if (!pagefindPromise) {
    const pagefindSpecifier = "/pagefind/pagefind.js";
    pagefindPromise = import(/* @vite-ignore */ pagefindSpecifier)
      .then(async (mod: unknown) => {
        const module = mod as PagefindModule;
        if (typeof module.search !== "function") return null;
        try {
          await module.options?.({ baseUrl: "/" });
        } catch {
          // default baseUrl is fine
        }
        return module;
      })
      .catch(() => null);
  }
  return pagefindPromise;
}

/* ------------------------------------------------------------------ */
/* Theme engine                                                        */
/* ------------------------------------------------------------------ */

function readTheme(): string {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored && THEME_IDS.has(stored)) return stored;
  } catch {
    // ignore storage access errors
  }
  const current = document.documentElement.dataset.theme;
  if (current && THEME_IDS.has(current)) return current;
  return "amoled";
}

function syncThemeUi(id: string) {
  const theme = themes.find((item) => item.id === id);
  document.querySelectorAll<HTMLElement>("[data-theme-option]").forEach((element) => {
    const active = element.dataset.themeOption === id;
    element.classList.toggle("is-active", active);
    element.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll<HTMLElement>("[data-theme-label]").forEach((element) => {
    element.textContent = theme?.label ?? id;
  });
}

function applyTheme(id: string, persist = true) {
  const valid = THEME_IDS.has(id) ? (id as ThemeId) : ("amoled" as ThemeId);
  const root = document.documentElement;
  root.dataset.theme = valid;
  root.dataset.themeMode = themeMode(valid);
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, valid);
    } catch {
      // ignore storage access errors
    }
  }
  syncThemeUi(valid);
  window.dispatchEvent(new CustomEvent("basalt-docs-theme-change", { detail: { theme: valid } }));
}

function cycleTheme() {
  const current = readTheme();
  const index = themes.findIndex((theme) => theme.id === current);
  const next = themes[(index + 1) % themes.length];
  applyTheme(next.id);
  return next;
}

function closeThemePopover() {
  setThemePopover(false);
}

function toggleThemePopover() {
  const popover = document.querySelector<HTMLElement>("[data-theme-popover]");
  if (!popover) return;
  setThemePopover(popover.hidden);
}

/* ------------------------------------------------------------------ */
/* Drawer                                                              */
/* ------------------------------------------------------------------ */

function setDrawer(open: boolean) {
  const wasOpen = document.body.classList.contains("drawer-open");
  if (open && !wasOpen) {
    drawerReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  document.body.classList.toggle("drawer-open", open);
  document.querySelectorAll<HTMLElement>("[data-drawer-toggle]").forEach((toggle) => {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  });
  if (open && !wasOpen) {
    const firstTab = document.querySelector<HTMLElement>(
      '[data-sidebar-section-tab][aria-selected="true"]',
    );
    firstTab?.focus();
  } else if (!open && wasOpen) {
    drawerReturnFocus?.focus();
    drawerReturnFocus = null;
  }
}

function selectSidebarSection(id: string) {
  document.querySelectorAll<HTMLButtonElement>("[data-sidebar-section-tab]").forEach((tab) => {
    const active = tab.dataset.sidebarSectionTab === id;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll<HTMLElement>("[data-sidebar-section-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.sidebarSectionPanel !== id;
  });
  document.querySelector<HTMLElement>(".docs-sidebar")?.scrollTo({ top: 0 });
}

/* ------------------------------------------------------------------ */
/* Toast + clipboard                                                   */
/* ------------------------------------------------------------------ */

let toastTimer: number | null = null;
let toastHideTimer: number | null = null;

function showToast(message: string) {
  const toast = document.querySelector<HTMLElement>("[data-docs-toast]");
  if (!toast) return;
  if (toastTimer) window.clearTimeout(toastTimer);
  if (toastHideTimer) window.clearTimeout(toastHideTimer);
  toast.textContent = message;
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
    toastHideTimer = window.setTimeout(() => {
      toast.hidden = true;
    }, 180);
  }, 1900);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "clipboard-proxy";
    document.body.appendChild(area);
    area.select();
    const legacyDocument = document as unknown as {
      execCommand?: (commandId: string) => boolean;
    };
    const ok =
      typeof legacyDocument.execCommand === "function" && legacyDocument.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

async function copyPageMarkdown(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    if (!response.ok) return false;
    const markdown = await response.text();
    const ok = await copyText(markdown);
    if (ok) showToast("Page copied as Markdown");
    return ok;
  } catch {
    return false;
  }
}

function setTransientCopyState(button: HTMLElement, active: boolean, labelSelector?: string) {
  button.classList.toggle("is-copied", active);
  if (labelSelector) {
    const label = button.querySelector<HTMLElement>(labelSelector);
    if (label) {
      if (active) {
        label.dataset.originalText = label.dataset.originalText ?? label.textContent ?? "";
        label.textContent = "Copied";
      } else if (label.dataset.originalText) {
        label.textContent = label.dataset.originalText;
      }
    }
  }
  const previous = Number(button.dataset.copyTimer ?? "0");
  if (previous) window.clearTimeout(previous);
  if (active) {
    const timer = window.setTimeout(() => setTransientCopyState(button, false, labelSelector), 1500);
    button.dataset.copyTimer = String(timer);
  }
}

/* ------------------------------------------------------------------ */
/* Command palette                                                     */
/* ------------------------------------------------------------------ */

let paletteOpen = false;
let paletteQuery = "";
let paletteMode: "all" | "sections" = "all";
let paletteItems: PaletteItem[] = [];
let paletteSelected = 0;
let paletteRenderSeq = 0;

function currentPageHeadings(meta: DocsMeta): PaletteItem[] {
  const path = normalizePath(window.location.pathname);
  const page = meta.pages.find((item) => item.url === path);
  if (page) {
    return page.headings
      .filter((heading) => heading.depth <= 3)
      .map((heading) => ({
        kind: "section" as const,
        group: "On this page",
        label: heading.text,
        sub: page.title,
        url: `${page.url}#${heading.slug}`,
        icon: ICON_HASH,
      }));
  }
  return Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-outline-link]")).map(
    (link) => ({
      kind: "section" as const,
      group: "On this page",
      label: link.textContent?.trim() ?? "",
      sub: document.title,
      url: `${window.location.pathname}#${link.dataset.outlineLink ?? ""}`,
      icon: ICON_HASH,
    }),
  );
}

function quickActions(meta: DocsMeta): PaletteItem[] {
  void meta;
  const actions: PaletteItem[] = [
    {
      kind: "action",
      group: "Quick actions",
      label: "Switch theme",
      sub: `Cycle to the next Basalt theme · current ${readTheme()}`,
      icon: ICON_THEME,
      action: () => {
        const next = cycleTheme();
        showToast(`Theme: ${next.label}`);
        paletteSelected = 0;
        void renderPalette();
      },
    },
    {
      kind: "action",
      group: "Quick actions",
      label: "Copy current page as Markdown",
      sub: "Copy the clean Markdown source for this page",
      icon: ICON_COPY,
      action: () => {
        const url = `${trimTrailingSlash(window.location.pathname)}.md`;
        void copyPageMarkdown(url).then((ok) => {
          if (!ok) showToast("Could not copy page");
          closePalette();
        });
      },
    },
    {
      kind: "action",
      group: "Quick actions",
      label: "Jump to section",
      sub: "Filter the headings on this page",
      icon: ICON_HASH,
      action: () => {
        paletteMode = "sections";
        paletteQuery = "";
        const input = document.querySelector<HTMLInputElement>("[data-cmdk-input]");
        if (input) {
          input.value = "";
          input.placeholder = "Jump to a section on this page…";
        }
        paletteSelected = 0;
        void renderPalette();
      },
    },
  ];
  return actions;
}

function normalizePath(pathname: string): string {
  let path = pathname.split("#")[0].split("?")[0];
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path.endsWith("/index.html")) path = path.slice(0, -"/index.html".length) || "/";
  if (path.endsWith(".html")) path = path.slice(0, -".html".length);
  return path;
}

function trimTrailingSlash(pathname: string): string {
  const path = normalizePath(pathname);
  return path === "/" ? "/docs/intro" : path;
}

function matchesTerms(haystack: string, terms: string[]): boolean {
  const normalized = haystack.toLowerCase();
  return terms.every((term) => normalized.includes(term));
}

function scoreText(haystack: string, terms: string[]): number {
  if (!haystack) return 0;
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (!lower.includes(term)) return 0;
    if (lower === term) score += 40;
    else if (lower.startsWith(term)) score += 24;
    else score += 8;
  }
  return score;
}

function localSearch(meta: DocsMeta, query: string): PaletteItem[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const items: PaletteItem[] = [];

  const pages = meta.pages
    .map((page) => {
      const titleScore = scoreText(page.title, terms);
      const descScore = scoreText(page.description, terms);
      const headingScore = Math.max(
        0,
        ...page.headings.map((heading) => scoreText(heading.text, terms)),
      );
      const textScore = matchesTerms(page.text, terms) ? 3 : 0;
      return { page, score: titleScore * 4 + descScore * 2 + headingScore + textScore };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  for (const { page } of pages) {
    items.push({
      kind: "page",
      group: "Pages",
      label: page.title,
      sub: page.description,
      eyebrow: page.sectionLabel,
      url: page.url,
      icon: ICON_PAGE,
    });
  }

  const sections: { page: DocPage; heading: DocHeading; score: number }[] = [];
  for (const page of meta.pages) {
    for (const heading of page.headings) {
      if (heading.depth > 3) continue;
      const score = scoreText(`${heading.text} ${page.title}`, terms);
      if (score > 0) sections.push({ page, heading, score });
    }
  }
  sections.sort((a, b) => b.score - a.score);
  for (const { page, heading } of sections.slice(0, 5)) {
    items.push({
      kind: "section",
      group: "Sections",
      label: heading.text,
      sub: page.title,
      eyebrow: page.sectionLabel,
      url: `${page.url}#${heading.slug}`,
      icon: ICON_HASH,
    });
  }

  const commands = meta.commands
    .map((command) => ({
      command,
      score:
        scoreText(command.id, terms) * 3 +
        scoreText(command.name, terms) * 2 +
        (matchesTerms(command.category, terms) ? 1 : 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  for (const { command } of commands) {
    items.push({
      kind: "command",
      group: "Commands",
      label: command.name,
      sub: `${command.id}${command.shortcut && command.shortcut !== "—" ? ` · ${command.shortcut}` : ""}`,
      eyebrow: "Reference",
      url: command.url,
      icon: ICON_COMMAND,
    });
  }

  const settings = meta.settings
    .map((setting) => ({
      setting,
      score:
        scoreText(setting.key, terms) * 3 +
        scoreText(setting.description, terms) +
        (matchesTerms(setting.category, terms) ? 1 : 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  for (const { setting } of settings) {
    items.push({
      kind: "setting",
      group: "Settings",
      label: setting.key,
      sub: setting.description,
      eyebrow: "Reference",
      url: setting.url,
      icon: ICON_SETTING,
    });
  }

  for (const theme of themes) {
    const haystack = `${theme.label} ${theme.id} ${theme.mode} ${theme.description ?? ""}`;
    if (matchesTerms(haystack, terms)) {
      items.push({
        kind: "theme",
        group: `Themes · ${theme.mode === "dark" ? "Dark" : "Light"}`,
        label: theme.label,
        sub: theme.description ?? theme.id,
        icon: ICON_THEME,
        active: theme.id === readTheme(),
        action: () => {
          applyTheme(theme.id);
          showToast(`Theme: ${theme.label}`);
          void renderPalette();
        },
      });
    }
  }

  for (const action of quickActions(meta)) {
    if (matchesTerms(`${action.label} ${action.sub ?? ""}`, terms)) {
      items.push(action);
    }
  }

  return items.slice(0, 36);
}

async function pagefindSearch(meta: DocsMeta, query: string): Promise<PaletteItem[]> {
  const pagefind = await loadPagefind();
  if (!pagefind) return [];
  try {
    const search = await pagefind.search(query);
    const data = await Promise.all(search.results.slice(0, 5).map((result) => result.data()));
    const items: PaletteItem[] = [];
    const seen = new Set<string>();
    for (const entry of data) {
      const rawUrl = entry.url || "";
      const pathPart = normalizePath(rawUrl.split("#")[0] || "/");
      const page = meta.pages.find((item) => item.url === pathPart);
      if (!page || seen.has(page.url)) continue;
      seen.add(page.url);
      items.push({
        kind: "page",
        group: "Pages",
        label: page.title,
        sub: page.description,
        eyebrow: page.sectionLabel,
        url: page.url,
        icon: ICON_PAGE,
      });
    }
    return items;
  } catch {
    return [];
  }
}

async function computePaletteItems(meta: DocsMeta, seq: number): Promise<PaletteItem[]> {
  const query = paletteQuery.trim();
  if (paletteMode === "sections" && !query) {
    return currentPageHeadings(meta);
  }
  if (paletteMode === "sections") {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return currentPageHeadings(meta).filter((item) =>
      matchesTerms(`${item.label} ${item.sub ?? ""}`, terms),
    );
  }
  if (!query) {
    return [...quickActions(meta), ...currentPageHeadings(meta).slice(0, 5)];
  }

  const pagefindItems = await pagefindSearch(meta, query);
  const localItems = localSearch(meta, query);
  if (seq !== paletteRenderSeq) return [];
  const seen = new Set<string>();
  // Put Pagefind results ahead of naive local substring matches for pages.
  const merged = [...pagefindItems, ...localItems].filter((item) => {
    const key = `${item.kind}:${item.url ?? item.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const order = [
    "Quick actions",
    "Pages",
    "Sections",
    "Commands",
    "Settings",
    "Themes · Dark",
    "Themes · Light",
  ];
  const groupCap: Record<string, number> = {
    "Quick actions": 4,
    Pages: 4,
    Sections: 4,
    Commands: 4,
    Settings: 4,
    "Themes · Dark": 3,
    "Themes · Light": 3,
  };
  const counts = new Map<string, number>();
  const capped: PaletteItem[] = [];
  for (const item of merged) {
    const cap = groupCap[item.group] ?? 4;
    const count = counts.get(item.group) ?? 0;
    if (count >= cap) continue;
    counts.set(item.group, count + 1);
    capped.push(item);
  }
  capped.sort((a, b) => {
    const groupRank = (group: string) => {
      const index = order.indexOf(group);
      return index === -1 ? order.length : index;
    };
    return groupRank(a.group) - groupRank(b.group);
  });
  return capped;
}

let paletteReturnFocus: HTMLElement | null = null;
let drawerReturnFocus: HTMLElement | null = null;
let themeReturnFocus: HTMLElement | null = null;

function setThemePopover(open: boolean) {
  const popover = document.querySelector<HTMLElement>("[data-theme-popover]");
  const toggle = document.querySelector<HTMLElement>("[data-theme-toggle]");
  if (!popover) return;
  if (open && popover.hidden) {
    themeReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : toggle;
    popover.hidden = false;
    toggle?.setAttribute("aria-expanded", "true");
    syncThemeUi(readTheme());
  } else if (!open && !popover.hidden) {
    popover.hidden = true;
    toggle?.setAttribute("aria-expanded", "false");
    themeReturnFocus?.focus();
    themeReturnFocus = null;
  }
}

function renderPaletteItems(items: PaletteItem[]) {
  const results = document.querySelector<HTMLElement>("[data-cmdk-results]");
  if (!results) return;
  paletteItems = items;
  paletteSelected = Math.min(paletteSelected, Math.max(0, items.length - 1));
  results.innerHTML = "";

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "cmdk__empty";
    empty.textContent = paletteQuery.trim()
      ? `No results for “${paletteQuery.trim()}”`
      : "No sections on this page";
    results.appendChild(empty);
    return;
  }

  let groupName = "";
  let groupEl: HTMLElement | null = null;
  items.forEach((item, index) => {
    if (item.group !== groupName) {
      groupName = item.group;
      groupEl = document.createElement("div");
      groupEl.className = "cmdk__group";
      const label = document.createElement("div");
      label.className = "cmdk__group-label sat-type-label";
      label.textContent = groupName;
      groupEl.appendChild(label);
      results.appendChild(groupEl);
    }
    if (!groupEl) return;
    const button = document.createElement("button");
    button.type = "button";
    button.id = `cmdk-opt-${index}`;
    button.tabIndex = -1;
    button.className = "cmdk__item";
    button.setAttribute("role", "option");
    button.dataset.cmdkIndex = String(index);
    button.setAttribute("aria-selected", String(index === paletteSelected));

    if (item.kind === "theme") {
      const swatch = document.createElement("span");
      swatch.className = "cmdk__swatch";
      const theme = themes.find((entry) => entry.label === item.label);
      if (theme) swatch.dataset.theme = theme.id;
      swatch.setAttribute("aria-hidden", "true");
      swatch.innerHTML =
        '<span class="cmdk__swatch-side"></span><span class="cmdk__swatch-sheet"></span>';
      button.appendChild(swatch);
    } else {
      const icon = document.createElement("span");
      icon.className = "cmdk__item-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = item.icon ?? ICON_PAGE;
      button.appendChild(icon);
    }

    const text = document.createElement("span");
    text.className = "cmdk__item-text";
    const title = document.createElement("span");
    title.className = "cmdk__item-title";
    title.textContent = item.label;
    text.appendChild(title);
    if (item.sub) {
      const desc = document.createElement("span");
      desc.className = "cmdk__item-desc";
      desc.textContent = item.sub;
      text.appendChild(desc);
    }
    button.appendChild(text);

    if (item.kind === "theme" && item.active) {
      const check = document.createElement("span");
      check.className = "cmdk__item-check";
      check.setAttribute("aria-label", "Active theme");
      check.innerHTML = ICON_CHECK;
      button.appendChild(check);
    } else if (item.eyebrow) {
      const eyebrow = document.createElement("span");
      eyebrow.className = "cmdk__item-eyebrow";
      eyebrow.textContent = item.eyebrow;
      button.appendChild(eyebrow);
    }

    const enter = document.createElement("span");
    enter.className = "cmdk__item-enter";
    enter.setAttribute("aria-hidden", "true");
    enter.textContent = "↵";
    button.appendChild(enter);

    groupEl.appendChild(button);
  });

  const selectedEl = results.querySelector<HTMLElement>(
    `[data-cmdk-index="${paletteSelected}"]`,
  );
  selectedEl?.scrollIntoView({ block: "nearest" });
  const input = document.querySelector<HTMLInputElement>("[data-cmdk-input]");
  if (input) {
    if (selectedEl?.id) input.setAttribute("aria-activedescendant", selectedEl.id);
    else input.removeAttribute("aria-activedescendant");
  }
}

async function renderPalette() {
  const seq = ++paletteRenderSeq;
  const results = document.querySelector<HTMLElement>("[data-cmdk-results]");
  if (paletteOpen && results && !results.children.length) {
    results.innerHTML = '<div class="cmdk__empty">Loading index…</div>';
  }
  const meta = await loadMeta();
  if (seq !== paletteRenderSeq || !paletteOpen) return;
  const items = await computePaletteItems(meta, seq);
  if (seq !== paletteRenderSeq || !paletteOpen) return;
  renderPaletteItems(items);
}

function openPalette() {
  const root = document.querySelector<HTMLElement>("[data-cmdk]");
  const input = document.querySelector<HTMLInputElement>("[data-cmdk-input]");
  if (!root) return;
  paletteReturnFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  closeThemePopover();
  setDrawer(false);
  paletteOpen = true;
  paletteQuery = "";
  paletteMode = "all";
  paletteSelected = 0;
  root.hidden = false;
  document.body.classList.add("palette-open");
  if (input) {
    input.value = "";
    input.setAttribute("aria-expanded", "true");
    input.placeholder = "Search docs, commands, settings…";
  }
  void loadMeta();
  void renderPalette();
  window.setTimeout(() => input?.focus(), 20);
}

function closePalette() {
  const root = document.querySelector<HTMLElement>("[data-cmdk]");
  const input = document.querySelector<HTMLInputElement>("[data-cmdk-input]");
  const wasOpen = paletteOpen;
  if (root) root.hidden = true;
  input?.setAttribute("aria-expanded", "false");
  input?.removeAttribute("aria-activedescendant");
  paletteOpen = false;
  document.body.classList.remove("palette-open");
  if (wasOpen) {
    paletteReturnFocus?.focus();
    paletteReturnFocus = null;
  }
}

function updatePaletteSelection(nextIndex: number) {
  if (!paletteItems.length) return;
  const results = document.querySelector<HTMLElement>("[data-cmdk-results]");
  if (!results) return;
  const count = paletteItems.length;
  paletteSelected = ((nextIndex % count) + count) % count;
  let activeId = "";
  results.querySelectorAll<HTMLElement>("[data-cmdk-index]").forEach((element) => {
    const selected = Number(element.dataset.cmdkIndex) === paletteSelected;
    element.setAttribute("aria-selected", String(selected));
    if (selected) {
      activeId = element.id;
      element.scrollIntoView({ block: "nearest" });
    }
  });
  const input = document.querySelector<HTMLInputElement>("[data-cmdk-input]");
  if (input && activeId) input.setAttribute("aria-activedescendant", activeId);
}

function navigateTo(url: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function activatePaletteItem(index: number) {
  const item = paletteItems[index];
  if (!item) return;
  if (item.action) {
    item.action();
    return;
  }
  if (item.url) {
    closePalette();
    navigateTo(item.url);
  }
}

function bindPaletteEvents() {
  document.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.matches("[data-cmdk-input]")) return;
    paletteQuery = target.value;
    paletteSelected = 0;
    void renderPalette();
  });
}

/* ------------------------------------------------------------------ */
/* Hover peek                                                          */
/* ------------------------------------------------------------------ */

let peekTimer: number | null = null;
let peekHideTimer: number | null = null;
let peekTarget: HTMLAnchorElement | null = null;
let peekToken = 0;

function hideHoverPeek() {
  if (peekTimer) window.clearTimeout(peekTimer);
  if (peekHideTimer) window.clearTimeout(peekHideTimer);
  peekTimer = null;
  peekHideTimer = null;
  peekTarget = null;
  const peek = document.querySelector<HTMLElement>("[data-hover-peek]");
  if (!peek) return;
  peek.hidden = true;
  peek.setAttribute("aria-hidden", "true");
}

async function showHoverPeek(link: HTMLAnchorElement) {
  const href = link.getAttribute("href");
  if (!href || !href.startsWith("/docs/")) return;
  const path = normalizePath(href.split("#")[0]);
  const meta = await loadMeta();
  const page = meta.pages.find((item) => item.url === path);
  if (!page) return;
  const peek = document.querySelector<HTMLElement>("[data-hover-peek]");
  if (!peek || !link.isConnected || peekTarget !== link) return;
  const token = ++peekToken;

  peek.innerHTML = "";
  const eyebrow = document.createElement("div");
  eyebrow.className = "hover-peek__eyebrow sat-type-label";
  eyebrow.textContent = page.group ? `${page.sectionLabel} · ${page.group}` : page.sectionLabel;
  const title = document.createElement("div");
  title.className = "hover-peek__title";
  title.textContent = page.title;
  const desc = document.createElement("div");
  desc.className = "hover-peek__desc";
  desc.textContent = page.description;
  peek.append(eyebrow, title, desc);

  const headings = page.headings.filter((heading) => heading.depth <= 3).slice(0, 4);
  if (headings.length) {
    const list = document.createElement("div");
    list.className = "hover-peek__headings";
    headings.forEach((heading) => {
      const row = document.createElement("div");
      row.className = "hover-peek__heading";
      const hash = document.createElement("span");
      hash.className = "hover-peek__hash";
      hash.textContent = "#";
      const text = document.createElement("span");
      text.textContent = heading.text;
      row.append(hash, text);
      list.appendChild(row);
    });
    peek.appendChild(list);
  }

  if (token !== peekToken || !link.isConnected) return;
  peek.hidden = false;
  peek.setAttribute("aria-hidden", "false");
  const rect = link.getBoundingClientRect();
  const peekRect = peek.getBoundingClientRect();
  const margin = 12;
  const width = Math.min(peekRect.width, window.innerWidth - margin * 2);
  let left = rect.left + rect.width / 2 - width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
  let top = rect.bottom + 10;
  if (top + peekRect.height > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - peekRect.height - 10);
  }
  peek.style.left = `${Math.round(left)}px`;
  peek.style.top = `${Math.round(top)}px`;
}

function scheduleHoverPeek(link: HTMLAnchorElement) {
  if (peekHideTimer) window.clearTimeout(peekHideTimer);
  if (peekTimer) window.clearTimeout(peekTimer);
  peekTarget = link;
  peekTimer = window.setTimeout(() => {
    peekTimer = null;
    if (peekTarget === link) void showHoverPeek(link);
  }, 180);
}

function peekableLink(target: Element | null): HTMLAnchorElement | null {
  const link = target?.closest<HTMLAnchorElement>(".prose a[href^='/docs/']");
  if (!link) return null;
  if (link.classList.contains("heading-anchor")) return null;
  if (link.hasAttribute("data-no-peek")) return null;
  if (link.closest(".card-grid, .page-nav, [data-no-peek]")) return null;
  return link;
}

/* ------------------------------------------------------------------ */
/* Page enhancements                                                   */
/* ------------------------------------------------------------------ */

let pageAbort: AbortController | null = null;

function enhanceCodeBlocks() {
  document.querySelectorAll<HTMLPreElement>(".prose pre").forEach((pre) => {
    if (pre.closest(".code-block") || pre.closest("[data-preview-source]")) return;
    const code = pre.querySelector("code");
    if (!code) return;
    const language = pre.dataset.language || "text";
    const block = document.createElement("div");
    block.className = "code-block";
    const bar = document.createElement("div");
    bar.className = "code-block__bar";
    const lang = document.createElement("span");
    lang.className = "code-block__lang sat-type-micro";
    lang.textContent = language;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "code-block__copy";
    copy.dataset.copyCode = "";
    copy.setAttribute("aria-label", "Copy code");
    copy.innerHTML = `${ICON_COPY}<span>Copy</span>`;
    bar.append(lang, copy);
    pre.parentNode?.insertBefore(block, pre);
    block.append(bar, pre);
  });
}

function enhanceHeadingAnchors() {
  document.querySelectorAll<HTMLElement>(".prose :is(h2, h3, h4)[id]").forEach((heading) => {
    if (heading.querySelector(".heading-anchor")) return;
    const anchor = document.createElement("a");
    anchor.className = "heading-anchor";
    anchor.href = `#${heading.id}`;
    anchor.dataset.headingId = heading.id;
    anchor.setAttribute("aria-label", `Copy link to ${heading.textContent?.trim() ?? "section"}`);
    anchor.innerHTML = ICON_LINK;
    heading.appendChild(anchor);
  });
}

function wrapTables() {
  document.querySelectorAll<HTMLTableElement>(".prose table").forEach((table) => {
    if (table.parentElement?.classList.contains("table-scroll")) return;
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll";
    table.parentNode?.insertBefore(wrapper, table);
    wrapper.appendChild(table);
  });
}

function initTabs() {
  document.querySelectorAll<HTMLElement>("[data-tabs]").forEach((tabs) => {
    if (tabs.dataset.tabsReady === "true") return;
    const groupId = tabs.dataset.tabsId || `tabs-${Math.random().toString(36).slice(2, 8)}`;
    const triggers = Array.from(tabs.querySelectorAll<HTMLButtonElement>("[data-tab-trigger]"));
    const panels = Array.from(tabs.querySelectorAll<HTMLElement>("[data-tab-panel]"));
    panels.forEach((panel, index) => {
      panel.id = `${groupId}-panel-${index}`;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", `${groupId}-tab-${index}`);
      panel.hidden = index !== 0;
    });
    triggers.forEach((trigger, index) => {
      trigger.id = `${groupId}-tab-${index}`;
      trigger.setAttribute("aria-controls", `${groupId}-panel-${index}`);
      trigger.setAttribute("aria-selected", String(index === 0));
      trigger.tabIndex = index === 0 ? 0 : -1;
    });
    tabs.dataset.tabsReady = "true";
  });
}

function selectTab(trigger: HTMLButtonElement) {
  const tabs = trigger.closest<HTMLElement>("[data-tabs]");
  if (!tabs) return;
  const index = Number(trigger.dataset.tabTrigger ?? "0");
  tabs.querySelectorAll<HTMLButtonElement>("[data-tab-trigger]").forEach((tab, tabIndex) => {
    const selected = tabIndex === index;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.classList.toggle("is-active", selected);
  });
  tabs.querySelectorAll<HTMLElement>("[data-tab-panel]").forEach((panel, panelIndex) => {
    panel.hidden = panelIndex !== index;
  });
}

function initPreviewSources() {
  document.querySelectorAll<HTMLElement>("[data-preview-source]").forEach((root) => {
    if (root.dataset.previewReady === "true") return;
    const preview = root.querySelector<HTMLElement>('[data-preview-source-panel="preview"]');
    const source = root.querySelector<HTMLElement>('[data-preview-source-panel="source"]');
    if (preview) preview.hidden = false;
    if (source) source.hidden = true;
    root.querySelectorAll<HTMLButtonElement>("[data-preview-source-trigger]").forEach((tab) => {
      const active = tab.dataset.previewSourceTrigger === "preview";
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    root.dataset.previewReady = "true";
  });
}

function selectPreviewSource(trigger: HTMLButtonElement) {
  const root = trigger.closest<HTMLElement>("[data-preview-source]");
  if (!root) return;
  const mode = trigger.dataset.previewSourceTrigger;
  root.querySelectorAll<HTMLButtonElement>("[data-preview-source-trigger]").forEach((tab) => {
    const active = tab === trigger;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  root.querySelectorAll<HTMLElement>("[data-preview-source-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.previewSourcePanel !== mode;
  });
}

function enhanceReferenceIds() {
  const prose = document.querySelector(".prose");
  if (!prose || !document.querySelector("[data-reference-filter]")) return;
  prose.querySelectorAll<HTMLTableCellElement>("td:first-child code").forEach((code) => {
    if (code.parentElement?.querySelector(".id-copy")) return;
    const cell = code.parentElement;
    if (!cell) return;
    const value = code.textContent?.trim() ?? "";
    if (!value) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "id-copy";
    button.dataset.copyId = value;
    button.setAttribute("aria-label", `Copy ${value}`);
    button.innerHTML = ICON_COPY;
    cell.classList.add("id-cell");
    cell.appendChild(button);
  });
}

function initReferenceFilter(signal: AbortSignal) {
  const root = document.querySelector<HTMLElement>("[data-reference-filter]");
  const input = root?.querySelector<HTMLInputElement>("[data-reference-filter-input]");
  const count = root?.querySelector<HTMLElement>("[data-reference-filter-count]");
  const clear = root?.querySelector<HTMLButtonElement>("[data-reference-filter-clear]");
  const prose = document.querySelector<HTMLElement>(".prose");
  if (!root || !input || !prose) return;

  const rows = Array.from(prose.querySelectorAll<HTMLTableRowElement>("tbody tr"));
  const total = rows.length;
  if (count) count.textContent = `${total} rows`;

  const applyFilter = () => {
    const query = input.value.trim().toLowerCase();
    const terms = query.split(/\s+/).filter(Boolean);
    let visibleCount = 0;

    rows.forEach((row) => {
      const text = (row.textContent ?? "").toLowerCase();
      const matches = !terms.length || terms.every((term) => text.includes(term));
      row.hidden = !matches;
      row.classList.toggle("is-filter-hidden", !matches);
      if (matches) visibleCount += 1;
    });

    prose.querySelectorAll<HTMLElement>(".table-scroll").forEach((wrapper) => {
      const visibleRows = wrapper.querySelectorAll<HTMLTableRowElement>("tbody tr:not([hidden])");
      const tableMatches = !terms.length || visibleRows.length > 0;
      wrapper.hidden = !tableMatches;
    });

    const children = Array.from(prose.children);
    if (!terms.length) {
      children.forEach((child) => {
        child.classList.remove("is-filter-hidden");
      });
    } else {
      let currentSection: HTMLElement[] = [];
      let sectionHeading: HTMLElement | null = null;
      const flushSection = () => {
        if (!sectionHeading) {
          currentSection.forEach((el) => el.classList.remove("is-filter-hidden"));
          currentSection = [];
          return;
        }
        const headingText = (sectionHeading.textContent ?? "").toLowerCase();
        const headingMatches = terms.every((term) => headingText.includes(term));
        const hasTables = currentSection.some(
          (el) => el.matches(".table-scroll") || el.querySelector(".table-scroll"),
        );
        const tableVisible = currentSection.some((el) => {
          if (el.matches(".table-scroll")) return !el.hidden;
          if (el.querySelector(".table-scroll")) {
            return Array.from(el.querySelectorAll<HTMLElement>(".table-scroll")).some(
              (wrap) => !wrap.hidden,
            );
          }
          return false;
        });
        const proseMatches = currentSection.some((el) => {
          if (el.matches(".table-scroll") || el.querySelector(".table-scroll")) return false;
          return terms.every((term) => (el.textContent ?? "").toLowerCase().includes(term));
        });
        const visible = headingMatches || (hasTables ? tableVisible : proseMatches);
        currentSection.forEach((el) => el.classList.toggle("is-filter-hidden", !visible));
        currentSection = [];
      };

      for (const child of children) {
        const el = child as HTMLElement;
        if (el.matches("h2")) {
          flushSection();
          sectionHeading = el;
          currentSection = [el];
        } else if (sectionHeading) {
          currentSection.push(el);
        } else {
          el.classList.remove("is-filter-hidden");
        }
      }
      flushSection();
    }

    if (count) count.textContent = terms.length ? `${visibleCount} of ${total} rows` : `${total} rows`;
    if (clear) clear.hidden = !terms.length;
    root.classList.toggle("has-query", terms.length > 0);
  };

  input.addEventListener("input", applyFilter, { signal });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      input.value = "";
      applyFilter();
      input.blur();
    }
  }, { signal });
  clear?.addEventListener(
    "click",
    () => {
      input.value = "";
      applyFilter();
      input.focus();
    },
    { signal },
  );
  applyFilter();
}

function initOutline(signal: AbortSignal) {
  const allLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>("[data-outline-link], [data-mobile-outline-link]"),
  );
  if (!allLinks.length) return;
  const slugs = new Set<string>();
  const slugByLink = new Map<HTMLAnchorElement, string>();
  allLinks.forEach((link) => {
    const slug = link.dataset.outlineLink || (link.hash ? decodeURIComponent(link.hash.slice(1)) : "");
    if (slug) {
      slugs.add(slug);
      slugByLink.set(link, slug);
    }
  });
  const targets = Array.from(slugs)
    .map((slug) => ({ slug, element: document.getElementById(slug) }))
    .filter((item): item is { slug: string; element: HTMLElement } => Boolean(item.element));
  if (!targets.length) return;

  const indicator = document.querySelector<HTMLElement>("[data-outline-indicator]");
  const track = document.querySelector<HTMLElement>("[data-outline-track]");

  const update = () => {
    const header = document.querySelector<HTMLElement>("[data-site-header]");
    const offset = (header?.getBoundingClientRect().height ?? 54) + 110;
    let activeSlug = targets[0]?.slug ?? "";
    for (const target of targets) {
      if (target.element.offsetParent === null) continue;
      if (target.element.getBoundingClientRect().top <= offset) activeSlug = target.slug;
      else break;
    }
    // When scrolled to the bottom, select the last visible section.
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      activeSlug = targets[targets.length - 1]?.slug ?? activeSlug;
    }

    allLinks.forEach((link) => {
      const slug = slugByLink.get(link);
      const active = slug === activeSlug;
      link.classList.toggle("is-active", active);
      if (active) {
        link.setAttribute("aria-current", "location");
      } else {
        link.removeAttribute("aria-current");
      }
    });

    const activeRailLink = Array.from(
      document.querySelectorAll<HTMLAnchorElement>(".docs-outline [data-outline-link]"),
    ).find((link) => link.dataset.outlineLink === activeSlug);

    if (indicator && track && activeRailLink) {
      const trackRect = track.getBoundingClientRect();
      const linkRect = activeRailLink.getBoundingClientRect();
      indicator.style.transform = `translateY(${Math.round(linkRect.top - trackRect.top)}px)`;
      indicator.style.height = `${Math.round(linkRect.height)}px`;
      indicator.style.opacity = "1";
    }
  };

  update();
  window.addEventListener("scroll", update, { passive: true, signal });
  window.addEventListener("resize", update, { signal });
}

function initPage() {
  pageAbort?.abort();
  pageAbort = new AbortController();
  const signal = pageAbort.signal;

  closePalette();
  closeThemePopover();
  setDrawer(false);
  hideHoverPeek();

  applyTheme(readTheme(), false);
  const section = document.body.dataset.section ?? "start-here";
  document.querySelectorAll<HTMLAnchorElement>("[data-section-link]").forEach((link) => {
    const active = link.dataset.sectionLink === section;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  selectSidebarSection(section);

  enhanceCodeBlocks();
  enhanceHeadingAnchors();
  wrapTables();
  initTabs();
  initPreviewSources();
  enhanceReferenceIds();

  if (document.querySelector("[data-reference-filter]")) {
    initReferenceFilter(signal);
  }
  initOutline(signal);
}

function closeOverlays() {
  closePalette();
  closeThemePopover();
  setDrawer(false);
  hideHoverPeek();
}

/* ------------------------------------------------------------------ */
/* Global delegated events                                             */
/* ------------------------------------------------------------------ */

function bindGlobalEvents() {
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const themeOption = target.closest<HTMLElement>("[data-theme-option]");
    if (themeOption?.dataset.themeOption) {
      applyTheme(themeOption.dataset.themeOption, true);
      if (themeOption.closest("[data-theme-popover]")) closeThemePopover();
      return;
    }

    const themeToggle = target.closest<HTMLButtonElement>("[data-theme-toggle]");
    if (themeToggle) {
      event.preventDefault();
      toggleThemePopover();
      return;
    }

    if (!target.closest("[data-theme-switcher]")) closeThemePopover();

    if (target.closest("[data-cmdk-open]")) {
      event.preventDefault();
      if (paletteOpen) closePalette();
      else openPalette();
      return;
    }

    if (target.closest("[data-cmdk-close]")) {
      closePalette();
      return;
    }

    const cmdkItem = target.closest<HTMLElement>("[data-cmdk-index]");
    if (cmdkItem) {
      activatePaletteItem(Number(cmdkItem.dataset.cmdkIndex ?? "0"));
      return;
    }

    const drawerToggle = target.closest<HTMLButtonElement>("[data-drawer-toggle]");
    if (drawerToggle) {
      setDrawer(!document.body.classList.contains("drawer-open"));
      return;
    }

    const sidebarSectionTab = target.closest<HTMLElement>("[data-sidebar-section-tab]");
    if (sidebarSectionTab?.dataset.sidebarSectionTab) {
      selectSidebarSection(sidebarSectionTab.dataset.sidebarSectionTab);
      return;
    }
    if (target.closest("[data-drawer-close]")) {
      setDrawer(false);
      return;
    }
    if (target.closest(".docs-sidebar a")) {
      setDrawer(false);
    }

    const tabTrigger = target.closest<HTMLButtonElement>("[data-tab-trigger]");
    if (tabTrigger) {
      selectTab(tabTrigger);
      return;
    }

    const previewTrigger = target.closest<HTMLButtonElement>("[data-preview-source-trigger]");
    if (previewTrigger) {
      selectPreviewSource(previewTrigger);
      return;
    }

    const copyPage = target.closest<HTMLElement>("[data-copy-page]");
    if (copyPage) {
      event.preventDefault();
      const url = copyPage.dataset.copyUrl ?? `${trimTrailingSlash(window.location.pathname)}.md`;
      void copyPageMarkdown(url).then((ok) => {
        if (ok) setTransientCopyState(copyPage, true, "[data-copy-page-label]");
      });
      return;
    }

    const previewCopy = target.closest<HTMLButtonElement>("[data-preview-source-copy]");
    if (previewCopy) {
      const root = previewCopy.closest("[data-preview-source]");
      const raw = root?.querySelector("[data-preview-source-copy-text]")?.textContent ?? "";
      if (raw) {
        void copyText(raw).then((ok) => {
          if (ok) setTransientCopyState(previewCopy, true, "[data-preview-source-copy-label]");
        });
      }
      return;
    }

    const copyCode = target.closest<HTMLButtonElement>("[data-copy-code]");
    if (copyCode) {
      const block = copyCode.closest(".code-block");
      const code = block?.querySelector("pre code") ?? block?.querySelector("pre");
      if (code?.textContent) {
        void copyText(code.textContent).then((ok) => {
          if (!ok) return;
          copyCode.classList.add("is-copied");
          const label = copyCode.querySelector("span");
          if (label) label.textContent = "Copied";
          window.setTimeout(() => {
            copyCode.classList.remove("is-copied");
            if (label) label.textContent = "Copy";
          }, 1400);
        });
      }
      return;
    }

    const copyId = target.closest<HTMLButtonElement>("[data-copy-id]");
    if (copyId) {
      const value = copyId.dataset.copyId ?? "";
      if (value) {
        void copyText(value).then((ok) => {
          if (!ok) return;
          copyId.classList.add("is-copied");
          copyId.innerHTML = ICON_CHECK;
          window.setTimeout(() => {
            copyId.classList.remove("is-copied");
            copyId.innerHTML = ICON_COPY;
          }, 1300);
        });
      }
      return;
    }

    const headingAnchor = target.closest<HTMLAnchorElement>(".heading-anchor");
    if (headingAnchor) {
      const url = `${window.location.origin}${window.location.pathname}#${headingAnchor.dataset.headingId ?? ""}`;
      void copyText(url).then((ok) => {
        if (ok) {
          headingAnchor.classList.add("is-copied");
          window.setTimeout(() => headingAnchor.classList.remove("is-copied"), 1200);
        }
      });
      showToast("Section link copied");
      return;
    }

    const clearFilter = target.closest<HTMLButtonElement>("[data-reference-filter-clear]");
    if (clearFilter) {
      const root = clearFilter.closest("[data-reference-filter]");
      const input = root?.querySelector<HTMLInputElement>("[data-reference-filter-input]");
      if (input) {
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      }
      return;
    }

    const mobileOutlineLink = target.closest<HTMLAnchorElement>(".mobile-outline__link");
    if (mobileOutlineLink) {
      const details = mobileOutlineLink.closest("details");
      if (details) details.open = false;
      return;
    }

    // Close the theme popover on outside click.
    if (!target.closest("[data-theme-switcher]")) closeThemePopover();
  });

  document.addEventListener("keydown", (event) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const isEditable =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target?.isContentEditable;

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (paletteOpen) closePalette();
      else openPalette();
      return;
    }

    if (paletteOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        closePalette();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        updatePaletteSelection(paletteSelected + 1);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        updatePaletteSelection(paletteSelected - 1);
        return;
      }
      if (event.key === "Tab") {
        const panel = document.querySelector<HTMLElement>(".cmdk__panel");
        const input = panel?.querySelector<HTMLElement>("[data-cmdk-input]");
        if (input) {
          event.preventDefault();
          input.focus();
        }
        return;
      }
      if (event.key === "Enter") {
        const focusedOption = target?.closest<HTMLElement>("[data-cmdk-index]");
        if (focusedOption?.dataset.cmdkIndex) {
          event.preventDefault();
          activatePaletteItem(Number(focusedOption.dataset.cmdkIndex));
          return;
        }
        const input = target?.matches("[data-cmdk-input]");
        if (input || paletteItems.length) {
          event.preventDefault();
          activatePaletteItem(paletteSelected);
        }
        return;
      }
    }

    const sidebarTab = target?.closest<HTMLButtonElement>("[data-sidebar-section-tab]");
    if (
      sidebarTab &&
      (event.key === "ArrowLeft" ||
        event.key === "ArrowRight" ||
        event.key === "Home" ||
        event.key === "End")
    ) {
      const tabs = Array.from(
        document.querySelectorAll<HTMLButtonElement>("[data-sidebar-section-tab]"),
      );
      const index = tabs.indexOf(sidebarTab);
      if (index !== -1 && tabs.length > 0) {
        event.preventDefault();
        const nextIndex =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        const next = tabs[nextIndex];
        const nextId = next.dataset.sidebarSectionTab;
        if (nextId) {
          selectSidebarSection(nextId);
          next.focus();
        }
      }
      return;
    }

    if (event.key === "Escape") {
      if (!document.querySelector<HTMLElement>("[data-theme-popover]")?.hidden) {
        closeThemePopover();
        return;
      }
      if (document.body.classList.contains("drawer-open")) {
        setDrawer(false);
        return;
      }
    }

    const tabTrigger = target?.closest<HTMLButtonElement>("[data-tab-trigger]");
    if (tabTrigger && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const tabs = tabTrigger.closest<HTMLElement>("[data-tabs]");
      const triggers = Array.from(
        tabs?.querySelectorAll<HTMLButtonElement>("[data-tab-trigger]") ?? [],
      );
      const index = triggers.indexOf(tabTrigger);
      if (index !== -1) {
        event.preventDefault();
        const next = triggers[(index + (event.key === "ArrowRight" ? 1 : -1) + triggers.length) % triggers.length];
        selectTab(next);
        next.focus();
      }
      return;
    }

    if (!isEditable && event.key === "/") {
      const link = target?.closest("a");
      if (!link) {
        event.preventDefault();
        if (!paletteOpen) openPalette();
      }
    }
  });

  document.addEventListener("mouseover", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const link = peekableLink(target);
    if (!link) return;
    if (peekTarget === link) return;
    scheduleHoverPeek(link);
  });

  document.addEventListener("mouseout", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const link = peekableLink(target);
    if (!link) return;
    const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (related && link.contains(related)) return;
    if (peekTimer) window.clearTimeout(peekTimer);
    peekTimer = null;
    peekTarget = null;
    if (peekHideTimer) window.clearTimeout(peekHideTimer);
    peekHideTimer = window.setTimeout(() => hideHoverPeek(), 120);
  });

  window.addEventListener(
    "scroll",
    () => {
      if (peekTarget) hideHoverPeek();
    },
    { passive: true },
  );

  document.addEventListener("astro:before-swap", (event) => {
    const newDoc = (event as Event & { newDocument?: Document }).newDocument;
    if (newDoc) {
      const active = readTheme() as ThemeId;
      newDoc.documentElement.dataset.theme = active;
      newDoc.documentElement.dataset.themeMode = themeMode(active);
    }
    closeOverlays();
    pageAbort?.abort();
  });

  document.addEventListener("astro:page-load", () => {
    initPage();
  });

  // Close overlays when clicking the palette scrim; click handler above handles
  // data-cmdk-close, but clicking the panel itself must not close.
  document.querySelector<HTMLElement>("[data-cmdk]")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closePalette();
  });
}

function boot() {
  if (window.__basaltDocsBoot) {
    initPage();
    return;
  }
  window.__basaltDocsBoot = true;
  window.__basaltDocsTheme = (id: string) => applyTheme(id, true);
  bindGlobalEvents();
  bindPaletteEvents();
  initPage();
}

boot();
