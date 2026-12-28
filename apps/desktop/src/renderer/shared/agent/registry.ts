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
import {
  commandExecute,
  commandPalette,
  quickSwitcher,
  searchModal,
  uiState,
} from "./tools/appControl";
import { editorScroll, editorType } from "./tools/editorActions";
import { editorDomAudit } from "./tools/editorDomAudit";
import {
  canvasState,
  graphOpen,
  graphRefit,
  graphState,
} from "./tools/graphCanvas";
import { layoutAudit } from "./tools/layoutAudit";
import { workspaceLayout } from "./tools/workspaceLayout";
import { settingsSet, themeSet } from "./tools/themeSettings";
import { editorRenderState } from "./tools/editorRender";
import { overlayState } from "./tools/overlayState";
import { previewAudit, type PreviewAuditScope } from "./tools/previewAudit";
import { vaultFixture } from "./tools/vaultFixture";
import { switchVaultOrchestrated } from "../session/vaultSwitch";
import { createHostDevBridge, type HostDevBridge } from "../dev";
import { ensureUiBridge, uiAct, uiQuery, uiSnapshot, type UiStep } from "./bridge";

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
  /** Optional host-owned dev bridge; defaults to a production-gated bridge. */
  devBridge?: HostDevBridge;
}

declare global {
  interface Window {
    __basaltAgent?: AgentRegistry;
  }
}

type ToolImpl = (args: Record<string, unknown>) => unknown | Promise<unknown>;

/**
 * Implementations keyed by catalog name. Every entry delegates to an existing
 * store, command or IPC endpoint — tools hold no business logic, so a tool can
 * never disagree with the app it inspects.
 */
const IMPLEMENTATIONS: Record<string, ToolImpl> = Object.freeze({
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
    return lensArm({ on: args.on, reset: boolArg(args, "reset") });
  },
  context_menu_open: (args) =>
    contextMenuOpen({
      path: stringArg(args, "path") || undefined,
      line: numberArg(args, "line"),
      column: numberArg(args, "column"),
      selectWord: typeof args.selectWord === "boolean" ? args.selectWord : undefined,
    }),
  graph_open: () => graphOpen(),
  search_modal: (args) =>
    searchModal({
      open: boolArg(args, "open"),
      query: typeof args.query === "string" ? args.query : undefined,
      selectedIndex: numberArg(args, "selectedIndex"),
    }),
  quick_switcher: (args) =>
    quickSwitcher({
      open: boolArg(args, "open"),
      query: stringArg(args, "query") || undefined,
    }),
  command_palette: (args) =>
    commandPalette({ open: boolArg(args, "open") }),
  command_execute: (args) =>
    commandExecute({
      id: stringArg(args, "id"),
      args: Array.isArray(args.args) ? args.args : undefined,
    }),
  ui_state: () => uiState(),
  workspace_layout: (args) =>
    workspaceLayout({
      docks:
        args.docks && typeof args.docks === "object"
          ? (args.docks as { left?: boolean; right?: boolean })
          : undefined,
      panes:
        args.panes === "single" || args.panes === "split"
          ? args.panes
          : (args.panes as undefined),
      paths: args.paths as string[] | undefined,
      splitRatio:
        typeof args.splitRatio === "number" ? args.splitRatio : undefined,
      leftSourceMode:
        typeof args.leftSourceMode === "boolean"
          ? args.leftSourceMode
          : undefined,
      rightMode:
        args.rightMode === "live" || args.rightMode === "source"
          ? args.rightMode
          : (args.rightMode as undefined),
    }),
  theme_set: (args) => themeSet({ id: stringArg(args, "id") }),
  settings_set: (args) =>
    settingsSet({ key: stringArg(args, "key"), value: args.value }),
  editor_render_state: (args) =>
    editorRenderState({
      path: stringArg(args, "path") || undefined,
      trustVault: boolArg(args, "trustVault"),
    }),
  overlay_state: () => overlayState(),
  vault_fixture: (args) =>
    vaultFixture({
      action: stringArg(args, "action") as "seed" | "cleanup" | "list",
      preset: stringArg(args, "preset") || undefined,
      name: typeof args.name === "string" ? args.name : undefined,
      content: typeof args.content === "string" ? args.content : undefined,
      lines: numberArg(args, "lines"),
      open: boolArg(args, "open"),
      files: args.files as never,
    }),
  layout_audit: (args) =>
    layoutAudit({
      surface: stringArg(args, "surface"),
      maxIssues: numberArg(args, "maxIssues"),
    }),
  preview_audit: (args) =>
    previewAudit({
      scope:
        args.scope === "cards" || args.scope === "search" || args.scope === "all"
          ? (args.scope as PreviewAuditScope)
          : undefined,
      path: stringArg(args, "path") || undefined,
      allowEmpty: boolArg(args, "allowEmpty"),
      maxIssues: numberArg(args, "maxIssues"),
    }),
  editor_type: (args) =>
    editorType({
      path: stringArg(args, "path") || undefined,
      text: typeof args.text === "string" ? args.text : "",
      mode:
        args.mode === "paste" || args.mode === "replace-line"
          ? args.mode
          : args.mode === "type" || args.mode === undefined
            ? "type"
            : (String(args.mode) as "type"),
      perFrame: boolArg(args, "perFrame"),
      replaceRange:
        args.replaceRange && typeof args.replaceRange === "object"
          ? {
              from: Number((args.replaceRange as { from?: unknown }).from),
              to: Number((args.replaceRange as { to?: unknown }).to),
            }
          : undefined,
    }),
  editor_scroll: (args) =>
    editorScroll({
      path: stringArg(args, "path") || undefined,
      target: stringArg(args, "target"),
      line: numberArg(args, "line"),
      deltaPx: numberArg(args, "deltaPx"),
      steps: numberArg(args, "steps"),
    }),
  editor_dom_audit: (args) =>
    editorDomAudit({
      path: stringArg(args, "path") || undefined,
      maxDrifted: numberArg(args, "maxDrifted"),
    }),
  graph_state: (args) =>
    graphState({
      paths: args.paths,
      sample: numberArg(args, "sample"),
      revealed: boolArg(args, "revealed"),
    }),
  graph_refit: () => graphRefit(),
  canvas_state: () => canvasState(),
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
  ui_snapshot: (args) => uiSnapshot(numberArg(args, "limit")),
  ui_query: (args) =>
    uiQuery({
      text: stringArg(args, "text") || undefined,
      within: stringArg(args, "within") || undefined,
      kind: stringArg(args, "kind") || undefined,
      closed: boolArg(args, "closed"),
      from: numberArg(args, "from"),
      limit: numberArg(args, "limit"),
    }),
  ui_act: (args) => {
    if (!Array.isArray(args.steps) || args.steps.length === 0) {
      throw new Error("ui_act requires a non-empty `steps` array");
    }
    return uiAct({ steps: args.steps as UiStep[], confirm: boolArg(args, "confirm") });
  },
});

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
  const devBridge = options.devBridge ?? createHostDevBridge();
  // Vite re-evaluates modules on HMR; a second handle would shadow the live one.
  if (!devBridge.enabled || devBridge.getGlobal(AGENT_REGISTRY_KEY)) return;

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

  // The UI SDK bridge is created here, inside the gated install, so bridge
  // code stays out of the entry chunk. Its `allow` re-checks the boot
  // opt-out per step.
  ensureUiBridge(mutate);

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

  devBridge.setAgentRegistry(registry);
  // The probe tools run their page half through this handle. Installed in the
  // same gated module, so it disappears from a release graph with the registry.
  installProbe(devBridge);

  // Without this an edited tool keeps its previous closure alive: the guard
  // above then refuses to replace it and `agent:list` describes dead code.
  // Dev only — `import.meta.hot` does not exist in builds.
  import.meta.hot?.dispose(() => {
    devBridge.clearAgentRegistry(registry);
  });
}
