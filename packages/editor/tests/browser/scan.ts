/**
 * Extracts `#repro-result` JSON from a chromium `--dump-dom` snapshot.
 * Usage: bun tests/browser/scan.ts <dom-file>
 */

// Node types are not pulled into the editor package's typecheck; supply just
// what this script touches so it stays a self-contained module.
declare const process: { argv: string[]; exit(code: number): never };

const fs = await import("node:fs");
export {};

const dom = fs.readFileSync(process.argv[2], "utf8");

const start = dom.indexOf('<pre id="repro-result">');
if (start === -1) {
  console.error("NO_RESULT_CAPTURED");
  process.exit(2);
}
const bodyStart = start + '<pre id="repro-result">'.length;
const end = dom.indexOf("</pre>", bodyStart);
if (end === -1) {
  console.error("UNTERMINATED_RESULT");
  process.exit(2);
}

let raw = dom.slice(bodyStart, end);
raw = raw
  .replaceAll("&quot;", '"')
  .replaceAll("&#34;", '"')
  .replaceAll("&#39;", "'")
  .replaceAll("&lt;", "<")
  .replaceAll("&gt;", ">")
  .replaceAll("&amp;", "&");

const parsed = JSON.parse(raw);

for (const [id, r] of Object.entries(parsed) as [
  string,
  Record<string, unknown>,
][]) {
  if (!r || (r.ok !== true && r.error)) {
    console.log(`${id.padEnd(22)} ERROR ${String(r?.error).slice(0, 200)}`);
    continue;
  }
  const before = r.before as Record<string, number> | undefined;
  const after = r.after as Record<string, number> | undefined;
  if (after && before) {
    const dScrollTop = Number(r.dScrollTop);
    const topYD = Math.round(Number(after.blockTopY) - Number(before.blockTopY));
    // Bottom-clamp collapses reflow the fold by design (CM scrolled-to-bottom +
    // browser scrollTop clamp); see repro.ts header. Everything else is a defect
    // only if the block's screen position actually moves.
    const dTopRecord = Number.isFinite(after.blockTopY) && Number.isFinite(before.blockTopY);
    const glued = dTopRecord && Math.abs(topYD) <= 4;
    const verdict = glued
      ? "glued"
      : (id.endsWith("-bottomLast") ? "clamp" : Math.abs(dScrollTop) > 1 ? "JUMP!" : "ok");
    const dRef = r.dRefBelow === null ? "  -" : String(Math.round(Number(r.dRefBelow))).padStart(3);
    console.log(
      `${id.padEnd(22)} ${verdict.padEnd(6)}  dScrollTop=${String(dScrollTop).padStart(7)}  ` +
        `topY=${String(Math.round(Number(before.blockTopY))).padStart(4)}->${String(Math.round(Number(after.blockTopY))).padStart(4)}  ` +
        `dRef=${dRef}  shrink=${String(r.shrink === null ? "-" : Math.round(Number(r.shrink))).padStart(5)}  ` +
        `clamp=${String((before.scrollTop + before.clientHeight) > (before.scrollHeight + 1))}->${String(Boolean(r.clampAfter))}  ` +
        `collapsed=${String(Boolean(r.collapsed))} caretAtStart=${String(Boolean(r.caretAtBlockStart))}`,
    );
    continue;
  }
  const detail = r.detail ?? "";
  console.log(`${id.padEnd(22)} ok${detail ? `  ${String(detail).slice(0, 160)}` : ""}`);
}