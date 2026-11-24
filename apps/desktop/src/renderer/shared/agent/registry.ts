/**
 * The agent tool registry: one handle, six read-only tools.
 *
 * Installed only from the dev-gated dynamic import in `main.tsx`, so neither the
 * install call nor the tool bodies are reachable from a release graph.
 */
import {
  AGENT_REGISTRY_KEY,
  AGENT_TOOLS,
  AGENT_TOOL_SENTINEL,
  type AgentToolSpec,
} from "./catalog";
import {
  appState,
  editorState,
  listTabs,
  noteOpen,
  tabActivate,
  tabClose,
} from "./tools/workspace";
import { paletteSearch, readNote, search, searchContent } from "./tools/content";
import { basesCreate, basesPatch, basesState } from "./tools/bases";
import { lensArm, lensState, lensWidgets } from "./tools/lens";
import {
  editorMove,
  editorSelect,
  previewReflow,
  previewState,
} from "./tools/preview";
import { contextMenuOpen } from "./tools/ui";
import { recoveryState } from "./tools/recovery";
import { workspaceChrome } from "./tools/workspaceChrome";
import { tabReflowProbe } from "./tools/tabReflow";
import { install as installProbe } from "./tools/probe";
import { switchVaultOrchestrated } from "../session/vaultSwitch";
import { commandService } from "@workspace/commands";
import { graphBenchHandle } from "../../features/graph";
import { useTabsStore } from "../../features/tabs";
import { classifyFileType, getActiveCanvas } from "../../features/canvas";

export interface AgentToolResult {
  ok: boolean;
  tool: string;
  ms: number;
  data?: unknown;
  error?: string;
}

export interface AgentRegistry {
  version: string;
  build: "dev" | "bench";
  /** True only when mutating tools exist AND the opt-in was set at boot. */
  mutate: boolean;
  list: () => AgentToolSpec[];
  call: (name: string, args?: Record<string, unknown>) => Promise<AgentToolResult>;
}

export interface InstallOptions {
  /** Default true in the dev/bench gate that calls this. `VITE_AGENT_MUTATE=0`
   *  turns mutating tools off; an accident guard, not an auth boundary. */
  allowMutate?: boolean;
}

declare global {
  interface Window {
    __basaltAgent?: AgentRegistry;
  }
}

type ToolImpl = (args: Record<string, unknown>) => unknown | Promise<unknown>;

/** How many file nodes `canvas_state` reports — a sample, not a full dump. */
const CANVAS_FILE_SAMPLE = 10;

/**
 * Implementations keyed by catalog name. Every entry delegates to an existing
 * store, command or IPC endpoint — tools hold no business logic, so a tool can
 * never disagree with the app it inspects.
 */
const IMPLEMENTATIONS: Record<string, ToolImpl> = {
  app_state: () => appState(),
  workspace_chrome: () => workspaceChrome(),
  tab_reflow_probe: (args) =>
    tabReflowProbe({
      action: args.action === "open" || args.action === "reorder" ? args.action : "close",
      path: typeof args.path === "string" ? args.path : undefined,
      tabId: typeof args.tabId === "string" ? args.tabId : undefined,
      paneId: typeof args.paneId === "string" ? args.paneId : undefined,
      ms: typeof args.ms === "number" ? args.ms : undefined,
    }),
  list_tabs: (args) => listTabs({ limit: numberArg(args, "limit") }),
  tab_close: (args) => {
    if (!stringArg(args, "path")) throw new Error("tab_close requires a `path`");
    return tabClose({
      path: stringArg(args, "path"),
      force: typeof args.force === "boolean" ? args.force : undefined,
    });
  },
  editor_state: () => editorState(),
  note_open: (args) => {
    if (!stringArg(args, "path")) throw new Error("note_open requires a `path`");
    const mode = args.mode;
    if (
      mode !== undefined &&
      mode !== "current" &&
      mode !== "tab" &&
      mode !== "split"
    ) {
      throw new Error("note_open `mode` must be current, tab, or split");
    }
    return noteOpen({
      path: stringArg(args, "path"),
      line: numberArg(args, "line"),
      mode,
    });
  },
  tab_activate: (args) => {
    // A missing path would match "" against every tab; reject instead.
    if (!stringArg(args, "path")) throw new Error("tab_activate requires a `path`");
    return tabActivate({ path: stringArg(args, "path") });
  },
  read_note: (args) => readNote(readNoteArgs(args)),
  search: (args) => search({ query: stringArg(args, "query"), limit: numberArg(args, "limit") }),
  search_content: (args) =>
    searchContent({
      query: stringArg(args, "query"),
      limit: numberArg(args, "limit"),
      wholeWord: boolArg(args, "wholeWord"),
      caseSensitive: boolArg(args, "caseSensitive"),
      regex: boolArg(args, "regex"),
    }),
  lens_state: () => lensState(),
  lens_widgets: (args) => lensWidgets({ limit: numberArg(args, "limit") }),
  preview_state: (args) =>
    previewState({
      path: stringArg(args, "path") || undefined,
      limit: numberArg(args, "limit"),
    }),
  preview_reflow: (args) =>
    previewReflow({ path: stringArg(args, "path") || undefined }),
  editor_move: (args) =>
    editorMove({
      path: stringArg(args, "path") || undefined,
      key: stringArg(args, "key"),
      shift: typeof args.shift === "boolean" ? args.shift : undefined,
    }),
  editor_select: (args) => {
    // No default line: a silent line 1 would move the caret somewhere unrelated.
    if (typeof args.line !== "number") throw new Error("editor_select requires a numeric `line`");
    return editorSelect({
      path: stringArg(args, "path") || undefined,
      line: args.line,
      column: numberArg(args, "column"),
      focus: typeof args.focus === "boolean" ? args.focus : undefined,
    });
  },
  palette_search: (args) =>
    paletteSearch({ query: stringArg(args, "query"), limit: numberArg(args, "limit") }),
  bases_create: () => basesCreate(),
  bases_state: (args) =>
    basesState({
      path: stringArg(args, "path"),
      view: typeof args.view === "string" ? args.view : undefined,
      page: typeof args.page === "number" ? args.page : undefined,
      pageSize: typeof args.pageSize === "number" ? args.pageSize : undefined,
      search: typeof args.search === "string" ? args.search : undefined,
    }),
  bases_patch: (args) =>
    basesPatch({
      path: stringArg(args, "path"),
      patch: (args.patch ?? {}) as Record<string, unknown>,
    }),
  lens_arm: (args) => {
    // No default: silently disarming on a missing flag would hide the caller's bug.
    if (typeof args.on !== "boolean") throw new Error("lens_arm requires a boolean `on`");
    return lensArm({ on: args.on });
  },
  context_menu_open: (args) =>
    contextMenuOpen({
      path: stringArg(args, "path") || undefined,
      line: numberArg(args, "line"),
      column: numberArg(args, "column"),
      selectWord: typeof args.selectWord === "boolean" ? args.selectWord : undefined,
    }),
  graph_open: async () => {
    if (!commandService.execute("graph:open")) {
      throw new Error("graph:open is unavailable");
    }
    const state = useTabsStore.getState();
    const tabId = Object.keys(state.tabs).find(
      (id) => state.tabs[id]?.viewType === "graph",
    );
    return { tabId: tabId ?? "", viewType: "graph" };
  },
  graph_state: async (args) => {
    const handle = graphBenchHandle();
    if (!handle) return { open: false };
    const frame = handle.frame();
    const requestedPaths = Array.isArray(args.paths)
      ? args.paths.filter((p): p is string => typeof p === "string")
      : [];
    const sampleCount = numberArg(args, "sample") ?? 0;
    const revealedOnly = boolArg(args, "revealed") ?? false;
    const sample =
      handle.sample && (requestedPaths.length > 0 || sampleCount > 0)
        ? handle.sample(requestedPaths, sampleCount, revealedOnly)
        : [];
    let bounds: {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
    } | null = null;
    if (frame) {
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < frame.nodeCount; i++) {
        const x = frame.positions[i * 2];
        const y = frame.positions[i * 2 + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      if (
        Number.isFinite(minX) &&
        Number.isFinite(minY) &&
        Number.isFinite(maxX) &&
        Number.isFinite(maxY)
      ) {
        bounds = { minX, minY, maxX, maxY };
      }
    }
    return {
      open: true,
      nodeCount: frame?.nodeCount ?? 0,
      alpha: frame?.alpha ?? null,
      settled: handle.isSettled?.(0.002) ?? false,
      view: handle.view(),
      bounds,
      sample,
      progression: handle.progression?.() ?? null,
      renderStats: handle.renderStats?.() ?? null,
    };
  },
  graph_refit: async () => {
    const handle = graphBenchHandle();
    if (!handle?.refit) throw new Error("graph_refit requires a mounted graph");
    handle.refit();
    return { refit: true };
  },
  canvas_state: () => {
    const handle = getActiveCanvas();
    if (!handle) return { open: false };
    const nodes = handle.scene.nodes;
    const files = nodes
      .filter((node) => node.type === "canvasFile")
      .slice(0, CANVAS_FILE_SAMPLE)
      .map((node) => {
        const path = typeof node.data.file === "string" ? node.data.file : "";
        return {
          id: node.id,
          path,
          fileType:
            typeof node.data.fileType === "string"
              ? node.data.fileType
              : classifyFileType(path),
        };
      });
    return { open: true, nodeCount: nodes.length, files };
  },
  recovery_state: (args) =>
    recoveryState({
      path: stringArg(args, "path") || undefined,
      timeoutMs: numberArg(args, "timeoutMs"),
    }),
  vault_switch: async (args) => {
    if (!stringArg(args, "path")) throw new Error("vault_switch requires a `path`");
    const path = stringArg(args, "path");
    const switched = await switchVaultOrchestrated(path);
    return { path, switched };
  },
};

/** `Object.hasOwn` needs an ES2022 lib; the tsconfig targets older, so spell it out. */
const hasOwn = (target: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value : "";
}

function numberArg(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function boolArg(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  return typeof value === "boolean" ? value : undefined;
}

function readNoteArgs(args: Record<string, unknown>) {
  return {
    path: stringArg(args, "path"),
    startLine: numberArg(args, "startLine"),
    endLine: numberArg(args, "endLine"),
  };
}

export function install(options: InstallOptions = {}): void {
  // Vite re-evaluates modules on HMR; a second handle would shadow the live one.
  if (window.__basaltAgent) return;

  // A tool advertised in the catalog but missing here would be listed and then
  // rejected as unknown — fail loudly at install instead of one call later.
  // CDP-runtime tools execute in the CLI and have no renderer implementation.
  const unimplemented = AGENT_TOOLS.filter(
    (tool) => tool.runtime === "renderer" && !hasOwn(IMPLEMENTATIONS, tool.name),
  );
  if (unimplemented.length > 0) {
    throw new Error(
      `agent tools missing implementations: ${unimplemented.map((tool) => tool.name).join(", ")}`,
    );
  }

  const mutatingSpecs = AGENT_TOOLS.filter((tool) => tool.mutating);
  const mutate = mutatingSpecs.length > 0 && options.allowMutate === true;

  const registry: AgentRegistry = {
    version: AGENT_TOOL_SENTINEL,
    build: __VITE_BENCH__ ? "bench" : "dev",
    mutate,
    list: () => [...AGENT_TOOLS],
    call: async (name, args) => {
      const started = performance.now();
      const elapsed = () => Math.round(performance.now() - started);
      // `name in IMPLEMENTATIONS` would resolve prototype keys ("constructor").
      const impl = hasOwn(IMPLEMENTATIONS, name) ? IMPLEMENTATIONS[name] : undefined;
      const spec = AGENT_TOOLS.find((tool) => tool.name === name);
      if (spec?.runtime === "cdp") {
        return {
          ok: false,
          tool: name,
          ms: elapsed(),
          error: `"${name}" runs over CDP; call it through scripts/agent (bun run agent:call ${name} …)`,
        };
      }
      if (!impl) {
        return {
          ok: false,
          tool: name,
          ms: 0,
          error: `unknown tool "${name}"; tools: ${Object.keys(IMPLEMENTATIONS).join(", ")}`,
        };
      }
      if (spec?.mutating && !mutate) {
        return {
          ok: false,
          tool: name,
          ms: elapsed(),
          error: `"${name}" mutates app state; start the app with VITE_AGENT_MUTATE=1 to enable it`,
        };
      }
      try {
        const data = await impl(args ?? {});
        return { ok: true, tool: name, ms: elapsed(), data };
      } catch (error) {
        // A failed tool must never look like an empty result.
        return {
          ok: false,
          tool: name,
          ms: elapsed(),
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };

  window[AGENT_REGISTRY_KEY] = registry;
  // The probe tools run their page half through this handle. Installed in the
  // same gated module, so it disappears from a release graph with the registry.
  installProbe();

  // Without this an edited tool keeps its previous closure alive: the guard
  // above then refuses to replace it and `agent:list` describes dead code.
  // Dev only — `import.meta.hot` does not exist in builds.
  import.meta.hot?.dispose(() => {
    delete window[AGENT_REGISTRY_KEY];
  });
}
