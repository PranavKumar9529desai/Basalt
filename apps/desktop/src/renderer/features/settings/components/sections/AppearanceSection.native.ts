/**
 * Native Vanilla TS + Signal + vanilla-primitive Appearance settings section
 * (ADR-0151). Runs completely outside React: live search filtering, setting
 * writes, virtualized font picker, CSS snippet loading, and snippet toggles
 * update signals and DOM directly with focus preservation and clean disposal.
 */
import { createIconSvg } from "@workspace/icons";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { mountThemeSpecimenGrid } from "@workspace/ui/components/theme-preview";
import {
  mountVanillaButton,
  mountVanillaSwitch,
  mountVanillaTooltip,
  type VanillaSwitch,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindKeyedList,
  bindText,
} from "@workspace/ui/lib/dom-signals";
import {
  DisposableStore,
  computed,
  effect,
  signal,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import {
  createSnippetsController,
  type SnippetQueriesPort,
} from "../../hooks/useSnippetsController";
import { createAppearanceSpecs } from "../../lib/specs/appearance";
import type { SettingsDataStore } from "../../lib/settings-data";
import type { LiveThemePreviewStore } from "../../lib/liveThemePreviewCore";
import type { SettingItemSpec, SnippetItem } from "../../types";
import { mountSettingsFields } from "../layout/nativeLayout";

export interface MountAppearanceSectionOptions {
  query?: ReadonlySignal<string>;
  values?: ReadonlySignal<Readonly<Record<string, unknown>>>;
  onWrite?: (key: string, value: unknown) => void;
  specs?: readonly SettingItemSpec[];
  snippetQueries?: SnippetQueriesPort;
  applyCss?: (css: string) => void;
  loadFonts?: () => Promise<string[]>;
  getEndpoints?: () => EndpointTables | null;
  container?: HTMLElement;
  settingsData?: SettingsDataStore;
  themePreview?: LiveThemePreviewStore;
}

export interface AppearanceSectionHandle {
  readonly element: HTMLDivElement;
  readonly disposables: DisposableStore;
  refreshSnippets(): Promise<void>;
  destroy(): void;
}

export function mountAppearanceSection(
  containerEl: HTMLElement,
  options: MountAppearanceSectionOptions = {},
): AppearanceSectionHandle {
  const disposables = new DisposableStore();
  const querySig = options.query ?? signal("");
  const queries = (options.snippetQueries ??
    (options.getEndpoints?.()?.queries as unknown as SnippetQueriesPort | undefined) ?? {
      list_snippets: () =>
        Promise.reject(new Error("Settings endpoints are not configured.")),
      set_snippet_enabled: () =>
        Promise.reject(new Error("Settings endpoints are not configured.")),
    }) as SnippetQueriesPort;
  const getEndpoints = options.getEndpoints;
  const loadFonts =
    options.loadFonts ??
    (getEndpoints
      ? () => {
          const endpoints = getEndpoints();
          if (!endpoints) {
            return Promise.reject(new Error("Settings endpoints are not configured."));
          }
          return endpoints.queries.get_system_fonts().then(expectSuccess);
        }
      : undefined);
  const snippetsCtrl = createSnippetsController({
    queries,
    applyCss: options.applyCss,
    autoLoad: true,
  });
  disposables.add(() => snippetsCtrl.dispose());

  const root = document.createElement("div");
  root.className = "space-y-8";

  const valuesSig = options.values ?? options.settingsData?.values;
  const writeSetting =
    options.onWrite ??
    (options.settingsData
      ? (key: string, value: unknown) => options.settingsData?.write(key, value)
      : undefined);

  const SPECIMEN_KEYWORDS = [
    "theme",
    "appearance",
    "palette",
    "dark",
    "light",
  ];
  const matchesSpecimenQuery = (rawQuery: string): boolean => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return true;
    if (SPECIMEN_KEYWORDS.some((kw) => kw.includes(q) || q.includes(kw))) {
      return true;
    }
    return themes.some(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        (t.description?.toLowerCase().includes(q) ?? false),
    );
  };

  const resolveSelectedTheme = (): string => {
    const raw =
      (valuesSig?.get().theme as string | undefined) ??
      (options.settingsData?.getRaw("theme") as string | undefined);
    return typeof raw === "string" && raw.length > 0 ? raw : "dark";
  };

  const themeSection = document.createElement("div");
  themeSection.className = "space-y-3";

  const themeHeader = document.createElement("div");
  themeHeader.className = "flex items-start justify-between gap-4";

  const themeHeadingWrap = document.createElement("div");
  themeHeadingWrap.className = "min-w-0";
  const themeTitle = document.createElement("h3");
  themeTitle.className =
    "sat-type-body font-medium text-[var(--sat-text-primary)]";
  themeTitle.textContent = "Theme";
  const themeSubtitle = document.createElement("p");
  themeSubtitle.className =
    "sat-type-compact text-[var(--sat-text-muted)] mt-0.5";
  themeSubtitle.textContent =
    "Choose a palette, or preview live over your workspace.";
  themeHeadingWrap.append(themeTitle, themeSubtitle);

  const previewLiveBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Open theme picker",
    className:
      "inline-flex shrink-0 items-center justify-center rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 py-1 sat-type-compact font-medium text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] cursor-pointer",
    onClick: () => {
      options.themePreview
        ?.getState()
        .open(resolveSelectedTheme() as ThemeId);
    },
  });
  previewLiveBtn.element.textContent = "Preview live";
  disposables.add(() => previewLiveBtn.destroy());

  themeHeader.append(themeHeadingWrap, previewLiveBtn.element);
  themeSection.appendChild(themeHeader);

  const specimenGrid = mountThemeSpecimenGrid(themeSection, {
    themes,
    selectedThemeId: resolveSelectedTheme(),
    onSelectTheme: (themeId) => {
      writeSetting?.("theme", themeId);
    },
  });
  disposables.add(() => specimenGrid.destroy());
  root.appendChild(themeSection);

  const specimenEffect = effect(() => {
    specimenGrid.update({ selectedThemeId: resolveSelectedTheme() });
    themeSection.hidden = !matchesSpecimenQuery(querySig.get());
  });
  disposables.add(() => specimenEffect.dispose());

  const specs = options.specs ?? createAppearanceSpecs();
  const fields = mountSettingsFields({
    specs,
    query: querySig,
    values: valuesSig,
    onWrite: writeSetting,
    loadFonts,
    getEndpoints,
    container: options.container,
    settingsData: options.settingsData,
  });
  disposables.add(() => fields.destroy());
  root.appendChild(fields.element);

  const card = document.createElement("div");
  card.className =
    "overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)]";

  const header = document.createElement("div");
  header.className =
    "flex items-center justify-between px-4 py-3.5 border-b border-[var(--sat-layout-border-subtle)]";

  const titleWrap = document.createElement("div");
  const title = document.createElement("h3");
  title.className = "sat-type-body font-medium text-[var(--sat-text-primary)]";
  title.textContent = "CSS snippets";
  const subtitle = document.createElement("p");
  subtitle.className = "sat-type-compact text-[var(--sat-text-muted)] mt-0.5";
  subtitle.textContent =
    "Custom CSS snippets from your vault (.basalt/snippets/ or .obsidian/snippets/).";
  titleWrap.append(title, subtitle);

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "flex items-center gap-1.5";
  const refreshBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Refresh snippets",
    className:
      "inline-flex size-6 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] disabled:cursor-not-allowed disabled:opacity-50",
    onClick: () => {
      void snippetsCtrl.refresh();
    },
  });
  const refreshIcon = createIconSvg("refresh", { size: 14 });
  if (refreshIcon) refreshBtn.element.appendChild(refreshIcon);
  disposables.add(() => refreshBtn.destroy());

  const tooltip = mountVanillaTooltip({
    triggerEl: refreshBtn.element,
    text: "Refresh snippets",
    side: "bottom",
    container: options.container,
  });
  disposables.add(() => tooltip.destroy());

  const loadingEffect = effect(() => {
    const isLoading = snippetsCtrl.loading.get();
    refreshBtn.update({ disabled: isLoading });
    refreshIcon?.classList.toggle("animate-spin", isLoading);
  });
  disposables.add(() => loadingEffect.dispose());

  actionsWrap.appendChild(refreshBtn.element);
  header.append(titleWrap, actionsWrap);

  const listWrap = document.createElement("div");
  listWrap.className = "divide-y divide-[var(--sat-layout-border-subtle)]";

  const filteredSnippets = computed<readonly SnippetItem[]>(() => {
    const q = querySig.get().trim().toLowerCase();
    const list = snippetsCtrl.snippets.get();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q),
    );
  });

  const emptyEl = document.createElement("p");
  emptyEl.className =
    "px-4 py-3 sat-type-compact text-[var(--sat-text-muted)] italic";
  bindText(
    emptyEl,
    () =>
      snippetsCtrl.snippets.get().length === 0
        ? "No snippets found. Drop any .css file into .basalt/snippets/ to customize your workspace."
        : "No matching snippets for query.",
    disposables,
  );
  const emptyEffect = effect(() => {
    emptyEl.hidden = filteredSnippets.get().length > 0;
  });
  disposables.add(() => emptyEffect.dispose());

  const snippetRows = document.createElement("div");
  snippetRows.className = "divide-y divide-[var(--sat-layout-border-subtle)]";

  const rowControls = new Map<
    HTMLElement,
    { sw: VanillaSwitch; nameEl: HTMLDivElement; idEl: HTMLDivElement }
  >();

  bindKeyedList(snippetRows, filteredSnippets, {
    key: (item) => item.id,
    create: (item) => {
      const row = document.createElement("div");
      row.className = "flex items-center justify-between px-4 py-3";
      row.dataset.snippetId = item.id;

      const meta = document.createElement("div");
      meta.className = "min-w-0 pr-4";
      const nameEl = document.createElement("div");
      nameEl.className =
        "sat-type-compact font-medium text-[var(--sat-text-primary)] truncate";
      nameEl.textContent = item.name;
      const idEl = document.createElement("div");
      idEl.className = "sat-type-label text-[var(--sat-text-muted)] truncate";
      idEl.textContent = item.id;
      meta.append(nameEl, idEl);

      const sw = mountVanillaSwitch({
        checked: item.enabled,
        ariaLabel: `Toggle snippet ${item.name}`,
        onCheckedChange: (checked) => {
          void snippetsCtrl.toggleSnippet(item.id, checked);
        },
      });
      rowControls.set(row, { sw, nameEl, idEl });
      row.append(meta, sw.element);
      return row;
    },
    update: (node, item) => {
      const rec = rowControls.get(node as HTMLElement);
      if (!rec) return;
      if (rec.nameEl.textContent !== item.name) {
        rec.nameEl.textContent = item.name;
      }
      if (rec.idEl.textContent !== item.id) {
        rec.idEl.textContent = item.id;
      }
      rec.sw.update({
        checked: item.enabled,
        ariaLabel: `Toggle snippet ${item.name}`,
      });
    },
    destroy: (node) => {
      const rec = rowControls.get(node as HTMLElement);
      if (rec) {
        rec.sw.destroy();
        rowControls.delete(node as HTMLElement);
      }
    },
    disposables,
  });

  listWrap.append(emptyEl, snippetRows);
  card.append(header, listWrap);
  root.appendChild(card);
  containerEl.appendChild(root);

  return {
    element: root,
    disposables,
    refreshSnippets: () => snippetsCtrl.refresh(),
    destroy() {
      disposables.dispose();
      root.remove();
    },
  };
}
