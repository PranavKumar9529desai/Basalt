import { getLiveEndpoints } from "../../session/liveEndpoints";
/**
 * Deterministic test note fixtures under `_agent_fixtures/` for probes.
 */
import {
  basenameWithoutMd,
  dirname,
  isMarkdownPath,
  joinPath,
} from "@workspace/utils/pure";
import { expectSuccess, trashPaths } from "@workspace/platform";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { leafPath } from "../../actions/workspaceLeaves";
import { openNote, refreshTree } from "../../actions/workspaceActions";
import {
  FIXTURE_DIR,
  seedFixtureFiles,
  validateFixtureFiles,
  type FixtureFileRecord,
} from "./vaultFixtureFiles";

export { FIXTURE_DIR };

export const FIXTURE_PRESETS = [
  "long-filename",
  "large-markdown",
  "heavy-widgets",
  "deep-nested-list",
  "custom",
] as const;

export type FixturePreset = (typeof FIXTURE_PRESETS)[number];

const seededPaths = new Set<string>();

function sanitizeCustomName(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    throw new Error("vault_fixture custom preset requires a non-empty `name`");
  }
  if (
    trimmed.includes("..") ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.startsWith(".")
  ) {
    throw new Error(`vault_fixture: invalid fixture name "${trimmed}"`);
  }
  return isMarkdownPath(trimmed) ? basenameWithoutMd(trimmed) : trimmed;
}

function buildLargeMarkdown(lineTarget: number): string {
  const count = Math.max(100, Math.min(10_000, Math.trunc(lineTarget)));
  const lines: string[] = [
    "# Large Markdown Probe Fixture",
    "",
    "Deterministic fixture for scrolling and typing probes.",
    "",
  ];
  let section = 1;
  while (lines.length < count) {
    lines.push(`## Section ${section}`);
    lines.push("");
    lines.push(
      `Paragraph ${section} with **bold text**, *italic text*, \`inline_code\`, and [[Link Target ${section}]].`,
    );
    lines.push(`- [ ] Task item ${section}a`);
    lines.push(`- [x] Completed item ${section}b`);
    if (section % 10 === 0) {
      lines.push(`> [!note] Callout ${section}`);
      lines.push(`> Body line inside callout ${section}.`);
    }
    if (section % 15 === 0) {
      lines.push("```ts");
      lines.push(`const sample${section} = ${section} * 2;`);
      lines.push("```");
    }
    lines.push("");
    section += 1;
  }
  return `${lines.slice(0, count).join("\n")}\n`;
}

function buildHeavyWidgets(): string {
  const blocks: string[] = [
    "# Heavy Widgets Fixture",
    "",
    "> [!info] Summary Callout",
    "> Exercises callout rendering alongside tables, math, and fenced code.",
    "",
    "| Column A | Column B | Column C |",
    "| --- | --- | --- |",
    "| Alpha | Beta | Gamma |",
    "| Delta | Epsilon | Zeta |",
    "",
    "$$",
    "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}",
    "$$",
    "",
  ];
  for (let i = 1; i <= 20; i += 1) {
    blocks.push(`## Block Group ${i}`);
    blocks.push(`> [!tip] Tip ${i}`);
    blocks.push(`> Nested **formatted** content with [[Reference ${i}]].`);
    blocks.push("");
    blocks.push("```markdown");
    blocks.push(`# Code sample ${i}`);
    blocks.push("```");
    blocks.push("");
    blocks.push("- [ ] Checkbox one");
    blocks.push("- [x] Checkbox two");
    blocks.push("---");
    blocks.push("");
  }
  return `${blocks.join("\n")}\n`;
}

function buildDeepNestedList(): string {
  const lines: string[] = ["# Deep Nested List Fixture", ""];
  for (let i = 1; i <= 20; i += 1) {
    lines.push(`- Level 1 item ${i} with **bold**`);
    lines.push(`  - Level 2 item ${i}.1 with \`code\``);
    lines.push(`    - [ ] Level 3 task ${i}.1.1`);
    lines.push(`      1. Level 4 ordered ${i}.1.1.1 with [[Note ${i}]]`);
    lines.push(`        - Level 5 deepest bullet ${i}.1.1.1.1`);
  }
  return `${lines.join("\n")}\n`;
}

function resolveFixtureSpec(args: {
  preset: FixturePreset;
  name?: string;
  content?: string;
  lines?: number;
}): { name: string; content: string } {
  switch (args.preset) {
    case "long-filename":
      return {
        name:
          args.name?.trim() ||
          "Quick switcher long filename wrapping verification with spaces and superlongunbrokentokenwithoutspaces_1234567890_abcdefghijklmnopqrstuvwxyz_end",
        content:
          args.content ??
          "# Long Filename Fixture\n\nSeeded by vault_fixture for wrap verification.\n",
      };
    case "large-markdown":
      return {
        name: args.name?.trim() || "large-markdown-probe",
        content: buildLargeMarkdown(args.lines ?? 1500),
      };
    case "heavy-widgets":
      return {
        name: args.name?.trim() || "heavy-widgets-probe",
        content: buildHeavyWidgets(),
      };
    case "deep-nested-list":
      return {
        name: args.name?.trim() || "deep-nested-list-probe",
        content: buildDeepNestedList(),
      };
    case "custom":
      return {
        name: sanitizeCustomName(args.name),
        content: args.content ?? "",
      };
  }
}

function closeTabsUnderFixture(matchPath: (path: string) => boolean): void {
  const workspace = getAppRuntime()?.workspace;
  if (!workspace) return;
  for (const leaf of workspace.getAllLeaves()) {
    const path = leafPath(leaf);
    if (matchPath(path)) {
      getAppRuntime()?.app.documentAuthority.discardPath(path);
      workspace.closeLeaf(leaf);
    }
  }
}

export async function vaultFixture(args: {
  action: "seed" | "cleanup" | "list";
  preset?: string;
  name?: string;
  content?: string;
  lines?: number;
  open?: boolean;
  files?: unknown;
}): Promise<unknown> {
  if (args.action === "list") {
    return {
      folder: FIXTURE_DIR,
      presets: [...FIXTURE_PRESETS],
      seeded: [...seededPaths],
    };
  }

  if (args.action === "cleanup") {
    closeTabsUnderFixture((path) => path.startsWith(`${FIXTURE_DIR}/`));
    for (const p of seededPaths) {
      getAppRuntime()?.app.documentAuthority.discardPath(p);
    }
    try {
      await trashPaths(getLiveEndpoints(), [FIXTURE_DIR]);
    } catch {
      // Folder may already be absent.
    }
    const cleaned = [...seededPaths];
    seededPaths.clear();
    await refreshTree();
    return { action: "cleanup", folder: FIXTURE_DIR, cleaned };
  }

  if (args.action !== "seed") {
    throw new Error(
      `vault_fixture: invalid action "${String(args.action)}"; use seed, cleanup, or list`,
    );
  }

  const hasFiles = args.files !== undefined;
  const parsedFiles = hasFiles ? validateFixtureFiles(args.files) : [];
  let preset: FixturePreset | null = null;
  let presetSeeded: { path: string; lines: number; chars: number } | null = null;

  if (!hasFiles || args.preset !== undefined) {
    preset = (args.preset ?? "long-filename") as FixturePreset;
    if (!(FIXTURE_PRESETS as readonly string[]).includes(preset)) {
      throw new Error(
        `vault_fixture: unknown preset "${String(args.preset)}"; valid: ${FIXTURE_PRESETS.join(", ")}`,
      );
    }

    const spec = resolveFixtureSpec({
      preset,
      name: args.name,
      content: args.content,
      lines: args.lines,
    });

    try {
      await getLiveEndpoints().queries
        .create_folder({ name: FIXTURE_DIR, parent: null })
        .then(expectSuccess);
    } catch {
      // Fixture folder already exists.
    }

    const existing = await getLiveEndpoints().queries
      .search_files({ query: spec.name, limit: 20, channel: "agent" })
      .then(expectSuccess);
    const stale = Array.isArray(existing)
      ? existing
          .filter(
            (row) =>
              dirname(row.path) === FIXTURE_DIR &&
              basenameWithoutMd(row.path) === spec.name,
          )
          .map((row) => row.path)
      : [];
    const stalePrefix = joinPath(FIXTURE_DIR, spec.name);
    closeTabsUnderFixture((path) => stale.includes(path) || path === stalePrefix);
    for (const path of stale) {
      getAppRuntime()?.app.documentAuthority.discardPath(path);
    }
    if (stale.length > 0) {
      try {
        await trashPaths(getLiveEndpoints(), stale);
      } catch {
        // File may already be absent.
      }
    }

    const created = await getLiveEndpoints().queries
      .create_note({ name: spec.name, parent: FIXTURE_DIR })
      .then(expectSuccess);
    await getLiveEndpoints().queries
      .save_note({ path: created.path, content: spec.content })
      .then(expectSuccess);

    seededPaths.add(created.path);
    presetSeeded = {
      path: created.path,
      lines: spec.content.split("\n").length,
      chars: spec.content.length,
    };
  }

  let fileRecords: FixtureFileRecord[] = [];
  if (hasFiles && parsedFiles.length > 0) {
    fileRecords = await seedFixtureFiles(parsedFiles, {
      closePaths: (paths) =>
        closeTabsUnderFixture((path) => paths.includes(path)),
      discardPath: (path) =>
        getAppRuntime()?.app.documentAuthority.discardPath(path),
      seededPaths,
    });
  }
  await refreshTree();

  const openTarget =
    args.open === true
      ? (presetSeeded?.path ?? fileRecords[0]?.path ?? null)
      : null;
  if (openTarget) {
    await openNote(openTarget, { mode: "tab" });
  }

  if (hasFiles) {
    return {
      action: "seed",
      preset,
      path: presetSeeded?.path ?? fileRecords[0]?.path ?? null,
      files: fileRecords,
      paths: [
        ...(presetSeeded ? [presetSeeded.path] : []),
        ...fileRecords.map((record) => record.path),
      ],
      lines: presetSeeded?.lines ?? null,
      chars: presetSeeded?.chars ?? null,
      opened: openTarget !== null,
      openedPath: openTarget,
    };
  }

  return {
    action: "seed",
    preset,
    path: presetSeeded!.path,
    lines: presetSeeded!.lines,
    chars: presetSeeded!.chars,
    opened: args.open === true,
  };
}
