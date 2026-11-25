import { Table, type MarkdownConfig } from "@lezer/markdown";
import { mathMarkdownExtension } from "./math";
import { calloutHeaderExtension } from "./callouts";
import { yamlFrontmatterExtension } from "./frontmatter";
import { highlightExtension } from "./highlight";
import { setextHeadingGuard } from "./setext-guard";
import { EMBED_MARK, wikiLinkExtension } from "./wiki-links";
import { taskStatusExtension } from "./task-status";
import { footnoteExtension } from "./footnotes";
import { blockIdExtension } from "./block-ids";
import {
  allFencedBlockTags,
  createFencedBlocksExtension,
} from "./fenced-blocks";

/**
 * Basalt Markdown Syntax Registry (ADR-026) — the single source of truth for
 * the editor's Lezer grammar.
 *
 * Every Basalt Markdown syntax declares one manifest: the nodes it addresses
 * in the ONE parser, the custom Lezer `MarkdownConfig`(s) needed to produce
 * them, and fixture documents the coverage test parses and asserts against.
 *
 * Encoding rule: a syntax gets a *custom* grammar node only when the base
 * parser cannot produce a usable node (a parser collision — frontmatter `---`
 * vs `HorizontalRule`, highlight `==` vs `Emphasis`, wikilink `[[` vs `Link`,
 * embed `![[` vs `Image`). Constructs the base parser already addresses
 * correctly (tables, HTML blocks) declare their built-in node names with no
 * grammar. We do not rename built-in nodes.
 *
 * Adding a new Basalt block syntax = one row in `basaltFencedBlockTags` (or a
 * runtime `registerFencedBlockTag` call for plugins) + a widget manifest that
 * matches its typed node. This is the ONE case where a built-in node gets a
 * typed alias.
 *
 * Plugins contribute manifests at runtime via `registerSyntaxManifest` — a
 * manifest with `grammar` (new MarkdownConfigs) and/or `hiddenMarks` — and
 * fence tags via `registerFencedBlockTag`. Both fold into the single grammar
 * on every `createBasaltGrammar()` call (which editors invoke at creation
 * time, so later registrations are picked up without touching the builders).
 * `grammar` on the fenced block languages (dql/tasks/mermaid) is omitted
 * here: their typed nodes come from the tag map, assembled once by
 * `createFencedBlocksExtension(allFencedBlockTags())` inside
 * `createBasaltGrammar()`.
 *
 * `createBasaltGrammar()` folds the manifests into the one `MarkdownConfig[]`
 * used by every `markdown({ extensions })` call in `editor.ts` and the test
 * helper — no more hand-listed extension arrays.
 */
export interface SyntaxPolicies {
  /** Whether native spellcheck runs inside this syntax node. `false` opts out. */
  spellcheck?: boolean;
}

export interface SyntaxManifest {
  /** Stable id, e.g. "wikilink", "frontmatter", "highlight", "table",
   *  "html-block", "dql". */
  id: string;
  /** One-line description — feeds README and fixture-test failure messages. */
  description: string;
  /** Nodes this syntax addresses in the single parser (built-ins allowed). */
  nodeNames: string[];
  /** Custom Lezer `MarkdownConfig`s — only for parser collisions/gaps. */
  grammar?: MarkdownConfig[];
  /** Delimiter nodes live-preview hides ("WikiLinkMark", "EmbedMark", …).
   *  Derived into the shared `HIDE_MARKS` set by preview/mark-hiding.ts. */
  hiddenMarks?: string[];
  /** Node-level editor policies (e.g. `{ spellcheck: false }`). */
  policies?: SyntaxPolicies;
  /** Real document samples; the registry test parses each and asserts every
   *  `nodeNames` entry appears. The mandatory coverage contract. */
  fixtures: string[];
  /** Claims position 0 of a full document (frontmatter fences). Excluded when
   *  the grammar is built for a fragment (table cells, callout bodies) so a
   *  fragment starting with `---` stays a thematic break. */
  documentOnly?: boolean;
}

export const basaltSyntaxManifests: SyntaxManifest[] = [
  {
    id: "wikilink",
    description:
      "[[WikiLink]] and ![[embed]] — custom nodes because the base Link/Image parsers would steal the [[.",
    nodeNames: ["WikiLink", "WikiLinkMark", EMBED_MARK],
    grammar: [wikiLinkExtension],
    hiddenMarks: ["WikiLinkMark", EMBED_MARK],
    policies: { spellcheck: false },
    fixtures: [
      "See [[My Note]] and [[folder/Other|alias]] here.",
      "![[attachments/photo.png]]",
      "![[sound.mp3|100x50]]",
    ],
  },
  {
    id: "footnotes",
    description:
      "Inline footnote references `[^id]`; definitions are line-classed in the preview walk.",
    nodeNames: ["FootnoteRef", "FootnoteMark"],
    grammar: [footnoteExtension],
    hiddenMarks: ["FootnoteMark"],
    policies: { spellcheck: false },
    fixtures: ["A claim.[^1]\n\n[^1]: The source."],
  },
  {
    id: "block-id",
    description:
      "Trailing `^id` block identifiers used by `[[note#^id]]` links.",
    nodeNames: ["BlockId"],
    grammar: [blockIdExtension],
    policies: { spellcheck: false },
    fixtures: ["A referenced paragraph. ^block-1"],
  },
  {
    id: "frontmatter",
    description:
      "YAML frontmatter — custom block node because the base parser reads the opening --- as an HR.",
    nodeNames: ["YAMLFrontMatter"],
    grammar: [yamlFrontmatterExtension],
    policies: { spellcheck: false },
    documentOnly: true,
    fixtures: ["---\ntitle: Hello\ntags: [a, b]\n---\n\nBody text"],
  },
  {
    id: "highlight",
    description:
      "==highlight== — custom inline node because the base Emphasis parser steals the ==; a line of exactly == is never a setext heading underline.",
    nodeNames: ["Highlight", "HighlightMark"],
    grammar: [highlightExtension, setextHeadingGuard],
    hiddenMarks: ["HighlightMark"],
    fixtures: [
      "This is ==important== text",
      "==spans== and ==more==",
      "==not a heading==\n==",
      "==🟡 color\nmulti line text\nmulti line text\n==",
    ],
  },
  {
    id: "callout-header",
    description:
      "Callout header paragraph boundary — the body starts a fresh block, so a GFM table directly under `[!type]` parses.",
    nodeNames: [],
    grammar: [calloutHeaderExtension],
    fixtures: ["> [!note] Title\n> | a | b |\n> |---|---|\n> | 1 | 2 |"],
  },
  {
    id: "table",
    description:
      "GFM tables — declared via the @lezer/markdown Table extension (built-in Table node).",
    nodeNames: ["Table"],
    grammar: [Table],
    fixtures: [
      "| A | B |\n|---|---|\n| 1 | 2 |",
      "| Name | Age |\n|:-----|----:|\n| Ada  | 36  |",
    ],
  },
  {
    id: "html-block",
    description:
      "Raw HTML blocks — the base CommonMark parser already emits HTMLBlock.",
    nodeNames: ["HTMLBlock"],
    fixtures: ["<div>\n<p>hello</p>\n</div>\n\nText"],
  },
  {
    id: "dql",
    description:
      "```dql / ```dataview query blocks — typed DqlQuery node via the tagged-fenced parser (other fence tags ride FencedCode).",
    nodeNames: ["DqlQuery"],
    policies: { spellcheck: false },
    fixtures: ['```dql\nTABLE FROM "docs"\n```'],
  },
  {
    id: "task-status",
    description:
      "Task list statuses — custom block parser re-emitting Task/TaskMarker for the wider Basalt status set ([x], [/], [?], [-]), which the base GFM TaskList parser drops.",
    nodeNames: ["Task", "TaskMarker"],
    grammar: [taskStatusExtension],
    fixtures: ["- [x] done\n- [/] in progress\n- [-] cancelled"],
  },
  {
    id: "math",
    description:
      "Inline $...$ and block $$...$$ LaTeX math — custom Lezer MarkdownConfig producing InlineMath/BlockMath nodes.",
    nodeNames: ["InlineMath", "BlockMath"],
    grammar: [mathMarkdownExtension],
    // InlineMathMark/BlockMathMark = the $ delimiter tokens; live-preview hides them
    hiddenMarks: ["InlineMathMark", "BlockMathMark"],
    policies: { spellcheck: false },
    fixtures: [
      "$E = mc^2$ is inline math",
      "$$\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}$$",
    ],
  },
  {
    id: "tasks",
    description:
      "```tasks / ```task query blocks — typed TasksQuery node via the tagged-fenced parser.",
    nodeNames: ["TasksQuery"],
    policies: { spellcheck: false },
    fixtures: [
      "```tasks\nnot done\ndue before: tomorrow\n```",
      "```task\ndone\nsort by due\n```",
    ],
  },
  {
    id: "mermaid",
    description:
      "```mermaid diagram blocks — typed Mermaid node via the tagged-fenced parser.",
    nodeNames: ["Mermaid"],
    policies: { spellcheck: false },
    fixtures: ["```mermaid\ngraph TD\n  A-->B\n```"],
  },
];

/**
 * Plugin-contributed syntax manifests, registered at runtime via
 * `registerSyntaxManifest`. Folded into the one grammar by
 * `createBasaltGrammar()` and the hidden-mark set by `isSyntaxHiddenMark`.
 * Module-global registry (same pattern as `registerFencedBlockTag`): plugins
 * register at boot, before editors are created.
 * ponytail: global registry, not per-editor facets — fine while registration
 * happens at app boot; per-editor isolation is the upgrade path.
 */
const registeredManifests: SyntaxManifest[] = [];

/** Register (or replace, by id) a plugin syntax manifest. */
export function registerSyntaxManifest(manifest: SyntaxManifest): void {
  const index = registeredManifests.findIndex((m) => m.id === manifest.id);
  if (index >= 0) registeredManifests[index] = manifest;
  else registeredManifests.push(manifest);
}

/** Remove a plugin syntax manifest by id (test cleanup / plugin disable). */
export function unregisterSyntaxManifest(id: string): void {
  const index = registeredManifests.findIndex((m) => m.id === id);
  if (index >= 0) registeredManifests.splice(index, 1);
}

/** Every manifest (built-ins then plugin contributions, in registration order). */
function syntaxManifests(): SyntaxManifest[] {
  return [...basaltSyntaxManifests, ...registeredManifests];
}

/**
 * Fold every manifest's grammar into the ONE grammar list consumed by the
 * editor. Identity-deduped and ordered by manifest declaration so precedence
 * (`before`/`after`) is deterministic and collision-free. The tagged-fence
 * parser for the block languages is appended last, built from the full
 * (built-in + plugin) tag map — its `before: "FencedCode"` precedence is
 * declared per parser, so list position does not affect parsing.
 * Called at editor-creation time, so runtime registrations are picked up.
 */
export interface BasaltGrammarOptions {
  /**
   * "document" (default): every manifest. "fragment": skip `documentOnly`
   * manifests — a fragment can start with `---` without becoming frontmatter
   * (table cells, callout bodies).
   */
  scope?: "document" | "fragment";
}

export function createBasaltGrammar(
  options: BasaltGrammarOptions = {},
): MarkdownConfig[] {
  const seen = new Set<MarkdownConfig>();
  const out: MarkdownConfig[] = [];
  for (const manifest of syntaxManifests()) {
    if (options.scope === "fragment" && manifest.documentOnly) continue;
    for (const grammar of manifest.grammar ?? []) {
      if (seen.has(grammar)) continue;
      seen.add(grammar);
      out.push(grammar);
    }
  }
  out.push(createFencedBlocksExtension(allFencedBlockTags()));
  return out;
}

/** All hidden delimiter marks the manifests declare (built-ins + plugins). */
export function syntaxHiddenMarks(): string[] {
  const marks: string[] = [];
  for (const manifest of syntaxManifests()) {
    marks.push(...(manifest.hiddenMarks ?? []));
  }
  return marks;
}

/** Live mark-hiding membership — `preview/mark-hiding.ts` consults this so
 * plugin manifests' hiddenMarks participate without a module-load snapshot. */
export function isSyntaxHiddenMark(name: string): boolean {
  for (const manifest of syntaxManifests()) {
    if (manifest.hiddenMarks?.includes(name)) return true;
  }
  return false;
}

/** Built-in CommonMark / GFM node types excluded from native spellcheck. */
const BUILTIN_SPELLCHECK_EXCLUDED_NODES = new Set([
  "FencedCode",
  "CodeBlock",
  "InlineCode",
  "URL",
  "Autolink",
  "HTMLBlock",
  "HTMLTag",
  "BasaltTaggedFencedBlock",
]);

/**
 * Resolve whether `nodeName` is opted out of native spellchecking by either
 * the built-in CommonMark exclusion set or any `SyntaxManifest.policies`.
 */
export function isSpellcheckExcludedNode(nodeName: string): boolean {
  for (const manifest of basaltSyntaxManifests) {
    if (
      manifest.policies?.spellcheck !== undefined &&
      manifest.nodeNames.includes(nodeName)
    ) {
      return !manifest.policies.spellcheck;
    }
  }
  for (const manifest of registeredManifests) {
    if (
      manifest.policies?.spellcheck !== undefined &&
      manifest.nodeNames.includes(nodeName)
    ) {
      return !manifest.policies.spellcheck;
    }
  }
  return BUILTIN_SPELLCHECK_EXCLUDED_NODES.has(nodeName);
}
