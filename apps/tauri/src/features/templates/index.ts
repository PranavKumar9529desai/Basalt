// lib/commands self-registers at module scope and pulls the editor barrel
// (findActiveMarkdownEditor → CodeMirror); this barrel is entry-resident via
// useCalendar, so registration is deferred — Shell idle-imports it post-paint.
// TemplatePicker is lazy-imported by Overlays from the component path directly.
export {
  DEFAULT_DATE_FORMAT,
  DEFAULT_WEEKLY_FORMAT,
  DEFAULT_MONTHLY_FORMAT,
  DEFAULT_QUARTERLY_FORMAT,
  DEFAULT_YEARLY_FORMAT,
  DEFAULT_TIME_FORMAT,
  formatDate,
} from "./lib/date-format";
export { expandTemplate } from "./lib/expand-template";
export { useTemplatePickerStore } from "./store";
export type { TemplateContext } from "./types";
export type { SplitTemplate } from "./types";
export * from "./periodic";
export { listTemplateNames } from "./lib/templateNames";
export { createTemplatePaletteStep } from "./lib/templatePaletteStep";

