/**
 * Deterministic content-profile generators for editor benchmarks.
 *
 * Four profiles, each built from seeded PRNG (`mulberry32`) and `\n\n`-separated
 * blocks so Lezer keeps adjacent tables and HTML blocks separate:
 *
 * - `heavy-mixed`: realistic power-user note (frontmatter, math, images, tables,
 *   callouts, code, mermaid, dql, wikilinks, tags)
 * - `math-physics-storm`: ~70% dense inline/block math, ~30% headings/prose
 * - `asset-media-heavy`: dense `![img](data:...)` and `![[asset|width]]` embeds
 * - `table-callout-dense`: large tables + nested callouts + fenced code
 *
 * Size tiers: 10KB, 100KB, 500KB, 1MB, 2MB.
 */

export type ContentProfile =
  | "heavy-mixed"
  | "math-physics-storm"
  | "asset-media-heavy"
  | "table-callout-dense";

export const ALL_PROFILES: ContentProfile[] = [
  "heavy-mixed",
  "math-physics-storm",
  "asset-media-heavy",
  "table-callout-dense",
];

/** Normal + large + edge upper bounds. */
export const SIZE_TIERS = [
  10 * 1024,
  100 * 1024,
  500 * 1024,
  1024 * 1024,
  2 * 1024 * 1024,
];

/** Keystroke/warmup counts per tier — edge tiers are smaller to stay finite. */
export function keystrokesForSize(sizeBytes: number): {
  keystrokes: number;
  warmup: number;
} {
  if (sizeBytes >= 1024 * 1024) return { keystrokes: 25, warmup: 5 };
  return { keystrokes: 60, warmup: 8 };
}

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

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

const PROSE_WORDS = [
  "quantum",
  "field",
  "entropy",
  "gradient",
  "tensor",
  "manifold",
  "topology",
  "eigenvalue",
  "spectrum",
  "perturbation",
  "gauge",
  "symmetry",
  "amplitude",
  "propagator",
  "renormalization",
  "observable",
];

function sentence(rand: () => number): string {
  const n = 8 + Math.floor(rand() * 12);
  const words: string[] = [];
  for (let i = 0; i < n; i++)
    words.push(PROSE_WORDS[Math.floor(rand() * PROSE_WORDS.length)]);
  const s = words.join(" ");
  return `${s.charAt(0).toUpperCase() + s.slice(1)}.`;
}

function pick<T>(rand: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rand() * arr.length)];
}

// ---------------------------------------------------------------------------
// Reusable block fragments
// ---------------------------------------------------------------------------

/** Minimal decodable SVG — exercises `media-widget.ts`'s `ABSOLUTE_MEDIA_RE`
 *  and `embed-media` `requestMeasure`. Varying dimensions so layout is real. */
function svgDataUrl(rand: () => number, index: number): string {
  const w = 80 + Math.floor(rand() * 400);
  const h = 60 + Math.floor(rand() * 300);
  const r = Math.floor(rand() * 128);
  const g = Math.floor(rand() * 128);
  const b = Math.floor(rand() * 128);
  return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'><rect fill='rgb(${r},${g},${b})' width='${w}' height='${h}'/><text x='10' y='30' fill='white'>${index}</text></svg>`;
}

function markdownImage(rand: () => number, index: number): string {
  return `![diagram-${index}](${svgDataUrl(rand, index)})`;
}

function wikiEmbed(rand: () => number, index: number): string {
  const kinds = [
    `![[asset-${index}.png|${200 + Math.floor(rand() * 400)}]]`,
    `![[sketch-${index}.excalidraw]]`,
    `![[chart-${index}.svg|${300 + Math.floor(rand() * 300)}]]`,
  ];
  return pick(rand, kinds);
}

function inlineMath(rand: () => number): string {
  const exprs = [
    "$\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}$",
    "$\\oint \\mathbf{B} \\cdot d\\mathbf{l} = \\mu_0 I$",
    "$\\frac{\\partial^2 \\psi}{\\partial t^2} = c^2 \\nabla^2 \\psi$",
    "$e^{i\\pi} + 1 = 0$",
    "$\\sum_{n=0}^{\\infty} \\frac{x^n}{n!}$",
    "$\\langle \\psi | \\hat{H} | \\psi \\rangle$",
    "$\\Gamma(z) = \\int_0^\\infty t^{z-1} e^{-t} dt$",
    "$\\det(A - \\lambda I) = 0$",
  ];
  return pick(rand, exprs);
}

function blockMath(rand: () => number, index: number): string {
  const blocks = [
    `$$\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}$$`,
    `$$\\begin{aligned}\n  \\nabla \\times \\mathbf{E} &= -\\frac{\\partial \\mathbf{B}}{\\partial t} \\\\\n  \\nabla \\times \\mathbf{B} &= \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t}\n\\end{aligned}$$`,
    `$$\\begin{bmatrix}\n  a_{11} & a_{12} & a_{13} \\\\\n  a_{21} & a_{22} & a_{23} \\\\\n  a_{31} & a_{32} & a_{33}\n\\end{bmatrix} \\begin{bmatrix} x_${index} \\\\ y_${index} \\\\ z_${index} \\end{bmatrix} = \\begin{bmatrix} b_1 \\\\ b_2 \\\\ b_3 \\end{bmatrix}$$`,
    `$$\\mathcal{L} = \\frac{1}{2} m \\dot{q}^2 - V(q) \\quad\\Rightarrow\\quad \\frac{d}{dt}\\frac{\\partial \\mathcal{L}}{\\partial \\dot{q}} = \\frac{\\partial \\mathcal{L}}{\\partial q}$$`,
    `$$\\oint_{\\partial \\Sigma} \\mathbf{E} \\cdot d\\mathbf{l} = -\\frac{d}{dt}\\int_\\Sigma \\mathbf{B} \\cdot d\\mathbf{A}$$`,
  ];
  return pick(rand, blocks);
}

function table(rand: () => number, index: number, cols: number, rows: number): string {
  const header = Array.from({ length: cols }, (_, c) => `Col${c}`).join(" | ");
  const sep = Array.from({ length: cols }, () => "---").join(" | ");
  const body: string[] = [];
  for (let r = 0; r < rows; r++) {
    const cells = Array.from({ length: cols }, (_, c) => {
      if (c === 0) return `row-${index}-${r}`;
      if (rand() < 0.3) return inlineMath(rand);
      if (rand() < 0.2) return `[[note-${index}-${r}]]`;
      return sentence(rand).slice(0, 20);
    });
    body.push(cells.join(" | "));
  }
  return `| ${header} |\n| ${sep} |\n${body.map((row) => `| ${row} |`).join("\n")}`;
}

function callout(rand: () => number, index: number): string {
  const types = ["note", "warning", "tip", "important", "caution"];
  const type = pick(rand, types);
  return `> [!${type}] Callout ${index}\n> ${sentence(rand)}\n> ${sentence(rand)}`;
}

function codeBlock(rand: () => number, index: number): string {
  const langs = ["rust", "typescript", "python"];
  const lang = pick(rand, langs);
  const snippets: Record<string, string> = {
    rust: `fn compute_${index}(x: f64) -> f64 {\n    x.powi(2) + 2.0 * x + 1.0\n}`,
    typescript: `function solve${index}(n: number): number {\n  return Array.from({ length: n }, (_, i) => i * i).reduce((a, b) => a + b, 0);\n}`,
    python: `def analyze_${index}(data: list[float]) -> float:\n    return sum(x**2 for x in data) / len(data)`,
  };
  return `\`\`\`${lang}\n${snippets[lang]}\n\`\`\``;
}

// ---------------------------------------------------------------------------
// Profile generators
// ---------------------------------------------------------------------------

function heavyMixedBlock(rand: () => number, index: number): string {
  const kind = index % 13;
  switch (kind) {
    case 0:
      return `## Section ${index} — ${sentence(rand)}`;
    case 1:
      return `${sentence(rand)} ${sentence(rand)} [[linked-note-${index}]] #tag${index} ==highlighted== **bold** *italic*.`;
    case 2:
      return inlineMath(rand) + " " + sentence(rand) + " " + inlineMath(rand);
    case 3:
      return blockMath(rand, index);
    case 4:
      return markdownImage(rand, index);
    case 5:
      return wikiEmbed(rand, index);
    case 6:
      return table(rand, index, 5, 6);
    case 7:
      return callout(rand, index);
    case 8:
      return codeBlock(rand, index);
    case 9:
      return `\`\`\`mermaid\ngraph TD\n  A${index}-->B${index}\n  B${index}-->C${index}\n\`\`\``;
    case 10:
      return `\`\`\`tasks\nnot done\nsort by due\nlimit ${10 + (index % 20)}\n\`\`\``;
    case 11:
      return `\`\`\`dql\nTABLE file.name, file.size FROM #bench${index}\nSORT file.size DESC\n\`\`\``;
    default:
      return `- item ${index}a ${sentence(rand)}\n- item ${index}b [[note-${index}]] ${inlineMath(rand)}\n- [ ] task ${index} ${sentence(rand)}`;
  }
}

function mathPhysicsBlock(rand: () => number, index: number): string {
  // ~70% math, ~30% headings/prose
  if (index % 10 < 7) {
    // Alternate inline-dense and block-math paragraphs
    if (rand() < 0.5) {
      return `${inlineMath(rand)} where ${inlineMath(rand)} and ${inlineMath(rand)} follow from ${inlineMath(rand)}.`;
    }
    return blockMath(rand, index);
  }
  if (rand() < 0.3) return `### §${index} ${sentence(rand)}`;
  return sentence(rand) + " " + sentence(rand);
}

function assetMediaBlock(rand: () => number, index: number): string {
  // Dense images / embeds with short prose in between
  if (index % 3 === 0) return markdownImage(rand, index);
  if (index % 3 === 1) return wikiEmbed(rand, index);
  return sentence(rand);
}

function tableCalloutBlock(rand: () => number, index: number): string {
  const kind = index % 4;
  switch (kind) {
    case 0:
      return table(rand, index, 6, 15);
    case 1:
      return callout(rand, index);
    case 2:
      return codeBlock(rand, index);
    default:
      return `> [!note] Nested ${index}\n> ${callout(rand, index).split("\n").join("\n> ")}`;
  }
}

const FRONTMATTER = `---
title: Benchmark Fixture
type: note
tags:
  - bench
  - perf
aliases:
  - benchmark-fixture
created: 2026-01-01
---`;

/**
 * Generate a deterministic synthetic document for a given profile and target size.
 *
 * Every profile uses seeded PRNG and `\n\n` block separators so Lezer keeps
 * adjacent tables and HTML blocks separate. Documents are reproducible across runs
 * for the same (profile, targetBytes, seed) tuple.
 */
export function generateProfileDoc(
  profile: ContentProfile,
  targetBytes: number,
  seed = 0x9e3779b9,
): string {
  const rand = mulberry32(seed);
  const parts: string[] = [FRONTMATTER + "\n\n# " + profile + " Benchmark\n\n"];
  let bytes = parts[0].length;
  let i = 0;

  const blockFn = {
    "heavy-mixed": heavyMixedBlock,
    "math-physics-storm": mathPhysicsBlock,
    "asset-media-heavy": assetMediaBlock,
    "table-callout-dense": tableCalloutBlock,
  }[profile];

  while (bytes < targetBytes) {
    const b = blockFn(rand, i);
    parts.push(b);
    bytes += b.length + 2; // +2 for \n\n joiner
    i++;
  }

  return parts.join("\n\n");
}
