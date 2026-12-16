import { expectSuccess } from "@workspace/platform";
import { getSharedEndpoints } from "../session/bootTransport";

export interface PreviewSearchResult {
  path: string;
  title: string;
  leafKind: null;
  score: number;
  matches: [];
}

export type PreviewTierId =
  | "markdown"
  | "markdown-heavy"
  | "canvas"
  | "drawing"
  | "kanban"
  | "calendar"
  | "image"
  | "mixed-folder";

export interface PreviewFixture {
  tierId: PreviewTierId;
  folderPath: string;
  itemPaths: string[];
  searchResults: PreviewSearchResult[];
  dispose: () => Promise<void>;
}

const BENCH_ROOT = ".basalt-bench-preview";

function makeMarkdownNote(index: number, heavy: boolean): string {
  if (!heavy) {
    return [
      `# Preview Note ${index}`,
      "",
      `Paragraph ${index} with [[Link-${(index + 1) % 20}]] and **bold** text.`,
      "",
      `- Item A (${index})`,
      `- Item B (${index})`,
      `- [ ] Task ${index}`,
    ].join("\n");
  }
  const rows = Array.from(
    { length: 24 },
    (_, r) => `| Col ${r} | Val ${index}-${r} | \`code_${r}\` | [[Ref-${r}]] |`,
  ).join("\n");
  return [
    `# Heavy Markdown ${index}`,
    "",
    "> [!note] Callout",
    "> Dense markdown fixture with tables, code blocks, and wikilinks.",
    "",
    "| A | B | C | D |",
    "| --- | --- | --- | --- |",
    rows,
    "",
    "```ts",
    `export function bench${index}(x: number): number { return x * ${index + 1}; }`,
    "```",
  ].join("\n");
}

function makeKanbanNote(index: number): string {
  const lanes = ["Backlog", "In Progress", "Review", "Done"];
  const lines = ["---", "kanban-plugin: board", "---", ""];
  for (const lane of lanes) {
    lines.push(`## ${lane}`, "");
    for (let c = 0; c < 12; c += 1) {
      lines.push(`- [ ] Card ${index}-${lane}-${c} #bench`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function makeCalendarNote(index: number): string {
  const lines = [
    "---",
    "calendar-plugin: calendar",
    "---",
    "",
    "```ics",
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Basalt//Calendar//EN",
  ];
  for (let e = 0; e < 45; e += 1) {
    const day = String((e % 28) + 1).padStart(2, "0");
    lines.push(
      "BEGIN:VEVENT",
      `UID:bench-${index}-${e}`,
      `DTSTART;VALUE=DATE:202605${day}`,
      `SUMMARY:Event ${index}-${e}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "```", "");
  return lines.join("\n");
}

function makeCanvasJson(index: number): string {
  const nodes = Array.from({ length: 64 }, (_, i) => ({
    id: `n-${index}-${i}`,
    type: "text",
    text: `Canvas node ${index}-${i}`,
    x: (i % 8) * 240,
    y: Math.floor(i / 8) * 160,
    width: 200,
    height: 120,
  }));
  const edges = Array.from({ length: 48 }, (_, i) => ({
    id: `e-${index}-${i}`,
    fromNode: `n-${index}-${i}`,
    toNode: `n-${index}-${(i + 1) % 64}`,
  }));
  return JSON.stringify({ nodes, edges });
}

function makeDrawingContent(index: number): string {
  const elements = Array.from({ length: 36 }, (_, i) => ({
    id: `el-${index}-${i}`,
    type: "rectangle",
    x: (i % 6) * 120,
    y: Math.floor(i / 6) * 90,
    width: 100,
    height: 70,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    seed: index * 100 + i + 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
  }));
  const payload = JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "basalt-bench",
    elements,
    appState: {},
    files: {},
  });
  return `---\nexcalidraw-plugin: parsed\n---\n\n\`\`\`json\n${payload}\n\`\`\`\n`;
}

// 1x1 deterministic PNG (base64)
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

async function seedNote(folder: string, name: string, content: string): Promise<string> {
  const res = await getSharedEndpoints().queries.create_note({ parent: folder, name });
  const path = res.ok ? res.value.path : `${folder}/${name}.md`;
  expectSuccess(
    await getSharedEndpoints().queries.save_note({ path, content }),
  );
  return path;
}

async function seedCanvas(folder: string, index: number): Promise<string> {
  const created = expectSuccess(
    await getSharedEndpoints().queries.create_untitled_canvas({ parent: folder }),
  );
  expectSuccess(
    await getSharedEndpoints().queries.save_canvas({
      path: created.path,
      content: makeCanvasJson(index),
    }),
  );
  return created.path;
}

async function seedDrawing(folder: string, index: number): Promise<string> {
  const created = expectSuccess(
    await getSharedEndpoints().queries.create_untitled_drawing({ parent: folder }),
  );
  expectSuccess(
    await getSharedEndpoints().queries.save_note({
      path: created.path,
      content: makeDrawingContent(index),
    }),
  );
  return created.path;
}

async function seedImage(folder: string, index: number): Promise<string> {
  const result = expectSuccess(
    await getSharedEndpoints().queries.materialize_paste_assets({
      note_path: `${folder}/anchor.md`,
      assets: [
        {
          url: `data:image/png;base64,${TINY_PNG_BASE64}`,
          alt: `bench-img-${index}`,
        },
      ],
    }),
  );
  return result[0]?.path ?? `${folder}/bench-img-${index}.png`;
}

export function toSearchResults(paths: readonly string[]): PreviewSearchResult[] {
  return paths.map((path, i) => ({
    path,
    title: path.split("/").pop() ?? path,
    leafKind: null,
    score: 100 - i * 0.01,
    matches: [],
  }));
}

export async function buildPreviewFixture(
  tierId: PreviewTierId,
): Promise<PreviewFixture> {
  const folderPath = `${BENCH_ROOT}/${tierId}`;
  // Clean up any stale fixture folder left by an aborted run before seeding.
  await getSharedEndpoints().hostCommands.host_trash_paths({ paths: [folderPath] }).then(expectSuccess).catch(() => undefined);
  await getSharedEndpoints().queries.create_folder({ parent: "", name: BENCH_ROOT }).catch(() => undefined);
  await getSharedEndpoints().queries.create_folder({ parent: BENCH_ROOT, name: tierId }).catch(() => undefined);

  const itemPaths: string[] = [];
  const counts: Record<PreviewTierId, number> = {
    markdown: 120,
    "markdown-heavy": 60,
    canvas: 40,
    drawing: 30,
    kanban: 40,
    calendar: 40,
    image: 40,
    "mixed-folder": 120,
  };

  const total = counts[tierId];
  const BATCH = 10;
  for (let start = 0; start < total; start += BATCH) {
    const end = Math.min(total, start + BATCH);
    const batch: Promise<string>[] = [];
    for (let i = start; i < end; i += 1) {
      if (tierId === "markdown") {
        batch.push(seedNote(folderPath, `md-${i}`, makeMarkdownNote(i, false)));
      } else if (tierId === "markdown-heavy") {
        batch.push(seedNote(folderPath, `mdh-${i}`, makeMarkdownNote(i, true)));
      } else if (tierId === "kanban") {
        batch.push(seedNote(folderPath, `kb-${i}`, makeKanbanNote(i)));
      } else if (tierId === "calendar") {
        batch.push(seedNote(folderPath, `cal-${i}`, makeCalendarNote(i)));
      } else if (tierId === "canvas") {
        batch.push(seedCanvas(folderPath, i));
      } else if (tierId === "drawing") {
        batch.push(seedDrawing(folderPath, i));
      } else if (tierId === "image") {
        batch.push(seedImage(folderPath, i));
      } else {
        const mod = i % 6;
        if (mod === 0) {
          batch.push(seedNote(folderPath, `mix-md-${i}`, makeMarkdownNote(i, false)));
        } else if (mod === 1) {
          batch.push(seedNote(folderPath, `mix-kb-${i}`, makeKanbanNote(i)));
        } else if (mod === 2) {
          batch.push(seedNote(folderPath, `mix-cal-${i}`, makeCalendarNote(i)));
        } else if (mod === 3) {
          batch.push(seedCanvas(folderPath, i));
        } else if (mod === 4) {
          batch.push(seedDrawing(folderPath, i));
        } else {
          batch.push(seedImage(folderPath, i));
        }
      }
    }
    const seeded = await Promise.all(batch);
    itemPaths.push(...seeded);
  }

  return {
    tierId,
    folderPath,
    itemPaths,
    searchResults: toSearchResults(itemPaths),
    dispose: async () => {
      await getSharedEndpoints().hostCommands.host_trash_paths({ paths: [folderPath] }).then(expectSuccess).catch(() => undefined);
    },
  };
}
