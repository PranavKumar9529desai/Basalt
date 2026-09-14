/**
 * Pure paste-format helpers — MIME sniffing and flavor resolution — split
 * from the CM6 extension wiring so they stay unit-testable and reusable
 * (e.g. the host's Paste-As command).
 */
import type { PasteRichChoice } from "../types";

/** `file://` entries from a uri-list, decoded to a filename each. */
export function extractFileUris(
  data: DataTransfer,
): Array<{ uri: string; filename: string }> {
  const raw = data.getData("text/uri-list");
  if (!raw) return [];
  const out: Array<{ uri: string; filename: string }> = [];
  for (const line of raw.split("\n")) {
    const uri = line.trim();
    if (!uri || uri.startsWith("#") || !uri.startsWith("file://")) continue;
    const decoded = decodeURIComponent(uri.replace(/^file:\/\//, ""));
    const filename = decoded.split(/[\\/]/).pop() || "file";
    out.push({ uri, filename });
  }
  return out;
}

/** Broad URI scheme test — http(s), mailto, ftp, etc. */
export function looksLikeUri(text: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
}

export interface RichPasteChoices {
  /** Flavor the active paste mode prefers. */
  lead: PasteRichChoice;
  /** The alternative the Paste-As picker offers. */
  alternative: PasteRichChoice;
  /** True when both flavors exist, are non-empty, and differ. */
  ambiguous: boolean;
}

/**
 * Decide how a rich paste resolves given the Mode setting. "Smart" and
 * "Keep formatting" lead with the converted Markdown; "Plain text" leads
 * with the plain clipboard text. Non-ambiguous richer content (no usable
 * plain counterpart) always goes rich, whatever the mode — otherwise
 * plain-paste would silent-delete the selection with an empty insert.
 */
export function buildRichPasteChoices(
  md: string,
  plain: string,
  mode: "smart" | "keep-formatting" | "plain-text",
): RichPasteChoices {
  const wantsRich = mode !== "plain-text";
  const plainTrim = plain.trim();
  const mdTrim = md.trim();
  const hasRich = mdTrim.length > 0;
  const hasPlain = plainTrim.length > 0;
  const effectiveRich = wantsRich || (!hasPlain && hasRich);
  const lead: PasteRichChoice = effectiveRich
    ? "keep-formatting"
    : "plain-text";
  const alternative: PasteRichChoice = effectiveRich
    ? "plain-text"
    : "keep-formatting";
  const ambiguous = hasRich && hasPlain && plainTrim !== mdTrim;
  return { lead, alternative, ambiguous };
}
