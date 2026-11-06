//! Minimal CodeMirror token styling mapped to the app's `--sat-editor-*` and
//! `--sat-syntax-*` theme tokens so the preview tracks the editor's prose +
//! code surface.

import { HighlightStyle } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

export const highlightStyle = HighlightStyle.define([
  {
    tag: t.heading1,
    color: "var(--sat-editor-heading1)",
    fontWeight: "var(--sat-editor-h1-weight)",
    fontSize: "var(--sat-editor-h1-size)",
    letterSpacing: "var(--sat-editor-h1-letter-spacing)",
  },
  {
    tag: t.heading2,
    color: "var(--sat-editor-heading2)",
    fontWeight: "var(--sat-editor-h2-weight)",
    fontSize: "var(--sat-editor-h2-size)",
    letterSpacing: "var(--sat-editor-h2-letter-spacing)",
  },
  {
    tag: t.heading3,
    color: "var(--sat-editor-heading3)",
    fontWeight: "var(--sat-editor-h3-weight)",
    fontSize: "var(--sat-editor-h3-size)",
    letterSpacing: "var(--sat-editor-h3-letter-spacing)",
  },
  {
    tag: t.heading4,
    color: "var(--sat-editor-heading4)",
    fontWeight: "var(--sat-editor-h4-weight)",
    fontSize: "var(--sat-editor-h4-size)",
    letterSpacing: "var(--sat-editor-h4-letter-spacing)",
  },
  {
    tag: t.heading5,
    color: "var(--sat-editor-heading5)",
    fontWeight: "var(--sat-editor-h5-weight)",
    fontSize: "var(--sat-editor-h5-size)",
    letterSpacing: "var(--sat-editor-h5-letter-spacing)",
  },
  {
    tag: t.heading6,
    color: "var(--sat-editor-heading6)",
    fontWeight: "var(--sat-editor-h6-weight)",
    fontSize: "var(--sat-editor-h6-size)",
    letterSpacing: "var(--sat-editor-h6-letter-spacing)",
  },
  { tag: t.keyword, color: "var(--sat-syntax-keyword)" },
  { tag: t.string, color: "var(--sat-syntax-string)" },
  { tag: t.comment, color: "var(--sat-syntax-comment)", fontStyle: "italic" },
  { tag: t.number, color: "var(--sat-syntax-number)" },
  { tag: t.link, color: "var(--sat-syntax-link)", textDecoration: "underline" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.monospace, fontFamily: "var(--sat-font-mono, monospace)" },
]);
