/**
 * Paste cleaning — strip terminal/UI artifacts from pasted text so notes
 * don't fill with ANSI codes, trailing padding, chrome glyphs, or markdown a
 * terminal renderer flattened (ADR-105).
 *
 * Pure + zero-dependency. Two levels (CONTEXT.md "Paste & clipboard model"):
 * - safe (default, Ctrl/Cmd+V): mechanical artifact stripping only — never
 *   loses meaning, always-on. ANSI codes, trailing padding, UI glyph prefixes,
 *   unicode whitespace, uniform dedent, CR/CRLF normalization.
 * - format (Ctrl/Cmd+Shift+V): additionally reconstructs structure the
 *   terminal drew (quote bars → `>`, line-number gutters → fenced code,
 *   cycled list markers → numbered lists, wrapped prose → paragraphs).
 *   User-invoked, so the heuristic passes may be aggressive.
 *
 * Every transform is a single linear regex over a bounded paste (the OS
 * clipboard caps size), so this sells the "sub-ms paste" budget easily —
 * the reason it stays in TypeScript and never crosses an IPC/WASM seam.
 */
export interface CleanPasteOptions {
  /** Run the terminal→markdown reconstruction pass (format paste). */
  format?: boolean;
}

// ---------- Safe transforms — regexes (no nested quantifiers → ReDoS-safe) ----------

/** Stray C0 controls a terminal can emit (never \n or \t). */
// eslint-disable-next-line no-control-regex -- matching control characters is the job here; they are the bytes being stripped
const C0_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
/** CSI: `ESC [ <params> <final>` (colors, cursor, erase). */
// eslint-disable-next-line no-control-regex -- matching control characters is the job here; they are the bytes being stripped
const CSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;
/** OSC run: `ESC ] <text> BEL|ESC \` (incl. OSC-8 hyperlink wrappers). */
// eslint-disable-next-line no-control-regex -- matching control characters is the job here; they are the bytes being stripped
const OSC = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
/** SGR codes whose leading ESC byte the terminal dropped, e.g. "[0;32m". */
const ORPHANED_SGR = /\[\d+(?:;\d+)*m/g;
/** Line/paragraph separators copied from exotic sources. */
const LINE_SEP = /[\u2028\u2029]/g;
/** NBSP and friends → plain space (search/wrapping behave). */
const NBSP = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g;
/** Zero-width / bidi / BOM / soft hyphen → nothing. */
const ZERO_WIDTH = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
/** Trailing space/tab padding terminals add to fill their width (0x20 bug). */
const TRAILING_WS = /[ \t]+$/gm;
/** Terminal-only glyphs — never wanted in a note: ⏺⏵⎿●○◉◆◇. Matches
 *  space-separated glyph runs ("● ⏺ …") as one prefix. */
const GLYPH_PREFIX =
  /^[\u23fa\u23f5\u23bf\u25cf\u25cb\u25c9\u25c6\u25c7]+(?:[ \t]+[\u23fa\u23f5\u23bf\u25cf\u25cb\u25c9\u25c6\u25c7]+)*[ \t]*/;

// ---------- Format transforms ----------

/** Spinner-verb chrome line, e.g. "✻ Cogitating… (esc to interrupt)". */
const SPINNER_VERB = /^[·✢✳✶✻✽][ \t]+\S[^\n]{0,60}…/;
/** A bare spinner frame, e.g. "· ✢ ✳ ✶ ✻ ✽". */
const SPINNER_FRAME = /^[·✢✳✶✻✽][ \t\u00b7\u2722\u2733\u2736\u273b\u273d]*$/;
/** Read-tool/chrome truncation hints, e.g. "… +47 lines (ctrl+o to expand)". */
const TRUNCATION_HINT = /^…[ \t]*\+?\d+ lines?/;
/** Runs of box-drawing characters that are pure borders. */
const BORDER_ONLY = /^[─━│┃┌┐└┘├┤┬┴┼╭╮╰╯║═\s]+$/;
/** Blockquote bar the terminal renders for a flattened `>` quote. */
const QUOTE_BAR = /^▎[ \t]*/;
/** Assistant/tool message prefixes: ⏺⏵⎿●○◉◆◇. */
const MESSAGE_PREFIX =
  /^[\u23fa\u23f5\u23bf\u25cf\u25cb\u25c9\u25c6\u25c7]+[ \t]*/;
/** `cat -n` / `nl -ba` gutter: `1\t`, `42│`, `12|`. */
const GUTTER_TAB = /^\s*\d+\t/;
const GUTTER_PIPE = /^\s*\d+\s*[│|]/;
/** List marker the terminal cycled to (`1.` → `a.` → `i.`). */
const LIST_MARKER = /^(\s*)[a-z]{1,5}[.)](\s+)/;
/** Line that "looks like" a markdown block — never reflowed. */
const BLOCK_START = /^\s*(#{1,6}\s|>\s?|[-*+]\s|\d+[.)]\s|```|~~~|\|)/;

// ---------- Safe pipeline ----------

/** Progress-bar `\r` overwrite: only the last frame per line survives. */
function resolveCarriageReturns(text: string): string {
  // `/[^\n]*\r/` is unanchored, so a line with no `\r` (any normal clipboard)
  // costs O(L^2): measured 612ms on one 32KB line. Nothing to resolve.
  if (!text.includes("\r")) return text;
  return text.replace(/\r\n/g, "\n").replace(/[^\n]*\r/g, "");
}

/** Strip a uniform leading prefix shared by every non-blank line (UI padding). */
function dedentLines(lines: string[]): void {
  const colWidth = (prefix: string): number => {
    let n = 0;
    for (const c of prefix) n += c === "\t" ? 4 : 1;
    return n;
  };
  let min = Infinity;
  for (const l of lines) {
    if (!l.trim()) continue;
    min = Math.min(min, colWidth(/^[ \t]*/.exec(l)![0]));
    if (min === 0) return;
  }
  if (!Number.isFinite(min)) return;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    let cols = 0;
    let j = 0;
    while (j < lines[i].length && cols < min) {
      const c = lines[i][j];
      if (c === " ") {
        cols += 1;
        j += 1;
      } else if (c === "\t") {
        if (cols + 4 > min) break;
        cols += 4;
        j += 1;
      } else break;
    }
    lines[i] = lines[i].slice(j);
  }
}

function stripGlyphPrefixes(lines: string[]): void {
  for (let i = 0; i < lines.length; i++) {
    lines[i] = lines[i].replace(GLYPH_PREFIX, "");
  }
}

// ---------- Format pipeline ----------

/** Split distinct assistant/tool message runs with a blank line. */
function separateMessageRuns(lines: string[]): string[] {
  const out: string[] = [];
  let lastPrefixed = false;
  for (const l of lines) {
    const m = l.match(MESSAGE_PREFIX);
    if (m) {
      if (
        out.length > 0 &&
        out[out.length - 1].trim() !== "" &&
        !lastPrefixed
      ) {
        out.push("");
      }
      out.push(l.slice(m[0].length));
      lastPrefixed = true;
    } else {
      out.push(l);
      lastPrefixed = false;
    }
  }
  return out;
}

function stripGutter(line: string): string {
  return line.replace(/^\s*\d+\s*(?:[│|]|\t)/, "");
}

function isGutterLine(line: string): boolean {
  return (
    line.trim() !== "" && (GUTTER_TAB.test(line) || GUTTER_PIPE.test(line))
  );
}

/** Wrap runs of line-numbered file output (`cat -n`) in a code fence.
 *  ponytail: only tab/pipe gutters — `grep -n` colon gutters eat prose
 *  ("12:30"), add them later behind a stricter pattern if demanded. */
function fenceGutters(lines: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    if (isGutterLine(lines[i])) {
      let j = i;
      while (j < lines.length && isGutterLine(lines[j])) j++;
      if (j - i >= 2) {
        out.push("```");
        for (let k = i; k < j; k++) out.push(stripGutter(lines[k]));
        out.push("```");
        i = j;
        continue;
      }
    }
    out.push(lines[i]);
    i++;
  }
  return out;
}

/** Rebuild terminal-cycled list markers (`a.`/`i.` → `1.`/`2.`) as numbered
 *  lists, numbering sequentially within each run. Numeric markers (`1.`) are
 *  left untouched. */
function normalizeListMarkers(lines: string[]): string[] {
  const out: string[] = [];
  let counter = 0;
  let prevIndent: string | null = null;
  for (const l of lines) {
    const m = l.match(LIST_MARKER);
    if (m) {
      if (prevIndent === null || m[1] !== prevIndent) counter = 0;
      counter += 1;
      out.push(`${m[1]}${counter}.${m[2]}${l.slice(m[0].length)}`);
      prevIndent = m[1];
    } else {
      out.push(l);
      prevIndent = null;
    }
  }
  return out;
}

/** True when `line` reads as prose a terminal wrap could have continued. */
function isProseContinuable(line: string): boolean {
  const t = line.trim();
  if (!t || BLOCK_START.test(line)) return false;
  if (/[.:;)\]}]$/.test(t)) return false;
  return true;
}

/** True when `line` looks like the wrapped tail of a sentence (lowercase start). */
function isProseContinuation(line: string): boolean {
  const t = line.trim();
  if (!t || BLOCK_START.test(line)) return false;
  return /^[a-z0-9(['"“‘]/.test(t);
}

/** ponytail: heuristic reflow — joins lowercase-tail lines while skipping
 *  fences, lists, quotes, headings, tables. Misses (uppercase tail) are safe;
 *  a fused line is caught by a manual newline. */
function reflowProse(lines: string[]): string[] {
  const out: string[] = [];
  let inFence = false;
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith("```") || line.trim().startsWith("~~~")) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (
      i + 1 < lines.length &&
      isProseContinuable(line) &&
      isProseContinuation(lines[i + 1])
    ) {
      let joined = line + " " + lines[i + 1].trimStart();
      i++;
      while (i + 1 < lines.length && isProseContinuation(lines[i + 1])) {
        joined += " " + lines[i + 1].trimStart();
        i++;
      }
      out.push(joined);
      continue;
    }
    out.push(line);
  }
  return out;
}

/** Drop leading/trailing blank lines and collapse runs to a single blank. */
function tidyBlankRuns(lines: string[]): string[] {
  const out: string[] = [];
  let pendingBlank = 0;
  for (const l of lines) {
    if (!l.trim()) {
      pendingBlank++;
      continue;
    }
    if (pendingBlank > 0 && out.length > 0) out.push("");
    pendingBlank = 0;
    out.push(l);
  }
  return out;
}

/**
 * Clean pasted text before it enters a note. `format: true` reconstructs the
 * markdown a terminal flattening destroyed; always strips terminal artifacts.
 */
export function cleanPaste(text: string, opts: CleanPasteOptions = {}): string {
  const { format = false } = opts;
  if (!text) return text;

  const t = resolveCarriageReturns(text)
    .replace(C0_CONTROL, "")
    .replace(CSI, "")
    .replace(OSC, "")
    // eslint-disable-next-line no-control-regex -- stripping the leftover ESC byte is the job
    .replace(/\u001b/g, "")
    .replace(ORPHANED_SGR, "")
    .replace(LINE_SEP, "\n")
    .replace(NBSP, " ")
    .replace(ZERO_WIDTH, "")
    .replace(TRAILING_WS, "");

  let lines = t.split("\n");
  dedentLines(lines);

  if (format) {
    lines = lines.filter(
      (l) =>
        !SPINNER_VERB.test(l) &&
        !SPINNER_FRAME.test(l) &&
        !TRUNCATION_HINT.test(l) &&
        !BORDER_ONLY.test(l),
    );
    lines = lines.map((l) => l.replace(QUOTE_BAR, "> "));
    lines = separateMessageRuns(lines);
    lines = fenceGutters(lines);
    lines = normalizeListMarkers(lines);
    lines = reflowProse(lines);
  } else {
    stripGlyphPrefixes(lines);
  }

  return tidyBlankRuns(lines).join("\n");
}
