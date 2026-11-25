/**
 * Agentic smoke for the three surfaces backed by the shared file picker.
 *
 * Opens a canvas leaf, re-checks the quick switcher regression through its
 * existing surface, then drives each canvas picker (note + asset) end to end:
 * open via its command, type a query, assert rows, capture the open picker,
 * confirm with Enter and check the file node that landed in the canvas scene.
 *
 *   bun run agent:run scripts/agent/scenarios/file-picker-smoke.ts \
 *     [--canvas path.canvas] [--note-query <text>] [--asset-query <text>] \
 *     [--out /tmp/opencode]
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

interface SearchRow {
  path: string;
  title: string;
  score: number;
}

interface SearchResult {
  items: SearchRow[];
}

interface ProbeRun {
  steps: Array<{ valueLength: number | null; rowCount: number | null }>;
}

interface CanvasState {
  open: boolean;
  nodeCount?: number;
  files?: Array<{ id: string; path: string; fileType: string }>;
}

interface Candidate {
  query: string;
  path: string;
  paths: string[];
}

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");

const outDir = arg("out") || resolveArtifactPath("file-picker-smoke");
mkdirSync(outDir, { recursive: true });

const searchPaths = async (query: string): Promise<string[]> => {
  const result = await api.call<SearchResult>("search", { query, limit: 20 });
  return result.items.map((row) => row.path);
};

const probe = (surface: string, action: string): Promise<ProbeRun> =>
  api.call<ProbeRun>("frame_probe", { surface, action, ms: 1_500 });

const canvasState = (): Promise<CanvasState> => api.call<CanvasState>("canvas_state");

/** First query whose search results contain a path of the wanted kind. */
async function findCandidate(
  queries: string[],
  match: (path: string) => boolean,
): Promise<Candidate | undefined> {
  for (const query of queries) {
    const paths = await searchPaths(query);
    const path = paths.find(match);
    if (path) return { query, path, paths };
  }
  return undefined;
}

// A canvas leaf must own the command handle before a picker can open.
const canvasPath =
  arg("canvas") ?? (await searchPaths("canvas")).find((path) => path.endsWith(".canvas"));
if (!canvasPath) {
  throw new Error("file-picker-smoke: no .canvas path found; pass --canvas <path>");
}
await api.call("note_open", { path: canvasPath, mode: "current" });
const active = await waitFor(
  "canvas leaf mounted",
  canvasState,
  (state) => state.open === true,
  { timeoutMs: 8_000 },
);
check("canvas leaf mounted", active.open === true, JSON.stringify(active));

// The shared picker still backs the quick switcher — no regression there.
const noteQueries = [arg("note-query") || "note", "a", "e"];
const note = await findCandidate(noteQueries, (path) => path.toLowerCase().endsWith(".md"));
if (!note) throw new Error("file-picker-smoke: no note path found for the note picker");

await probe("switcher", "open");
const switcher = await probe("switcher", `type:${note.query}`);
const switcherStep = switcher.steps.at(-1);
check("switcher input takes the query", (switcherStep?.valueLength ?? 0) > 0, JSON.stringify(switcherStep));
check("switcher rows render", (switcherStep?.rowCount ?? 0) > 0, JSON.stringify(switcherStep));
await probe("switcher", "close");

const assetQueries = [arg("asset-query") || "png", "jpg", "image", "a", "e"];
const asset = await findCandidate(assetQueries, (path) =>
  /\.(png|jpe?g|gif|webp|svg|bmp|mp3|wav|ogg|mp4|webm|pdf)$/i.test(path),
);
if (!asset) throw new Error("file-picker-smoke: no asset path found for the asset picker");

const fileTypeFor = (path: string): string =>
  /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(path)
    ? "image"
    : /\.(mp3|wav|ogg)$/i.test(path)
      ? "audio"
      : "file";

const pickers = [
  {
    name: "note picker",
    surface: "canvas-note-picker",
    resultsId: "canvas-note-picker-results",
    shot: "canvas-note-picker.png",
    candidate: note,
    expectedFileType: "file",
  },
  {
    name: "asset picker",
    surface: "canvas-asset-picker",
    resultsId: "canvas-asset-picker-results",
    shot: "canvas-asset-picker.png",
    candidate: asset,
    expectedFileType: fileTypeFor(asset.path),
  },
];

for (const picker of pickers) {
  await probe(picker.surface, "open");

  const input = await api.cdp.evaluate<string>(
    `document.querySelector('input[aria-controls="${picker.resultsId}"]') ? "present" : "missing"`,
  );
  check(`${picker.name}: combobox present`, input === "present", input);

  const typed = await probe(picker.surface, `type:${picker.candidate.query}`);
  const last = typed.steps.at(-1);
  check(`${picker.name}: input holds the query`, (last?.valueLength ?? 0) > 0, JSON.stringify(last));
  check(`${picker.name}: rows render`, (last?.rowCount ?? 0) > 0, JSON.stringify(last));

  // Move the selection and back so navigation is exercised without changing
  // which row Enter confirms.
  await probe(picker.surface, "arrow:up");
  await probe(picker.surface, "arrow:down");

  const shot = await captureElement(api.cdp, "[data-palette]", join(outDir, picker.shot), {
    margin: 12,
    scale: 2,
  });
  check(`${picker.name}: screenshot captured`, shot.bytes > 1_000, JSON.stringify(shot.clip));

  const before = (await canvasState()).nodeCount ?? 0;
  await probe(picker.surface, "enter");
  const landed = await waitFor(
    `${picker.name}: file node landed`,
    canvasState,
    (state) =>
      state.open === true &&
      (state.nodeCount ?? 0) > before &&
      (state.files ?? []).some(
        (file) =>
          picker.candidate.paths.includes(file.path) &&
          file.fileType === picker.expectedFileType,
      ),
    { timeoutMs: 5_000 },
  );
  const landedFile = (landed.files ?? []).find((file) =>
    picker.candidate.paths.includes(file.path),
  );
  check(
    `${picker.name}: expected vault path landed in scene`,
    Boolean(landedFile),
    `expected one of ${picker.candidate.paths.slice(0, 5).join(", ")}; got ${JSON.stringify(landed.files)}`,
  );
  check(
    `${picker.name}: landed node reports a fileType`,
    typeof landedFile?.fileType === "string" && landedFile.fileType.length > 0,
    JSON.stringify(landedFile),
  );
}

process.exitCode = report("file-picker.smoke", Date.now() - started);
