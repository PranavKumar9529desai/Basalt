import {
  ensureHostSubpathResolver,
  resolveSubpathText,
} from "@workspace/editor/live-preview";
import { frontmatterBounds } from "@workspace/editor/pure";
import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import { stemOf } from "@workspace/ui";
import type { ExcalidrawElementStub } from "../types";
import type { TransclusionRef } from "./types";
import { extractTransclusionFrames, parseTransclusionRef } from "./types";

export interface TransclusionContent {
  status: "ok" | "missing";
  notePath: string;
  subpath?: string;
  title: string;
  markdown: string;
  lines: string[];
  reason?: string;
}

export interface TransclusionLoaderDeps {
  readNote?: (path: string) => Promise<string>;
  findLinkTarget?: (
    name: string,
    sourcePath?: string,
  ) => { path: string; type?: string } | undefined;
  /** Drawing (or note) the transclusion link was written in, when known:
   *  relative (`./`, `../`) and vault-root (`/`) targets resolve against it. */
  sourcePath?: string;
}

const transclusionCache: Record<string, TransclusionContent | undefined> = {};

export function clearTransclusionCache(): void {
  for (const key of Object.keys(transclusionCache)) {
    delete transclusionCache[key];
  }
}

/**
 * Strip the strict leading YAML block from markdown content, using the same
 * bounds as metadata and save paths (BOM and `...` accepted, padded fences
 * rejected, a closer on the final line yields no block).
 */
function stripFrontmatter(markdown: string): string {
  const bounds = frontmatterBounds(markdown);
  return bounds ? markdown.slice(bounds.bodyStart) : markdown;
}

/**
 * Extract a `#heading` section, `^blockid` block or footnote from markdown
 * content through the canonical recognizer (ADR-0145). When `subpath` is
 * omitted, returns the frontmatter-stripped body. Unresolved subpaths return
 * an empty string so callers render their missing-section fallback.
 */
export function extractSubpathContent(
  markdown: string,
  subpath?: string,
): string {
  const cleanSubpath = subpath?.trim();
  if (!cleanSubpath) {
    return stripFrontmatter(markdown).replace(/\r\n/g, "\n").trim();
  }
  return resolveSubpathText(markdown, cleanSubpath)?.text.trim() ?? "";
}

/**
 * Convert markdown into clean plain-text lines for compact frame display and
 * SVG/PNG export rasterization.
 */
function markdownToPlainLines(markdown: string): string[] {
  if (!markdown.trim()) return [];
  const rawLines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inFence = false;

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (!trimmed) continue;

    if (inFence) {
      out.push(`  ${raw}`);
      continue;
    }

    const line = trimmed
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+]\s+\[x\]\s+/i, "☑ ")
      .replace(/^[-*+]\s+\[\s\]\s+/, "☐ ")
      .replace(/^[-*+]\s+/, "• ")
      .replace(/^>\s*/, "▎ ")
      .replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t, a) => a || t)
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, t, a) => a || t)
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1");

    if (line.length > 0) {
      out.push(line);
    }
  }

  return out;
}

function resolveCandidatePaths(
  notePath: string,
  findLinkTarget?: TransclusionLoaderDeps["findLinkTarget"],
  sourcePath?: string,
): string[] {
  const raw = notePath.trim();
  const candidates: string[] = [];
  if (findLinkTarget) {
    // The vault link table already covers every spelling (`note`, `note.md`,
    // a drawing's `sketch.excalidraw`), so no extension guessing here.
    const found = findLinkTarget(raw, sourcePath);
    if (found && found.type !== "folder" && found.path) {
      candidates.push(found.path);
    }
  }
  if (!candidates.includes(raw)) {
    candidates.push(raw);
  }
  return candidates;
}

/**
 * Resolve a transclusion reference (`{ notePath, subpath? }`) into rendered
 * markdown and plain lines. Never throws — missing notes or missing headings
 * return `{ status: "missing", ... }` so broken links degrade cleanly.
 */
export async function loadTransclusionContent(
  ref: TransclusionRef,
  deps: TransclusionLoaderDeps = {},
): Promise<TransclusionContent> {
  const notePath = ref.notePath.trim();
  const subpath = ref.subpath?.trim() || undefined;
  const title = stemOf(notePath) || notePath || "Untitled";
  const key = `${deps.sourcePath ?? ""}#${notePath}#${subpath ?? ""}`;

  if (!notePath) {
    return {
      status: "missing",
      notePath: "",
      subpath,
      title,
      markdown: "",
      lines: [],
      reason: "Missing note path",
    };
  }

  const readNote =
    deps.readNote ??
    ((path: string) =>
      getViewEndpoints().queries.open_note({ path }).then(expectSuccess));
  const candidates = resolveCandidatePaths(
    notePath,
    deps.findLinkTarget,
    deps.sourcePath,
  );

  let rawContent: string | null = null;
  let resolvedPath = notePath;

  for (const candidate of candidates) {
    try {
      rawContent = await readNote(candidate);
      resolvedPath = candidate;
      break;
    } catch {
      // Try next candidate path
    }
  }

  if (rawContent === null) {
    const missing: TransclusionContent = {
      status: "missing",
      notePath,
      subpath,
      title,
      markdown: "",
      lines: [],
      reason: `Note not found: ${notePath}`,
    };
    transclusionCache[key] = missing;
    return missing;
  }

  // The canonical recognizer may still be loading its WASM engine when a
  // drawing leaf is restored before any editor: wait for the boot-installed
  // resolver instead of slicing an empty section.
  await ensureHostSubpathResolver();
  const extracted = extractSubpathContent(rawContent, subpath);
  if (subpath && !extracted) {
    const missingSection: TransclusionContent = {
      status: "missing",
      notePath: resolvedPath,
      subpath,
      title: stemOf(resolvedPath) || title,
      markdown: "",
      lines: [],
      reason: `Section not found: #${subpath}`,
    };
    transclusionCache[key] = missingSection;
    return missingSection;
  }

  const result: TransclusionContent = {
    status: "ok",
    notePath: resolvedPath,
    subpath,
    title: stemOf(resolvedPath) || title,
    markdown: extracted,
    lines: markdownToPlainLines(extracted),
  };
  transclusionCache[key] = result;
  return result;
}

/**
 * Format a `TransclusionContent` payload into the multi-line text string
 * rasterized inside a transclusion frame during SVG/PNG export.
 */
function formatTransclusionExportText(content: TransclusionContent): string {
  const header = content.subpath
    ? `${content.title} #${content.subpath}`
    : content.title;
  if (content.status === "missing") {
    return `${header}\n${content.reason ?? `Missing note: ${content.notePath}`}`;
  }
  if (content.lines.length === 0) {
    return header;
  }
  return [header, ...content.lines.slice(0, 12)].join("\n");
}

/**
 * Materialize companion Excalidraw text elements for every transclusion frame
 * in `elements` so `exportSceneToSvg` and `exportSceneToBlob` rasterize the
 * transcluded note's text rather than exporting blank boxes.
 */
export async function materializeTransclusionElementsForExport(
  elements: readonly ExcalidrawElementStub[],
  deps: TransclusionLoaderDeps = {},
): Promise<readonly ExcalidrawElementStub[]> {
  const frames = extractTransclusionFrames(elements);
  if (frames.length === 0) return elements;

  const frameById: Record<string, (typeof frames)[number] | undefined> =
    Object.fromEntries(frames.map((f) => [f.id, f]));
  const contents: Record<string, TransclusionContent | undefined> = {};

  await Promise.all(
    frames.map(async (frame) => {
      const key = `${deps.sourcePath ?? ""}#${frame.notePath.trim()}#${frame.subpath?.trim() ?? ""}`;
      const cached = transclusionCache[key];
      if (cached && !deps.readNote && !deps.findLinkTarget) {
        contents[frame.id] = cached;
        return;
      }
      const loaded = await loadTransclusionContent(
        { notePath: frame.notePath, subpath: frame.subpath },
        deps,
      );
      contents[frame.id] = loaded;
    }),
  );

  const out: ExcalidrawElementStub[] = [];
  for (const el of elements) {
    const frame = frameById[el.id];
    if (!frame) {
      out.push(el);
      continue;
    }

    const content = contents[frame.id];
    const exportText = content
      ? formatTransclusionExportText(content)
      : frame.notePath;

    if (
      el.type === "text" &&
      typeof el.text === "string" &&
      parseTransclusionRef(el.text)
    ) {
      out.push({
        ...el,
        text: exportText,
        originalText: exportText,
      });
      continue;
    }

    const textId = `${el.id}-transclusion-text`;
    out.push({
      ...el,
      boundElements: [{ type: "text", id: textId }],
    });
    out.push({
      id: textId,
      type: "text",
      x: frame.x + 12,
      y: frame.y + 12,
      width: Math.max(80, frame.width - 24),
      height: Math.max(40, frame.height - 24),
      angle: 0,
      strokeColor: "#1e293b",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
      text: exportText,
      originalText: exportText,
      fontSize: 14,
      fontFamily: 1,
      textAlign: "left",
      verticalAlign: "top",
      lineHeight: 1.25,
      containerId: el.id,
      autoResize: true,
    });
  }

  return out;
}
