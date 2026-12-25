import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import {
  lens as realLens,
  phaseSpanLabel,
  type DocViewNode,
  type LensSnapshot,
  type OverlayRect,
} from "@workspace/editor/lens";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";
import { writeReport as defaultWriteReport } from "../../shared/benchmarks/services";
import { mountEditorLensStructure } from "./EditorLensStructure.native";

const POLL_MS = 500;
const ACTION_BUTTON_CLASS =
  "inline-flex h-7 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-transparent px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]";

export interface EditorLensApi {
  view(): unknown | null;
  snapshot(view?: unknown): LensSnapshot;
  docView(view: unknown): { nodes: readonly DocViewNode[]; truncated: boolean };
  isAttached(): boolean;
  attach(view: unknown): void;
  detach(): void;
  reset(): void;
  flush(): void;
  overlayRects(view: unknown): readonly OverlayRect[];
  formatReport(view?: unknown): string;
  replay: { start(): void; stop(): void };
}

interface EventSourceLike {
  on(topic: string, listener: (payload: never) => void): unknown;
}

interface RuntimeWorkspaceLike {
  readonly activeLeaf?: { readonly id?: string } | null;
}

interface RuntimeControllersLike {
  get?: (leafId: string) =>
    | { getView?: () => unknown | null }
    | undefined;
}

export interface MountEditorLensOptions {
  lens?: EditorLensApi;
  activeView?: () => unknown | null;
  writeReport?: (fileName: string, contents: string) => Promise<string>;
  getEvents?: () => EventSourceLike | null;
  pollMs?: number;
}

export interface EditorLensHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

function asCleanup(result: unknown): (() => void) | null {
  if (typeof result === "function") return result as () => void;
  if (
    result &&
    typeof result === "object" &&
    "dispose" in result &&
    typeof (result as { dispose: unknown }).dispose === "function"
  ) {
    return () => (result as { dispose: () => void }).dispose();
  }
  return null;
}

function defaultActiveView(): unknown | null {
  const runtime = getAppRuntime();
  if (!runtime) return null;
  const workspace = runtime.workspace as unknown as RuntimeWorkspaceLike;
  const leafId = workspace.activeLeaf?.id;
  if (!leafId) return null;
  const controllers = runtime.app.editorControllers as unknown as
    | RuntimeControllersLike
    | undefined;
  return controllers?.get?.(leafId)?.getView?.() ?? null;
}

function ratio(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(3);
}

interface StatList {
  readonly element: HTMLDListElement;
  set(entries: readonly (readonly [string, string | number])[]): void;
}

function createStatList(): StatList {
  const element = document.createElement("dl");
  element.className =
    "grid grid-cols-3 gap-x-4 gap-y-1 sat-type-compact text-[var(--sat-text-secondary)]";
  return {
    element,
    set(entries) {
      element.replaceChildren();
      for (const [label, value] of entries) {
        const dt = document.createElement("dt");
        dt.className = "text-[var(--sat-text-muted)]";
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.className = "col-span-2 text-right tabular-nums";
        dd.textContent = String(value);
        element.append(dt, dd);
      }
    },
  };
}

/** Mount the native EditorLens diagnostic panel into `containerEl`. */
export function mountEditorLensView(
  containerEl: HTMLElement,
  options: MountEditorLensOptions = {},
): EditorLensHandle {
  const disposables = new DisposableStore();
  const lensApi = (options.lens ??
    (realLens as unknown as EditorLensApi));
  const activeView = options.activeView ?? defaultActiveView;
  const reportWriter = options.writeReport ?? defaultWriteReport;
  let destroyed = false;
  let snapshot: LensSnapshot | null = null;
  let nodes: readonly DocViewNode[] = [];
  let truncated = false;
  let rects: readonly OverlayRect[] = [];
  let status = "lens: idle";

  const root = document.createElement("div");
  root.className =
    "flex h-full min-h-0 flex-col gap-3 overflow-auto bg-[var(--sat-surface-1)] p-3 text-[var(--sat-text-primary)]";

  const header = document.createElement("header");
  header.className = "flex flex-wrap items-center gap-2";
  const title = document.createElement("h2");
  title.className = "sat-type-body font-medium";
  title.textContent = "EditorLens";
  const statusEl = document.createElement("span");
  statusEl.className = "sat-type-compact text-[var(--sat-text-muted)]";
  const actions = document.createElement("div");
  actions.className = "ml-auto flex gap-1";

  const makeActionButton = (
    label: string,
    onClick: () => void,
  ): VanillaControl<VanillaButtonOptions> => {
    const btn = mountVanillaButton({
      type: "button",
      className: ACTION_BUTTON_CLASS,
      onClick: () => {
        if (!destroyed) onClick();
      },
    });
    btn.element.textContent = label;
    disposables.add(() => btn.destroy());
    return btn;
  };

  const toggleBtn = makeActionButton("Attach", () => handleToggle());
  const resetBtn = makeActionButton("Reset", () => handleReset());
  const measureBtn = makeActionButton("Measure", () => handleMeasure());
  const reportBtn = makeActionButton("Report", () => void handleReport());
  actions.append(
    toggleBtn.element,
    resetBtn.element,
    measureBtn.element,
    reportBtn.element,
  );
  header.append(title, statusEl, actions);
  root.appendChild(header);

  const totals = createStatList();
  root.appendChild(totals.element);

  const rebuildTitle = document.createElement("h3");
  rebuildTitle.className = "sat-type-body";
  rebuildTitle.textContent = "Rebuild signature";
  const rebuild = createStatList();
  root.append(rebuildTitle, rebuild.element);

  const phaseTitle = document.createElement("h3");
  phaseTitle.className = "sat-type-body";
  phaseTitle.textContent = "Diagnostic phase spans";
  const phaseNote = document.createElement("p");
  phaseNote.className = "sat-type-compact text-[var(--sat-text-muted)]";
  phaseNote.textContent = "Diagnostics only — not benchmark numbers.";
  const phaseStats = createStatList();
  root.append(phaseTitle, phaseNote, phaseStats.element);

  const flagsList = document.createElement("ul");
  flagsList.className =
    "rounded border border-[var(--sat-state-warning)] p-2 sat-type-compact text-[var(--sat-state-warning)]";
  root.appendChild(flagsList);

  const structure = mountEditorLensStructure(() => handleMeasure());
  disposables.add(() => structure.destroy());
  root.appendChild(structure.element);
  containerEl.replaceChildren(root);

  function render(): void {
    if (destroyed) return;
    const attached = Boolean(snapshot?.attached);
    statusEl.textContent = `${attached ? "attached" : "detached"} · ${status}`;
    toggleBtn.element.textContent = attached ? "Detach" : "Attach";

    totals.element.hidden = !snapshot;
    if (snapshot) {
      const values = snapshot.totals;
      totals.set([
        ["frames", values.frames],
        ["updates", values.updates],
        ["measure updates", values.measureUpdates],
        ["doc changes", values.docChanges],
        ["widgets built", values.constructs],
        ["toDOM", values.toDom],
        ["eq hits", values.eqHits],
        ["eq misses", values.eqMisses],
        ["destroys", values.destroys],
      ]);
    } else {
      totals.element.replaceChildren();
    }

    const rebuildState = snapshot?.rebuild;
    rebuildTitle.hidden = !rebuildState;
    rebuild.element.hidden = !rebuildState;
    if (rebuildState) {
      rebuild.set([
        ["preview builds", rebuildState.builds],
        ["nodes visited", rebuildState.nodesVisited],
        ["document bytes", rebuildState.docBytesVisited],
        ["ranges emitted", rebuildState.ranges],
        ["widget ranges", rebuildState.widgetRanges],
        ["DOM reuse", ratio(rebuildState.domReuse)],
        ["identity hit rate", ratio(rebuildState.eqHitRate)],
      ]);
    } else {
      rebuild.element.replaceChildren();
    }

    const spans = snapshot?.phaseSpans ?? [];
    const needsSpans = spans.length > 0;
    phaseTitle.hidden = !needsSpans;
    phaseNote.hidden = !needsSpans;
    phaseStats.element.hidden = !needsSpans;
    if (needsSpans) {
      phaseStats.set(
        spans.slice(-12).map((span) => [
          `${phaseSpanLabel(span)} · ${span.frame}`,
          span.count !== undefined
            ? `${span.count}×`
            : `${span.ms.toFixed(3)} ms`,
        ]),
      );
    } else {
      phaseStats.element.replaceChildren();
    }

    const flags = snapshot?.flags ?? [];
    flagsList.hidden = flags.length === 0;
    flagsList.replaceChildren();
    for (const flag of flags) {
      const li = document.createElement("li");
      li.textContent = flag;
      flagsList.appendChild(li);
    }

    structure.update({ nodes, truncated, rects });
  }

  function tick(): void {
    if (destroyed) return;
    const view = lensApi.view();
    snapshot = view ? lensApi.snapshot(view) : lensApi.snapshot();
    if (view) {
      const docView = lensApi.docView(view);
      nodes = docView.nodes;
      truncated = docView.truncated;
    }
    render();
  }

  function handleToggle(): void {
    if (lensApi.isAttached()) {
      lensApi.replay.stop();
      lensApi.detach();
      status = "lens: off";
      tick();
      return;
    }
    const view = activeView();
    if (!view) {
      status = "lens: no active editor";
      render();
      return;
    }
    lensApi.attach(view);
    lensApi.replay.start();
    status = "lens: on";
    tick();
  }

  function handleReset(): void {
    lensApi.reset();
    status = "lens: window reset";
    tick();
  }

  function handleMeasure(): void {
    const view = lensApi.view();
    if (!view) return;
    lensApi.flush();
    const measured = lensApi.overlayRects(view);
    rects = measured;
    status = `lens: ${measured.length} tiles measured`;
    render();
  }

  async function handleReport(): Promise<void> {
    const view = lensApi.view() ?? activeView();
    try {
      const path = await reportWriter(
        "editor-lens.md",
        lensApi.formatReport(view ?? undefined),
      );
      if (destroyed) return;
      status = `report: ${path}`;
      render();
    } catch (err) {
      if (destroyed) return;
      status = `report failed: ${String(err)}`;
      render();
    }
  }

  function handleVaultReset(): void {
    lensApi.replay.stop();
    lensApi.detach();
    lensApi.reset();
    snapshot = null;
    nodes = [];
    truncated = false;
    rects = [];
    status = "lens: idle";
    render();
  }

  const events =
    options.getEvents?.() ??
    (getAppRuntime()?.app.events as unknown as EventSourceLike | null) ??
    null;
  if (events && typeof events.on === "function") {
    const cleanup = asCleanup(
      events.on("vault:reset", () => handleVaultReset()),
    );
    if (cleanup) disposables.add(cleanup);
  }

  tick();
  const timerId = window.setInterval(tick, options.pollMs ?? POLL_MS);
  disposables.add(() => window.clearInterval(timerId));

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      root.remove();
    },
  };
}

/** Create a native `BasaltView` for the dev-only `"editor-lens"` panel. */
export function createEditorLensBasaltView(
  options: MountEditorLensOptions = {},
): BasaltView {
  let handle: EditorLensHandle | null = null;
  return {
    type: "editor-lens",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      handle = mountEditorLensView(containerEl, {
        ...options,
        activeView: options.activeView ?? defaultActiveView,
        getEvents:
          options.getEvents ??
          (() => ctx.app.events as unknown as EventSourceLike),
      });
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
    },
  };
}
