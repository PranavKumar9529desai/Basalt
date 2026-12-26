import type { FileMatch, Highlight, LineMatch } from "../../types";

// Deterministic synthetic data (mulberry32 — same PRNG as the editor harness)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = Object.freeze([
  "performance",
  "latency",
  "search",
  "result",
  "index",
  "query",
  "preview",
  "virtual",
  "render",
  "highlight",
  "benchmark",
  "vault",
  "note",
  "criterion",
  "snippet",
  "match",
]);

function sentence(rand: () => number): string {
  const n = 8 + Math.floor(rand() * 10);
  const words: string[] = [];
  for (let i = 0; i < n; i++)
    words.push(WORDS[Math.floor(rand() * WORDS.length)]);
  const s = words.join(" ");
  return `${s.charAt(0).toUpperCase() + s.slice(1)}.`;
}

function block(rand: () => number, index: number): string {
  const kind = index % 6;
  switch (kind) {
    case 0:
      return `## Heading ${index} — ${sentence(rand)}`;
    case 1:
      return `${sentence(rand)} ${sentence(rand)} [[wikilink ${index}]] ${sentence(rand)}`;
    case 2:
      return `- item ${index}a ${sentence(rand)}\n- item ${index}b [[note]]\n- item ${index}c`;
    case 3:
      return `> [!tip] Callout ${index}\n> ${sentence(rand)}`;
    case 4:
      return `\`\`\`ts
const value_${index}: number = ${index};
export default value_${index};
\`\`\``;
    default:
      return `${sentence(rand)}`;
  }
}

function genMarkdown(seed: number, targetBytes: number): string {
  const rand = mulberry32(seed);
  const parts = [
    "---\ntitle: Benchmark Note\ntags:\n  - bench\n---\n\n# Benchmark Note\n\n",
  ];
  let bytes = parts[0].length;
  let i = 0;
  while (bytes < targetBytes) {
    const b = block(rand, i);
    parts.push(b);
    bytes += b.length + 1;
    i++;
  }
  return parts.join("\n");
}

/** One or two <mark> spans per line, mirroring a real query's snippets. */
function makeHighlights(line: string): Highlight[] {
  const spans: Highlight[] = [];
  const push = (start: number, end: number) => {
    if (start < end && end <= line.length) spans.push({ start, end });
  };
  let from = 0;
  while (true) {
    const i = line.toLowerCase().indexOf("performance", from);
    if (i === -1) break;
    push(i, i + 11);
    from = i + 1;
    if (spans.length >= 2) break;
  }
  const j = line.toLowerCase().indexOf("latency");
  if (j !== -1 && spans.length < 2) push(j, j + 7);
  if (spans.length === 0) push(0, Math.min(8, line.length));
  return spans.sort((a, b) => a.start - b.start);
}

export interface TierSpec {
  name: string;
  files: number;
  matchesPerFile: number;
  bytes: number;
}

export const DEFAULT_TIERS: readonly TierSpec[] = Object.freeze([
  { name: "4KB", files: 20, matchesPerFile: 16, bytes: 4 * 1024 },
  { name: "40KB", files: 20, matchesPerFile: 16, bytes: 40 * 1024 },
  { name: "100KB", files: 20, matchesPerFile: 16, bytes: 100 * 1024 },
]);

const BASE_SEED = 0x9e3779b9;

export function buildResults(
  spec: TierSpec,
): Array<FileMatch & { content: string }> {
  const files: Array<FileMatch & { content: string }> = [];
  for (let f = 0; f < spec.files; f++) {
    const rand = mulberry32(BASE_SEED + f * 17);
    const text = genMarkdown(BASE_SEED + f * 31, spec.bytes);
    const lines = text.split("\n");
    const matches: LineMatch[] = [];
    const step = Math.max(1, Math.floor(lines.length / spec.matchesPerFile));
    for (let m = 0; m < spec.matchesPerFile; m++) {
      const floor = Math.min(lines.length - 1, m * step);
      const li = Math.min(lines.length - 1, floor + Math.floor(rand() * step));
      const line = lines[li];
      const lineNumber = li + 1;
      const ctx = (off: number) => {
        const j = li + off;
        if (j < 0 || j >= lines.length) return [];
        return [{ lineNumber: j + 1, text: lines[j] }];
      };
      matches.push({
        lineNumber,
        text: line,
        highlights: makeHighlights(line),
        contextBefore: ctx(-1),
        contextAfter: ctx(1),
      });
    }
    files.push({
      path: `bench-${String(f).padStart(3, "0")}.md`,
      title: `Benchmark Note ${spec.name} ${f}`,
      leafKind: null,
      score: 1 - f / spec.files,
      matches,
      content: text,
    });
  }
  return files;
}
