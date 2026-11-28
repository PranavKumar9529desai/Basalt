/**
 * Built-in block-language descriptors: the one row per Basalt block language.
 *
 * A row owns every derived fact about a language — fence aliases, typed node,
 * widget contribution, theme, hidden marks and spellcheck policy — so the
 * fence map, reserved-tag set, syntax manifest rows and claim predicates are
 * computations over these rows, not parallel tag tables (ADR-026, ADR-049).
 *
 * Syntax-layer data only: no widget implementations and no grammar
 * construction, so the parser, preview and plugin seams can all import it
 * without a cycle.
 */
import type { Extension } from "@codemirror/state";
import type { BlockProbe } from "../block-widgets/contract";
import { DQL_WIDGET_THEME } from "../block-widgets/dql-theme";
import { MERMAID_WIDGET_THEME } from "../block-widgets/mermaid-theme";
import { TASK_WIDGET_THEME } from "../block-widgets/task-query-theme/index";

export interface BlockLanguageDescriptor {
  /** Stable identity of the language, also the id of its widget contribution. */
  readonly id: string;
  /** Every fence info tag owned by this language, canonical tag first. */
  readonly aliases: readonly string[];
  /** Typed node the single tagged-fence parser emits for these aliases. */
  readonly nodeName: string;
  /** Widget and theme that render the typed node in both editor surfaces. */
  readonly widget: {
    readonly id: string;
    readonly theme: Extension;
  };
  /** Delimiter marks live preview hides inside this language. */
  readonly hiddenMarks: readonly string[];
  /** Whether native spellcheck runs inside the typed node. */
  readonly spellcheck: boolean;
  /** Body used for the ADR-026 grammar-coverage fixture of each alias. */
  readonly fixtureBody: string;
}

export const BUILTIN_BLOCK_LANGUAGES: readonly BlockLanguageDescriptor[] = [
  {
    id: "dql",
    aliases: ["dql", "dataview"],
    nodeName: "DqlQuery",
    widget: { id: "dql", theme: DQL_WIDGET_THEME },
    hiddenMarks: [],
    spellcheck: false,
    fixtureBody: 'TABLE FROM "docs"',
  },
  {
    id: "tasks",
    aliases: ["tasks", "task"],
    nodeName: "TasksQuery",
    widget: { id: "tasks", theme: TASK_WIDGET_THEME },
    hiddenMarks: [],
    spellcheck: false,
    fixtureBody: "not done\ndue before: tomorrow",
  },
  {
    id: "mermaid",
    aliases: ["mermaid"],
    nodeName: "Mermaid",
    widget: { id: "mermaid", theme: MERMAID_WIDGET_THEME },
    hiddenMarks: [],
    spellcheck: false,
    fixtureBody: "graph TD\n  A-->B",
  },
];

/** Owner of a normalized fence tag, if it names a built-in block language. */
export function blockLanguageForTag(
  tag: string,
): BlockLanguageDescriptor | undefined {
  const key = tag.trim().toLowerCase();
  return BUILTIN_BLOCK_LANGUAGES.find((row) => row.aliases.includes(key));
}

/** True when `tag` is reserved by a built-in block language. */
export function isBlockLanguageTag(tag: string): boolean {
  return blockLanguageForTag(tag) !== undefined;
}

/** Fence info tag → typed node, derived from every alias of every language. */
export function blockLanguageFenceMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const row of BUILTIN_BLOCK_LANGUAGES) {
    for (const alias of row.aliases) map[alias] = row.nodeName;
  }
  return map;
}

/** Every typed node the derived tagged-fence parser declares. */
export function blockLanguageNodeNames(): string[] {
  return BUILTIN_BLOCK_LANGUAGES.map((row) => row.nodeName);
}

/**
 * Claim predicate for a built-in widget. The widget passes its language id —
 * instead of a tag literal — so renaming an alias cannot leave a stale claim. The
 * `FencedCode` fallback keeps widgets that predate the typed parser claiming
 * the same fence, and ADR-049 arbitration unchanged.
 */
export function claimBlockLanguage(id: string, probe: BlockProbe): boolean {
  if (probe.bodyLength === 0) return false;
  const row = BUILTIN_BLOCK_LANGUAGES.find((language) => language.id === id);
  if (!row) return false;
  return (
    probe.node === row.nodeName ||
    (probe.node === "FencedCode" && row.aliases.includes(probe.info))
  );
}
