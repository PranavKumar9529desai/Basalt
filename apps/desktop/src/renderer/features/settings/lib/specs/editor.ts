import { createSpellcheck } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import type { SettingItemSpec } from "../../types";

/**
 * Editor options specs (ADR-030 §1 (Settings Tab Registry).C / spec §5.3).
 */
export const EDITOR_SPECS: SettingItemSpec[] = [
  {
    key: "defaultViewMode",
    name: "Default view mode for new tabs",
    description: "Choose between live preview editor and reading view.",
    type: "dropdown",
    options: [
      { label: "Live preview", value: "live-preview" },
      { label: "Reading view", value: "reading" },
    ],
    keywords: ["view", "live preview", "reading"],
  },
  {
    key: "readableLineLength",
    name: "Readable line length",
    description: "Center and limit text line width for reading comfort.",
    type: "toggle",
    keywords: ["line", "width", "reading"],
  },
  {
    key: "strictLineBreaks",
    name: "Strict line breaks",
    description:
      "A single line break will not create a new paragraph unless ended with two spaces.",
    type: "toggle",
    keywords: ["markdown", "paragraph", "line break"],
  },
  {
    key: "showLineNumbers",
    name: "Show line numbers",
    description: "Display line numbers in the editor gutter.",
    type: "toggle",
    keywords: ["gutter", "numbers"],
  },
  {
    key: "foldHeading",
    name: "Fold heading",
    description: "Allow collapsing sections underneath Markdown headings.",
    type: "toggle",
    keywords: ["fold", "collapse", "heading"],
  },
  {
    key: "foldIndent",
    name: "Fold indent",
    description: "Allow collapsing indented blocks and lists.",
    type: "toggle",
    keywords: ["fold", "collapse", "indent", "list"],
  },
  {
    key: "autoPairBrackets",
    name: "Auto-pair brackets and quotes",
    description: "Automatically close brackets and markdown formatting pairs.",
    type: "toggle",
    keywords: ["auto pair", "brackets", "quotes"],
  },
  {
    key: "showFloatingToolbar",
    name: "Show floating formatting toolbar",
    description: "Display floating toolbar when selecting text with mouse.",
    type: "toggle",
    keywords: ["toolbar", "formatting", "selection"],
  },
  {
    key: "showInsertPlaceholder",
    name: "Show slash command hint",
    description: "Show \"Press / to insert blocks\" on focused empty lines in Live Preview.",
    type: "toggle",
    keywords: ["placeholder", "slash", "insert", "hint", "empty line"],
  },
  {
    key: "spellcheck",
    name: "Spellcheck",
    description: "Highlight misspelled words in the editor and note title.",
    type: "toggle",
    keywords: ["spell", "spelling", "dictionary"],
  },
  {
    key: "spellcheckLanguages",
    name: "Spellcheck languages",
    description:
      "Languages checked by the built-in spellchecker (defaults to OS locale).",
    type: "spellcheck-languages",
    hidden: () => createSpellcheck(getViewEndpoints()).platform() === "darwin",
    keywords: ["spell", "language", "locale", "dictionary"],
  },
  {
    key: "tabSize",
    name: "Tab indent size",
    description: "Number of spaces per indentation level.",
    type: "dropdown",
    options: [
      { label: "2 spaces", value: "2" },
      { label: "4 spaces", value: "4" },
      { label: "Tab", value: "tab" },
    ],
    keywords: ["indent", "tabs", "spaces"],
  },
  {
    key: "vimMode",
    name: "Vim key bindings",
    description: "Enable modal editing using Vim keybindings.",
    type: "toggle",
    keywords: ["vim", "modal", "vi"],
  },
  {
    key: "lintTrailingWhitespace",
    name: "Lint: trim trailing whitespace",
    description:
      "Strip trailing spaces and tabs on save. Lines ending in two or more spaces (hard line breaks) are preserved.",
    type: "toggle",
    keywords: ["lint", "trailing", "whitespace", "save"],
  },
  {
    key: "lintCollapseBlankLines",
    name: "Lint: collapse blank lines",
    description:
      "Collapse runs of blank lines to a single blank on save. Fenced code blocks are preserved byte-exact.",
    type: "toggle",
    keywords: ["lint", "blank", "lines", "spacing", "save"],
  },
  {
    key: "lintHeadingSpacing",
    name: "Lint: blank lines around headings",
    description:
      "Ensure one blank line before and after Markdown headings on save.",
    type: "toggle",
    keywords: ["lint", "heading", "spacing", "save"],
  },
  {
    key: "lintListMarkers",
    name: "Lint: normalize list markers",
    description: "Convert asterisk and plus bullets to dashes on save.",
    type: "toggle",
    keywords: ["lint", "list", "bullet", "marker", "save"],
  },
  {
    key: "lintYamlSort",
    name: "Lint: sort frontmatter keys",
    description:
      "Sort top-level YAML frontmatter keys alphabetically on save, preserving multi-line values.",
    type: "toggle",
    keywords: ["lint", "frontmatter", "yaml", "sort", "save"],
  },
];
