import {
  FilePickerSurface,
  type PickerCandidate,
  type PickerControllerState,
  type PickerSource,
} from "@workspace/ui/components/file-picker";
import {
  createGlyphSvg,
  isComposingKey,
  type PromptFooterHint,
  type PromptKeyEvent,
} from "@workspace/ui/components/prompt";
import {
  isMacUserAgent,
  leafModeOrDefault,
  type LeafMode,
} from "@workspace/utils";

import { canCreateSwitcher } from "./searchApi";
import {
  toPickerCandidate,
  toPickerCandidateForPath,
} from "./toPickerCandidate";
import { useSearchStore } from "../store";
import type { FileResult, QuickSwitcherOpenOptions } from "../types";

const ID_PREFIX = "quick-switcher";
const CREATE_ID = `${ID_PREFIX}-create`;
const ROW_LIMIT = 20;

export interface QuickSwitcherControllerCallbacks {
  onOpen: (path: string, options?: QuickSwitcherOpenOptions) => void;
  onCreate?: (
    name: string,
    options?: QuickSwitcherOpenOptions,
  ) => boolean | Promise<boolean>;
  recentPaths?: string[];
  getRecentPaths?: () => string[];
}

function keyHint(...parts: string[]): HTMLSpanElement {
  const span = document.createElement("span");
  span.className =
    "flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 sat-type-micro font-mono leading-none";
  // Preserve the previous React child boundaries (one text node per part).
  span.append(...parts.map((part) => document.createTextNode(part)));
  return span;
}

function switcherFooterHints(): PromptFooterHint[] {
  const modKey = isMacUserAgent() ? "\u2318" : "Ctrl";
  const altKey = isMacUserAgent() ? "\u2325" : "Alt";
  const arrows = document.createElement("span");
  arrows.className = "flex items-center gap-0.5";
  arrows.appendChild(createGlyphSvg("arrow-up", { size: 10 }));
  arrows.appendChild(createGlyphSvg("arrow-down", { size: 10 }));
  return [
    { icon: { kind: "node", node: arrows }, label: "navigate" },
    {
      icon: {
        kind: "node",
        node: createGlyphSvg("corner-down-left", { size: 10 }),
      },
      label: "open",
    },
    { icon: { kind: "node", node: keyHint(modKey, "\u21b5") }, label: "new tab" },
    {
      icon: { kind: "node", node: keyHint(modKey, altKey, "\u21b5") },
      label: "split",
    },
    { icon: { kind: "node", node: keyHint("\u21e7\u21b5") }, label: "create" },
    { icon: { kind: "node", node: keyHint("esc") }, label: "dismiss" },
  ];
}

function isComposing(event: {
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

export class QuickSwitcherController {
  private readonly callbacks: QuickSwitcherControllerCallbacks;
  private readonly recentPathsSnapshot: readonly string[];
  private readonly source: PickerSource;
  private readonly state: PickerControllerState;
  private readonly surface: FilePickerSurface;
  private readonly unsubscribe: () => void;
  private query = "";
  private results: FileResult[] = [];
  private candidates: PickerCandidate[] = [];
  private cachedInputs: {
    query: string;
    results: FileResult[];
  } | null = null;
  private isCreating = false;
  private createError: string | null = null;
  private isCreatingRef = false;
  private pendingCreateMode: LeafMode = "current";
  private captureCleanup: (() => void) | null = null;
  private open = false;

  constructor(callbacks: QuickSwitcherControllerCallbacks) {
    this.callbacks = callbacks;
    this.recentPathsSnapshot = callbacks.getRecentPaths
      ? callbacks.getRecentPaths()
      : (callbacks.recentPaths ?? []);
    const initial = useSearchStore.getState();
    this.query = initial.switcherQuery;
    this.results = initial.switcherResults;
    this.computeCandidates();

    this.source = {
      query: async () => [],
      placeholder: "Open file\u2026",
      emptyLabel: "No files found",
      idPrefix: ID_PREFIX,
      canCreate: false,
      onTab: (context) => this.handleTab(context),
      footerHints: switcherFooterHints(),
    };
    this.state = {
      query: this.query,
      setQuery: (value) => this.applyQuery(value),
      results: this.candidates,
      isLoading: initial.isSwitcherLoading,
      error: initial.switcherError,
      create: () => this.create(),
      isCreating: this.isCreating,
      createError: this.createError,
    };
    this.source.canCreate = this.canCreate();
    this.surface = new FilePickerSurface({
      open: initial.isSwitcherOpen,
      source: this.source,
      controller: this.state,
      onConfirm: (candidate, event) => {
        this.callbacks.onOpen(candidate.id, {
          mode: leafModeOrDefault(event as MouseEvent | KeyboardEvent),
        });
      },
      onClose: () => this.close(),
    });
    this.open = initial.isSwitcherOpen;
    this.syncCaptureListeners();
    this.unsubscribe = useSearchStore.subscribe(() => this.onStoreChange());
  }

  private computeCandidates(): void {
    if (
      this.cachedInputs &&
      this.cachedInputs.query === this.query &&
      this.cachedInputs.results === this.results
    ) {
      return;
    }
    this.cachedInputs = { query: this.query, results: this.results };
    const mapped = this.results.slice(0, ROW_LIMIT).map(toPickerCandidate);
    if (this.query.trim()) {
      this.candidates = mapped;
      return;
    }
    const byId = new Map(mapped.map((candidate) => [candidate.id, candidate]));
    const seen = new Set<string>();
    const merged: PickerCandidate[] = [];
    for (const path of this.recentPathsSnapshot) {
      if (seen.has(path)) continue;
      seen.add(path);
      merged.push(byId.get(path) ?? toPickerCandidateForPath(path));
      if (merged.length >= ROW_LIMIT) {
        this.candidates = merged;
        return;
      }
    }
    for (const candidate of mapped) {
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      merged.push(candidate);
      if (merged.length >= ROW_LIMIT) break;
    }
    this.candidates = merged;
  }

  private canCreate(): boolean {
    return (
      Boolean(this.callbacks.onCreate) &&
      this.query.trim().length > 0 &&
      this.candidates.length === 0 &&
      canCreateSwitcher(this.query, this.results)
    );
  }

  private syncSurface(open: boolean): void {
    const store = useSearchStore.getState();
    this.source.canCreate = this.canCreate();
    this.state.query = this.query;
    this.state.results = this.candidates;
    this.state.isLoading = store.isSwitcherLoading;
    this.state.error = store.switcherError;
    this.state.isCreating = this.isCreating;
    this.state.createError = this.createError;
    this.surface.update({ open });
  }

  private onStoreChange(): void {
    const state = useSearchStore.getState();
    this.query = state.switcherQuery;
    this.results = state.switcherResults;
    this.computeCandidates();
    const nextOpen = state.isSwitcherOpen;
    if (nextOpen !== this.open) {
      this.open = nextOpen;
      this.syncCaptureListeners();
    }
    this.syncSurface(nextOpen);
  }

  private refreshSurface(): void {
    this.syncSurface(this.open);
  }

  private syncCaptureListeners(): void {
    if (this.open && !this.captureCleanup) {
      const onKeyDown = (event: KeyboardEvent) => this.handleKeyDownCapture(event);
      const onClick = (event: MouseEvent) => {
        this.pendingCreateMode = leafModeOrDefault(event);
      };
      const onAuxClick = (event: MouseEvent) => this.handleAuxClickCapture(event);
      document.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("auxclick", onAuxClick, true);
      this.captureCleanup = () => {
        document.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("auxclick", onAuxClick, true);
      };
      return;
    }
    if (!this.open && this.captureCleanup) {
      this.captureCleanup();
      this.captureCleanup = null;
    }
  }

  private handleKeyDownCapture(event: KeyboardEvent): void {
    if (event.key !== "Enter" || isComposing(event)) return;
    if (event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const trimmed = this.query.trim();
      if (!trimmed || !this.callbacks.onCreate || this.isCreatingRef) return;
      void this.createAndClose(leafModeOrDefault(event));
      return;
    }
    this.pendingCreateMode = leafModeOrDefault(event);
  }

  private handleAuxClickCapture(event: MouseEvent): void {
    if (event.button !== 1) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const row = target.closest('[role="option"]') as HTMLElement | null;
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    const mode = leafModeOrDefault(event);
    if (row.id === CREATE_ID) {
      if (!this.canCreate()) return;
      void this.createAndClose(mode);
      return;
    }
    const itemPrefix = `${ID_PREFIX}-results-item-`;
    if (!row.id.startsWith(itemPrefix)) return;
    const index = Number(row.id.slice(itemPrefix.length));
    const candidate = this.candidates[index];
    if (!candidate) return;
    this.callbacks.onOpen(candidate.id, { mode });
    this.close();
  }

  private handleTab(context: {
    query: string;
    candidate: PickerCandidate | null;
    event: PromptKeyEvent;
  }): void {
    if (isComposingKey(context.event) || !context.candidate?.title) return;
    const next =
      context.candidate.title === context.query
        ? `${context.candidate.title}/`
        : context.candidate.title;
    this.applyQuery(next);
  }

  private applyQuery(value: string): void {
    const state = useSearchStore.getState();
    state.setSwitcherQuery(value);
    void state.runSwitcher(value);
  }

  private async create(requestedMode?: LeafMode): Promise<boolean> {
    const trimmed = this.query.trim();
    const mode = requestedMode ?? this.pendingCreateMode;
    this.pendingCreateMode = "current";
    if (!this.callbacks.onCreate || !trimmed || this.isCreatingRef) return false;
    this.isCreatingRef = true;
    this.createError = null;
    this.isCreating = true;
    this.refreshSurface();
    try {
      const ok =
        mode === "current"
          ? await this.callbacks.onCreate(trimmed)
          : await this.callbacks.onCreate(trimmed, { mode });
      if (!ok) this.createError = "Could not create note";
      return ok === true;
    } catch {
      this.createError = "Could not create note";
      return false;
    } finally {
      this.isCreatingRef = false;
      this.isCreating = false;
      this.refreshSurface();
    }
  }

  private async createAndClose(mode?: LeafMode): Promise<boolean> {
    const ok = await this.create(mode);
    if (ok) this.close();
    return ok;
  }

  private close(): void {
    useSearchStore.getState().closeSwitcher();
  }

  destroy(): void {
    this.unsubscribe();
    this.captureCleanup?.();
    this.captureCleanup = null;
    this.surface.destroy();
  }
}
