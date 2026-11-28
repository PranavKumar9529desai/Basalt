import { frontmatterBounds } from "@workspace/editor/pure";
import type { BaseCellValue } from "../types";

/**
 * Surgical text edit of a note's YAML frontmatter, shared by Bases cell
 * editing and other non-editor surfaces. Like the editor widget, this replaces
 * only the `key:` line (or inserts before the closing fence); anything else in
 * the note is untouched.
 */

interface Block {
  /** Index just past the opening `---` line (the first body line). */
  start: number;
  /** Index at the start of the closing fence line. */
  end: number;
  /** Body lines between the fences, without their line endings. */
  lines: string[];
  /** Line ending of the block, reused for every rewritten line. */
  eol: string;
}

function blockSpan(content: string): Block | null {
  const bounds = frontmatterBounds(content);
  if (!bounds) return null;
  const yaml = content.slice(bounds.openEnd, bounds.closeStart);
  const eol = yaml.includes("\r\n") ? "\r\n" : "\n";
  const lines = yaml.split(eol);
  if (lines[lines.length - 1] === "") lines.pop();
  return { start: bounds.openEnd, end: bounds.closeStart, lines, eol };
}

function findLineIndex(lines: string[], key: string): number {
  const lowerKey = key.toLowerCase();
  return lines.findIndex((line) => line.toLowerCase().startsWith(`${lowerKey}:`));
}

/** Serialize a cell to the YAML value text on the right side of `key: …`; null = delete. */
export function serializeCellValue(value: BaseCellValue | undefined): string | null {
  switch (value?.type) {
    case "text":
      // Writing `key: ""` back would poison the note; clearing the cell
      // deletes the property, like Obsidian.
      return value.value === "" ? null : JSON.stringify(value.value);
    case "number":
      return Number.isFinite(value.value) ? String(value.value) : null;
    case "checkbox":
      return value.value ? "true" : "false";
    case "date":
    case "datetime":
      return JSON.stringify(value.value);
    case "link":
      return JSON.stringify(`[[${value.name}]]`);
    case "list": {
      const items = value.items.map((item) => serializeCellValue(item)).filter((item) => item !== null);
      return items.length > 0 ? `[${items.join(", ")}]` : "[]";
    }
    case "null":
    case "duration":
    case "object":
      return null;
    case undefined:
      return null;
  }
}

/** Upsert one property: replace its line, append when absent, delete on null/""→delete. */
export function upsertFrontmatterProperty(
  content: string,
  key: string,
  value: BaseCellValue,
): string {
  const serialized = serializeCellValue(value);
  if (!serialized) return removeFrontmatterProperty(content, key);
  const block = blockSpan(content);
  if (!block) {
    const bom = content.startsWith("\uFEFF") ? 1 : 0;
    const eol = content.includes("\r\n") ? "\r\n" : "\n";
    return `${content.slice(0, bom)}---${eol}${key}: ${serialized}${eol}---${eol}${content.slice(bom)}`;
  }
  const lines = [...block.lines];
  const index = findLineIndex(lines, key);
  if (index === -1) lines.push(`${key}: ${serialized}`);
  else lines[index] = `${key}: ${serialized}`;
  const body = lines.length > 0 ? `${lines.join(block.eol)}${block.eol}` : "";
  return `${content.slice(0, block.start)}${body}${content.slice(block.end)}`;
}

/** Remove one property's line entirely. */
export function removeFrontmatterProperty(content: string, key: string): string {
  const block = blockSpan(content);
  if (!block) return content;
  const lines = block.lines.filter(
    (line) => !line.toLowerCase().startsWith(`${key.toLowerCase()}:`),
  );
  const body = lines.length > 0 ? `${lines.join(block.eol)}${block.eol}` : "";
  return `${content.slice(0, block.start)}${body}${content.slice(block.end)}`;
}
