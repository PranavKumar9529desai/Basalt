/**
 * Templates feature domain types (ADR-046). Expansion context and the
 * frontmatter-split result. Picker/store state lives in picker-store.ts.
 */

export interface TemplateContext {
  /** Resolved note title — the `{{title}}` variable. */
  title: string;
  /** Wall-clock anchor for `{{date}}` / `{{time}}` (local timezone). */
  now: Date;
  /** Override for bare `{{date}}`; defaults to `YYYY-MM-DD` (Obsidian parity). */
  dateFormat?: string;
  /** Override for bare `{{time}}`; defaults to `HH:mm` (Obsidian parity). */
  timeFormat?: string;
}

export interface SplitTemplate {
  /** The leading `---` block including both fences, or null when absent. */
  frontmatter: string | null;
  /** Everything after the frontmatter block (the template body). */
  body: string;
}
