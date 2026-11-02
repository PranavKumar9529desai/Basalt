/**
 * TTI instrumentation public surface — mark stamping for app code, plus the
 * report builder and palette entry.
 *
 * Split by role: `marks.ts` (webview stamps + long tasks + Rust key shape),
 * `clock.ts` (webview ↔ process clock bridge), `rows.ts` (every duration),
 * `report.ts` (markdown only).
 */
export { forceLayoutFlush, ttiMark } from "./marks";
export {
  buildTtiReportData,
  ttiBenchSpec,
  writeTtiReport,
  type TtiBootMeta,
} from "./report";
