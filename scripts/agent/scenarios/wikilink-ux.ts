/**
 * Durable end-to-end scenario for the wikilink UX surface (issue #572;
 * ADR-0144, ADR-0145): note-embed beside-source reveal with section slicing,
 * cycle/unresolved fallbacks, cross-pane live freshness, follow-link
 * navigation, unresolved-target creation and structural DOM/widget audit.
 *
 *   bun run agent:run scripts/agent/scenarios/wikilink-ux.ts [--out <dir>]
 *
 * Only the agent tool layer drives the app. Picker key handling (`|`, `#`, `^`,
 * Tab, Shift+Enter) and pointer clicks have no reliable tool-layer key path in
 * a background window, so those contracts stay covered by the bounded package
 * tests (`suggestions/picker`, `block-widgets/note-embed`); this scenario
 * covers every flow the agent tool layer can express deterministically.
 */
import { arg } from "../args";
import { check, equal, report, waitFor } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureSurface } from "../screenshot";
import { session } from "../session";

interface EditorPayload {
  path: string | null;
  lines: number;
  chars: number;
  cursor: { line: number; column: number } | null;
  selectionChars: number;
  dirty: boolean;
  hasEditor: boolean;
}

interface ConcealedRow {
  line: number;
  from: number;
  to: number;
  text: string;
  atomic: boolean;
}

interface PreviewPayload {
  path: string;
  focus: { built: boolean; dom: boolean };
  counts: {
    lines: number;
    marks: number;
    replaces: number;
    points: number;
    concealed: number;
    atomic: number;
  };
  cursor: { line: number; head: number; marks: string[] };
  concealed: { items: ConcealedRow[]; total: number; truncated: boolean };
  overlaps: unknown[];
}

interface FixturePayload {
  action: string;
  path: string;
  lines: number;
  chars: number;
  cleaned?: string[];
}

interface CommandPayload {
  id: string;
  available: boolean;
  executed: boolean;
  reason?: string;
}

interface AppStatePayload {
  activeNote: { path: string; name: string } | null;
  panes: number;
  openTabs: number;
}

interface SearchPayload {
  items: { path: string; title: string }[];
  total: number;
  truncated: boolean;
}

interface LensSpec {
  specId: string;
  constructs: number;
  updateDOM: number;
  destroys: number;
  domBalance: number;
}

interface LensPayload {
  attached: boolean;
  rebuild: { builds: number; ranges: number; docBytesVisited: number };
  specs: { items: LensSpec[]; total: number; truncated: boolean };
  recentEvents: {
    items: { frame: number; kind: string; specId: string; mode: string; from: number }[];
    total: number;
    truncated: boolean;
  };
}

interface DomAuditPayload {
  path: string;
  ok: boolean;
  heightDrift: { totalDrifted: number; maxDriftPx: number };
  focusTraps: unknown[];
  zeroSizeWidgets: number;
  scrollOverflowPx: number;
  previewOverlaps: number;
  lensBalance: { attached: boolean; leakedSpecs: unknown[] };
}

const started = Date.now();
const api = await session();
// The dev window lives on its own workspace without OS focus (by design);
// emulate document focus so editor focus-gated reveal paths are exercised.
await api.cdp
  .send("Emulation.setFocusEmulationEnabled", { enabled: true })
  .catch(() => undefined);
const outDir = arg("out") || resolveArtifactPath("wikilink-ux");

const TARGET = "Zeta Target 572";
const HOST = "Eta Host 572";
const MISSING = "Iota Missing 572";
const CREATE_SOURCE = "Kappa Create Source 572";
const CREATED = "Lambda Created 572";

const TARGET_CONTENT = [
  "# Café: Notes #1",
  "",
  "Intro paragraph.",
  "",
  "# Section",
  "",
  "| Column | Value |",
  "| --- | --- |",
  "| Alpha | Beta |",
  "",
  "## Nested Child",
  "",
  "- item one",
  "- item two",
  "",
  "Block paragraph here. ^block-id",
  "",
].join("\n");

const seeded: string[] = [];
let createdPath: string | null = null;

async function seed(name: string, content: string, open = false): Promise<string> {
  const result = await api.call<FixturePayload>("vault_fixture", {
    action: "seed",
    preset: "custom",
    name,
    content,
    open,
  });
  seeded.push(result.path);
  return result.path;
}

async function activate(path: string): Promise<EditorPayload> {
  await api.call("tab_activate", { path });
  return waitFor(
    `editor mounted for ${path}`,
    () => api.call<EditorPayload>("editor_state"),
    (state) => state.path === path && state.hasEditor,
  );
}

async function open(path: string, mode?: "current" | "tab" | "split"): Promise<void> {
  await api.call("note_open", { path, ...(mode ? { mode } : {}) });
  await activate(path);
}

/** Replace the active note's whole document through one editor transaction. */
async function setDoc(content: string): Promise<void> {
  const state = await api.call<EditorPayload>("editor_state");
  await api.call("editor_type", {
    text: content,
    mode: "paste",
    replaceRange: { from: 0, to: state.chars },
  });
}

async function preview(path?: string): Promise<PreviewPayload> {
  return api.call<PreviewPayload>("preview_state", path ? { path } : {});
}

async function lensWidgets(): Promise<LensPayload> {
  return api.call<LensPayload>("lens_widgets", { limit: 80 });
}

function noteEmbedEvents(lens: LensPayload) {
  return lens.recentEvents.items.filter((event) => event.specId === "note-embed");
}

try {
  // ---------------------------------------------------------------------------
  // Fixtures
  // ---------------------------------------------------------------------------
  const targetPath = await seed(TARGET, TARGET_CONTENT);
  const hostPath = await seed(HOST, "host base\n", true);

  const targetStem = TARGET;
  const embedText = `![[${targetStem}#Section]]`;

  // ---------------------------------------------------------------------------
  // 2. Note embed: raw source above the rendered embed (beside-source preview)
  // ---------------------------------------------------------------------------
  await open(hostPath);
  await setDoc(`${embedText}\n\ntail line\n`);
  const widgetBefore = await waitFor(
    "note embed widget mounts",
    () => preview(hostPath),
    (state) => state.counts.replaces >= 1,
  );
  check(
    "resolved note embed is one block-widget replace",
    widgetBefore.counts.replaces === 1 && widgetBefore.counts.points === 0,
    JSON.stringify(widgetBefore.counts),
  );
  equal("embed build has no overlapping replaces", widgetBefore.overlaps.length, 0);

  await api.call("editor_select", { path: hostPath, line: 1, column: 3, focus: true });
  const beside = await waitFor(
    "beside-source preview mounts",
    () => preview(hostPath),
    (state) => state.counts.replaces === 0 && state.counts.points >= 1,
  );
  check(
    "caret inside the embed reveals the raw line instead of concealing it",
    beside.counts.replaces === 0 && beside.concealed.items.every((row) => row.to <= 2),
    JSON.stringify(beside.counts),
  );
  check(
    "the rendered embed mounts below as a point widget",
    beside.counts.points === 1,
    JSON.stringify(beside.counts),
  );
  check(
    "caret is collapsed inside the raw source (no whole-widget selection)",
    beside.cursor.head > 0 && beside.cursor.head < embedText.length,
    JSON.stringify(beside.cursor),
  );
  const hostActive = await api.call<EditorPayload>("editor_state");
  equal("no selection overlay span is created", hostActive.selectionChars, 0);
  equal("beside-source reveal has no overlapping replaces", beside.overlaps.length, 0);
  const embedShot = await captureSurface(api.cdp, "editor", `${outDir}/ticket-572-embed-beside-source.png`);
  check("embed raw+rendered screenshot captured", embedShot.bytes > 1_000, JSON.stringify(embedShot.clip));

  // Moving off the line reconceals the source and unmounts the second copy.
  await api.call("editor_select", { path: hostPath, line: 3, column: 1 });
  const reconcealed = await waitFor(
    "embed reconceals when the caret leaves",
    () => preview(hostPath),
    (state) => state.counts.replaces >= 1 && state.counts.points === 0,
  );
  check("one widget remains after the reveal ends", reconcealed.counts.replaces === 1, JSON.stringify(reconcealed.counts));

  // Boundary clicks keep the raw line and beside-source preview (inclusive
  // line reveal, matching Obsidian's whole-line embed overlap).
  for (const column of [1, embedText.length + 1]) {
    await api.call("editor_select", { path: hostPath, line: 1, column, focus: true });
    const atEdge = await waitFor(
      `embed boundary reveal at column ${column}`,
      () => preview(hostPath),
      (state) => state.counts.replaces === 0 && state.counts.points === 1,
    );
    check(
      `embed stays revealed at line boundary column ${column}`,
      atEdge.counts.replaces === 0 && atEdge.counts.points === 1 && atEdge.overlaps.length === 0,
      JSON.stringify(atEdge.counts),
    );
  }
  const edgeEditor = await api.call<EditorPayload>("editor_state");
  equal("boundary reveal keeps a collapsed caret", edgeEditor.selectionChars, 0);

  // Plain wikilinks keep inline reveal only: no beside-source point widget.
  await setDoc(`[[${TARGET}]]\n\ntail line\n`);
  await api.call("editor_select", { path: hostPath, line: 3, column: 1, focus: true });
  const linkConcealed = await waitFor(
    "plain wikilink conceals its delimiters at rest",
    () => preview(hostPath),
    (state) => state.counts.concealed > 0 && state.counts.points === 0,
  );
  check(
    "plain wikilink renders inline at rest without a point preview",
    linkConcealed.counts.points === 0 && linkConcealed.counts.concealed > 0,
    JSON.stringify(linkConcealed.counts),
  );
  await api.call("editor_select", { path: hostPath, line: 1, column: 3, focus: true });
  const linkRaw = await waitFor(
    "plain wikilink reveals raw source in place",
    () => preview(hostPath),
    (state) => state.counts.concealed === 0 && state.counts.points === 0,
  );
  check(
    "plain wikilink raw reveal mounts no beside-source copy",
    linkRaw.counts.points === 0 &&
      linkRaw.counts.replaces === 0 &&
      linkRaw.overlaps.length === 0,
    JSON.stringify(linkRaw.counts),
  );

  // ---------------------------------------------------------------------------
  // 3. Cycle guard and unresolved fallback live update
  // ---------------------------------------------------------------------------
  await api.call("lens_arm", { on: true, reset: true });
  await setDoc(`![[${HOST}]]\n`);
  const selfEmbed = await preview(hostPath);
  check(
    "self embed mounts one bounded widget without recursing",
    selfEmbed.counts.replaces === 1 && selfEmbed.overlaps.length === 0,
    JSON.stringify({ counts: selfEmbed.counts, overlaps: selfEmbed.overlaps }),
  );
  await api.call("lens_arm", { on: true, reset: true });
  await setDoc(`![[${MISSING}]]\n`);
  const missingBefore = await preview(hostPath);
  check(
    "unresolved embed falls back to one compact widget",
    missingBefore.counts.replaces === 1 && missingBefore.overlaps.length === 0,
    JSON.stringify(missingBefore.counts),
  );
  const missingLensBefore = await lensWidgets();
  const missingBaseline = noteEmbedEvents(missingLensBefore).length;
  await seed(MISSING, "# Now it exists\n\nbody\n");
  const refreshed = await waitFor(
    "unresolved fallback refreshes when the target appears",
    async () => {
      const lens = await lensWidgets();
      return { lens, events: noteEmbedEvents(lens) };
    },
    ({ events }) => events.length > missingBaseline,
    { timeoutMs: 5_000 },
  );
  check(
    "creating the target rebuilds the fallback in place",
    refreshed.events.some((event) => event.kind === "updateDOM" || event.kind === "construct"),
    JSON.stringify(refreshed.events.slice(0, 4)),
  );
  const missingAfter = await preview(hostPath);
  check(
    "resolved embed keeps one widget and no overlaps",
    missingAfter.counts.replaces === 1 && missingAfter.overlaps.length === 0,
    JSON.stringify(missingAfter.counts),
  );

  // ---------------------------------------------------------------------------
  // 4. Cross-pane live update from a dirty buffer
  // ---------------------------------------------------------------------------
  await setDoc(`${embedText}\n`);
  await activate(hostPath);
  await api.call("lens_arm", { on: true, reset: true });
  const beforeCross = await lensWidgets();
  const crossBaseline = noteEmbedEvents(beforeCross).length;

  await api.call("note_open", { path: targetPath, mode: "split" });
  await activate(targetPath);
  await api.call("editor_select", { path: targetPath, line: 3, column: 1, focus: true });
  await api.call("editor_type", { path: targetPath, text: "\nFresh paragraph 572." });

  const crossPane = await waitFor(
    "host embed rebuilds from the other pane's dirty buffer",
    async () => {
      const lens = await lensWidgets();
      return { lens, events: noteEmbedEvents(lens) };
    },
    ({ events }) => events.length > crossBaseline,
    { timeoutMs: 5_000 },
  );
  check(
    "dirty-buffer invalidation reaches the embed without a reload",
    crossPane.events.some(
      (event) => event.kind === "updateDOM" || event.kind === "construct" || event.kind === "eqHit",
    ),
    JSON.stringify(crossPane.events.slice(0, 4)),
  );
  const crossPreview = await preview(hostPath);
  check(
    "cross-pane embed stays one widget with no overlaps",
    crossPreview.counts.replaces === 1 && crossPreview.overlaps.length === 0,
    JSON.stringify(crossPreview.counts),
  );
  await api.call("tab_close", { path: targetPath, force: true });

  // ---------------------------------------------------------------------------
  // 5. Editor DOM audit over the embed host (structural checks; nested reading
  // surfaces report height drift on the single-EditorView audit metric)
  // ---------------------------------------------------------------------------
  await activate(hostPath);
  const domAudit = await api.call<DomAuditPayload>("editor_dom_audit", { path: hostPath });
  check(
    "editor DOM audit structural checks are clean on the embed host",
    domAudit.focusTraps.length === 0 &&
      domAudit.zeroSizeWidgets === 0 &&
      domAudit.previewOverlaps === 0 &&
      !domAudit.lensBalance.leakedSpecs.some(
        (spec) => (spec as { specId?: string }).specId === "note-embed",
      ),
    JSON.stringify(domAudit),
  );
  await api.call("lens_arm", { on: false });

  // ---------------------------------------------------------------------------
  // 6. Follow-link navigation
  // ---------------------------------------------------------------------------
  // Subpath reveal itself has no tool path: `editor:follow-link` normalizes the
  // WikiLink node to its path, and the click path that forwards the subpath is a
  // pointer handler. Navigation itself is asserted here; the resolver and flash
  // stay with the bounded package tests.
  await setDoc(`[[${TARGET}]]\n`);
  await api.call("editor_select", { path: hostPath, line: 1, column: 3, focus: true });
  const follow = await api.call<CommandPayload>("command_execute", { id: "editor:follow-link" });
  check("follow-link command executed", follow.executed === true, JSON.stringify(follow));
  await waitFor(
    "follow-link opens the target note",
    () => api.call<AppStatePayload>("app_state"),
    (state) => state.activeNote?.path === targetPath,
    { timeoutMs: 5_000 },
  );
  const navigated = await waitFor(
    "the target note is mounted after navigation",
    () => api.call<EditorPayload>("editor_state"),
    (state) => state.path === targetPath && state.hasEditor,
    { timeoutMs: 5_000 },
  );
  check("navigated note has a live editor", navigated.hasEditor === true, JSON.stringify(navigated));

  // ---------------------------------------------------------------------------
  // 7. Unresolved link creation through the shared note flow
  // ---------------------------------------------------------------------------
  const createSourcePath = await seed(CREATE_SOURCE, `[[_agent_fixtures/${CREATED}]]\n`, true);
  await activate(createSourcePath);
  await api.call("editor_select", { path: createSourcePath, line: 1, column: 3, focus: true });
  const createCommand = await api.call<CommandPayload>("command_execute", {
    id: "editor:open-link-in-new-split",
  });
  check("open-link-in-new-split command executed", createCommand.executed === true, JSON.stringify(createCommand));
  createdPath = `_agent_fixtures/${CREATED}.md`;
  await waitFor(
    "unresolved link creates its note",
    () => api.call<SearchPayload>("search", { query: CREATED, limit: 20 }),
    (result) => result.items.some((item) => item.path === createdPath),
    { timeoutMs: 8_000 },
  );
  const createdOpen = await waitFor(
    "created note becomes the active note",
    () => api.call<AppStatePayload>("app_state"),
    (state) => state.activeNote?.path === createdPath,
    { timeoutMs: 5_000 },
  );
  check("created note opens in a tab", createdOpen.activeNote?.path === createdPath, JSON.stringify(createdOpen));

} finally {
  const cleanup = await api
    .call<FixturePayload>("vault_fixture", { action: "cleanup" })
    .catch((error: unknown) => {
      check("fixture cleanup ran", false, error instanceof Error ? error.message : String(error));
      return null;
    });
  if (cleanup) {
    check(
      "fixture cleanup removed every seeded note",
      seeded.every((path) => cleanup.cleaned?.includes(path) === true),
      JSON.stringify({ seeded, cleaned: cleanup.cleaned }),
    );
    if (createdPath) {
      const remaining = await api
        .call<SearchPayload>("search", { query: CREATED, limit: 20 })
        .catch(() => ({ items: [], total: 0, truncated: false }));
      check(
        "created note is gone with the fixture folder",
        !remaining.items.some((item) => item.path === createdPath),
        JSON.stringify(remaining.items),
      );
    }
  }
}

process.exitCode = report("wikilink.ux", Date.now() - started);
