// ---------------------------------------------------------------------------
// Callout data tables — type aliases, icons, and color tokens.
//
// Split out of callouts.ts: the presentation logic (widget, handler, theme)
// stays there; this module owns the static lookup tables.
// ---------------------------------------------------------------------------

export const CALLOUT_ALIASES: Record<string, string> = {
  note: "note",
  abstract: "abstract",
  summary: "abstract",
  tldr: "abstract",
  info: "info",
  todo: "todo",
  tip: "tip",
  hint: "tip",
  important: "tip",
  success: "success",
  check: "success",
  done: "success",
  question: "question",
  help: "question",
  faq: "question",
  warning: "warning",
  caution: "warning",
  attention: "warning",
  failure: "failure",
  fail: "failure",
  missing: "failure",
  danger: "danger",
  error: "danger",
  bug: "bug",
  example: "example",
  quote: "quote",
  cite: "quote",
};

export const CALLOUT_ICONS: Record<string, string> = {
  note: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  abstract: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`,
  info: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  todo: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
  tip: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  success: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  question: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  warning: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  failure: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
  danger: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  bug: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2l1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/></svg>`,
  example: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`,
  quote: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 2v7c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 2v7c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/></svg>`,
};

export const CALLOUT_COLORS: Record<
  string,
  { border: string; bg: string; icon: string }
> = {
  note: {
    border: "var(--sat-callout-note-border, var(--sat-state-info))",
    bg: "var(--sat-callout-note-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
    icon: "var(--sat-callout-note-icon, var(--sat-state-info))",
  },
  abstract: {
    border: "var(--sat-callout-abstract-border, var(--sat-state-info))",
    bg: "var(--sat-callout-abstract-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
    icon: "var(--sat-callout-abstract-icon, var(--sat-state-info))",
  },
  info: {
    border: "var(--sat-callout-info-border, var(--sat-state-info))",
    bg: "var(--sat-callout-info-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
    icon: "var(--sat-callout-info-icon, var(--sat-state-info))",
  },
  todo: {
    border: "var(--sat-callout-todo-border, var(--sat-state-info))",
    bg: "var(--sat-callout-todo-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
    icon: "var(--sat-callout-todo-icon, var(--sat-state-info))",
  },
  tip: {
    border: "var(--sat-callout-tip-border, var(--sat-state-info))",
    bg: "var(--sat-callout-tip-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
    icon: "var(--sat-callout-tip-icon, var(--sat-state-info))",
  },
  success: {
    border: "var(--sat-callout-success-border, var(--sat-state-success))",
    bg: "var(--sat-callout-success-bg, color-mix(in oklch, var(--sat-state-success) 10%, transparent))",
    icon: "var(--sat-callout-success-icon, var(--sat-state-success))",
  },
  question: {
    border: "var(--sat-callout-question-border, var(--sat-state-warning))",
    bg: "var(--sat-callout-question-bg, color-mix(in oklch, var(--sat-state-warning) 10%, transparent))",
    icon: "var(--sat-callout-question-icon, var(--sat-state-warning))",
  },
  warning: {
    border: "var(--sat-callout-warning-border, var(--sat-state-warning))",
    bg: "var(--sat-callout-warning-bg, color-mix(in oklch, var(--sat-state-warning) 10%, transparent))",
    icon: "var(--sat-callout-warning-icon, var(--sat-state-warning))",
  },
  failure: {
    border: "var(--sat-callout-failure-border, var(--sat-state-danger))",
    bg: "var(--sat-callout-failure-bg, color-mix(in oklch, var(--sat-state-danger) 10%, transparent))",
    icon: "var(--sat-callout-failure-icon, var(--sat-state-danger))",
  },
  danger: {
    border: "var(--sat-callout-danger-border, var(--sat-state-danger))",
    bg: "var(--sat-callout-danger-bg, color-mix(in oklch, var(--sat-state-danger) 10%, transparent))",
    icon: "var(--sat-callout-danger-icon, var(--sat-state-danger))",
  },
  bug: {
    border: "var(--sat-callout-bug-border, var(--sat-state-danger))",
    bg: "var(--sat-callout-bug-bg, color-mix(in oklch, var(--sat-state-danger) 10%, transparent))",
    icon: "var(--sat-callout-bug-icon, var(--sat-state-danger))",
  },
  example: {
    border:
      "var(--sat-callout-example-border, var(--sat-accent-strong, var(--sat-accent-primary)))",
    bg: "var(--sat-callout-example-bg, color-mix(in oklch, var(--sat-accent-strong, var(--sat-accent-primary)) 10%, transparent))",
    icon: "var(--sat-callout-example-icon, var(--sat-accent-strong, var(--sat-accent-primary)))",
  },
  quote: {
    border: "var(--sat-callout-quote-border, var(--sat-text-muted))",
    bg: "var(--sat-callout-quote-bg, color-mix(in oklch, var(--sat-text-muted) 10%, transparent))",
    icon: "var(--sat-callout-quote-icon, var(--sat-text-muted))",
  },
};
