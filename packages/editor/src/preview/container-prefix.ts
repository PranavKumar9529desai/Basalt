import type { Text } from "@codemirror/state";

/**
 * Container projection for block sources.
 *
 * A block's syntax node starts *after* its container markers on the first line
 * (`> | A |`, `> > $$…`, `  ```mermaid` inside a list), but every continuation
 * line still carries them in the document. Parsing the raw slice therefore
 * feeds `> ` into table cells, LaTeX, query bodies, and HTML. This module
 * strips exactly the container prefix — blockquote depth plus list indentation
 * — and can re-apply it when a widget writes the block back:
 *
 *   text     `| A |\n> | 1 |`        (raw span, as stored)
 *   content  `| A |\n| 1 |`          (projected, as parsed)
 *   write(content) → the raw span again
 *
 * Only the prefix is structural. A `>` that belongs to the content survives:
 * stripping stops after the blockquote depth, never after "all `>` characters".
 */

/**
 * Continuation prefix in front of every line after a block's first one.
 * `"> ".repeat(depth)` plus the indentation the node sits at.
 */
export interface ContainerPrefix {
  readonly depth: number;
  readonly indent: string;
  /** Literal prefix, e.g. `"> > "`; empty outside a container. */
  readonly text: string;
}

const NO_PREFIX: ContainerPrefix = { depth: 0, indent: "", text: "" };

/**
 * Derive the prefix from the node's first line: everything between the line
 * start and the node start (`doc.sliceString(line.from, node.from)`).
 *
 * The raw tail must be markers plus whitespace. A block that starts after real
 * content on its line (a list marker, prose, an inline embed) has no reliable
 * continuation prefix, so it projects to nothing rather than guessing.
 */
export function containerPrefixAt(
  doc: Text,
  nodeFrom: number,
): ContainerPrefix {
  const line = doc.lineAt(nodeFrom);
  if (nodeFrom <= line.from) return NO_PREFIX;
  return containerPrefix(doc.sliceString(line.from, nodeFrom));
}

/** Parse the first-line prefix text (see `containerPrefixAt`). */
export function containerPrefix(raw: string): ContainerPrefix {
  if (!raw) return NO_PREFIX;
  let index = 0;
  let depth = 0;
  while (index < raw.length) {
    let cursor = index;
    while (raw[cursor] === " " || raw[cursor] === "\t") cursor += 1;
    if (raw[cursor] !== ">") break;
    cursor += 1;
    if (raw[cursor] === " ") cursor += 1;
    index = cursor;
    depth += 1;
  }
  const rest = raw.slice(index);
  if (!/^[ \t]*$/.test(rest)) return NO_PREFIX;
  return {
    depth,
    indent: rest,
    text: depth > 0 ? "> ".repeat(depth) + rest : rest,
  };
}

/** Remove the container prefix from one line. Content `>` past the depth stays. */
export function projectLine(prefix: string, line: string): string {
  if (!prefix) return line;
  return line.slice(strippedLength(prefix, line));
}

/** How many leading characters `projectLine` removes. */
export function strippedLength(prefix: string, line: string): number {
  if (!prefix || !line) return 0;
  if (line.startsWith(prefix)) return prefix.length;
  // Ragged/lazy continuation: strip the markers one at a time and then at most
  // the recorded indentation, so `> > content` projects under `>   ` too.
  let depth = 0;
  let cursor = 0;
  while (prefix.startsWith("> ", cursor)) {
    cursor += 2;
    depth += 1;
  }
  const indent = prefix.length - cursor;
  let index = 0;
  for (let marker = 0; marker < depth; marker += 1) {
    let cursor = index;
    while (line[cursor] === " " || line[cursor] === "\t") cursor += 1;
    if (line[cursor] !== ">") return 0; // lazy continuation: no prefix
    index = cursor + 1;
    if (line[index] === " ") index += 1;
  }
  let spaces = 0;
  while (spaces < indent && (line[index] === " " || line[index] === "\t")) {
    index += 1;
    spaces += 1;
  }
  return index;
}

/**
 * Project a node's raw text: the first line is already prefix-free (the node
 * starts after it); every continuation line is stripped.
 */
export function projectText(prefix: string, text: string): string {
  if (!prefix) return text;
  const newline = text.indexOf("\n");
  if (newline < 0) return text;
  return (
    text.slice(0, newline + 1) +
    text
      .slice(newline + 1)
      .split("\n")
      .map((line) => projectLine(prefix, line))
      .join("\n")
  );
}

/**
 * Re-apply the prefix line by line to projected content, for an edit that
 * replaces the raw span (`node.from`..`node.to`). The first line stays bare
 * because its prefix is outside the span.
 */
export function writeText(prefix: string, content: string): string {
  if (!prefix) return content;
  return content.split("\n").join(`\n${prefix}`);
}
