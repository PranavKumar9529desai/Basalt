import type { CommandGlyphElement } from "./glyphs";
import type { IconFrame } from "./geometry";

/** One SVG child part; `text` is an optional `<text>` content node. */
export type CustomSvgPart =
  | CommandGlyphElement
  | readonly [
      string,
      Readonly<Record<string, string>>,
      string,
    ];

const INPUT_CLEAR_DISC =
  "M6 12C9.31371 12 12 9.31371 12 6C12 2.68629 9.31371 0 6 0C2.68629 0 0 2.68629 0 6C0 9.31371 2.68629 12 6 12ZM3.8705 3.09766L6.00003 5.22718L8.12955 3.09766L8.9024 3.8705L6.77287 6.00003L8.9024 8.12955L8.12955 8.9024L6.00003 6.77287L3.8705 8.9024L3.09766 8.12955L5.22718 6.00003L3.09766 3.8705L3.8705 3.09766Z";

const DOCUMENT_OUTLINE: readonly CustomSvgPart[] = [
  ["path", { d: "M14 3v4a1 1 0 0 0 1 1h4" }],
  [
    "path",
    {
      d: "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2",
    },
  ],
];

/** Custom glyphs that are not part of the shared geometric tables. */
export const STATIC_CUSTOM_ICONS = Object.freeze({
  "close-tab": [
    ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
    ["path", { d: "M9 4v4" }],
    ["path", { d: "M15 4v4" }],
    ["path", { d: "m9 12 6 6" }],
    ["path", { d: "m15 12-6 6" }],
  ],
  "close-pane": [
    ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
    ["path", { d: "M11 4v16" }],
    ["path", { d: "m14 10 4 4" }],
    ["path", { d: "m18 10-4 4" }],
  ],
  markdown: [
    ["path", { d: "M4 6v12" }],
    ["path", { d: "M4 12l4 4 4-4" }],
    ["path", { d: "M14 6v12" }],
    ["path", { d: "M14 12l3 3 3-3" }],
  ],
  "file-pdf": [
    ...DOCUMENT_OUTLINE,
    ["path", { d: "M8 18v-5" }],
    ["path", { d: "M8 13h2.2a2.5 2.5 0 0 1 0 5H8" }],
    ["path", { d: "M12.5 18v-5" }],
    ["path", { d: "M12.5 13H14a2.5 2.5 0 0 1 0 5h-1.5" }],
    ["path", { d: "M16.5 18v-5h2.5" }],
    ["path", { d: "M16.5 15.8h2" }],
  ],
  "file-word": [
    ...DOCUMENT_OUTLINE,
    ["path", { d: "M7.5 13.5l1.8 5 2.2-4.5 2.2 4.5 1.8-5" }],
  ],
  presentation: [
    ["rect", { x: "3", y: "4", width: "18", height: "12", rx: "2" }],
    ["path", { d: "M12 16v2" }],
    ["path", { d: "M7 21l5-5 5 5" }],
    ["path", { d: "M9.8 18.8h4.4" }],
  ],
  "table-off": [
    ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
    ["path", { d: "M3 10h18" }],
    ["path", { d: "M9 4v16" }],
    ["path", { d: "m4 20 16-16" }],
  ],
  "folder-filled": [
    [
      "path",
      {
        d: "M2 6.5A2.5 2.5 0 0 1 4.5 4h3.6c.5 0 1 .2 1.4.6L11 6h8.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5z",
      },
    ],
  ],
  "input-clear": [
    [
      "path",
      {
        d: INPUT_CLEAR_DISC,
        "fill-rule": "evenodd",
        "clip-rule": "evenodd",
      },
    ],
  ],
  "app-update": [
    ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "4" }],
    ["path", { d: "M12 16V8" }],
    ["path", { d: "m8 12 4-4 4 4" }],
  ],
  excalidraw: [
    // Crossed broad nib/stylus (/) with hole and pencil (\) tip/butt matching the Obsidian New drawing icon.
    // Slightly reduced fill-opacity optically balances the solid silhouette against 2px outline neighbors.
    [
      "path",
      {
        "fill-rule": "evenodd",
        "clip-rule": "evenodd",
        "fill-opacity": "0.78",
        d: "M21.4 3.2 20.3 8.9c-.1.4-.3.8-.6 1.1L7.8 21.4a.9.9 0 0 1-1.25 0l-3.6-3.4a.9.9 0 0 1 0-1.3L14.5 5.1c.3-.3.7-.5 1.1-.6l5.2-1.8a.5.5 0 0 1 .6.5ZM17.2 8.1a1.55 1.55 0 1 0-2.18-2.2 1.55 1.55 0 0 0 2.18 2.2Z",
      },
    ],
    // Pencil upper-left pointed tip (with clean gap before crossing the foreground nib).
    [
      "path",
      {
        "fill-opacity": "0.78",
        d: "M3.2 3.2 8.4 4.4c.3.1.6.25.8.5l2.2 2.2a.7.7 0 0 1 0 1l-3.1 3.1a.7.7 0 0 1-1 0L5 9a1.8 1.8 0 0 1-.5-.9L3.2 3.2Z",
      },
    ],
    // Pencil lower-right end cap (clean gap after the foreground nib).
    [
      "path",
      {
        "fill-opacity": "0.78",
        d: "m17.1 13.7 3.6 3.6a.9.9 0 0 1 0 1.25l-2.3 2.3a.9.9 0 0 1-1.25 0l-3.6-3.6a.7.7 0 0 1 0-1l2.55-2.55a.7.7 0 0 1 1 0Z",
      },
    ],
  ],
} as const satisfies Record<string, readonly CustomSvgPart[]>);

/** Frame overrides for custom icons that are not 24x24 outline glyphs. */
export const CUSTOM_ICON_FRAMES: Readonly<Record<string, Partial<IconFrame>>> = {
  "folder-filled": {
    fill: "currentColor",
    stroke: null,
  },
  "input-clear": {
    viewBox: "0 0 12 12",
    fill: "currentColor",
    stroke: null,
  },
  excalidraw: {
    fill: "currentColor",
    stroke: null,
  },
};

/** Names that reuse a shared glyph instead of carrying their own geometry. */
export const CUSTOM_ICON_ALIASES = {
  "close-others": "copy-x",
  "close-right": "panel-right-close",
  "split-view": "between-vertical-start",
  "split-right": "panel-right",
  "split-down": "panels-top-bottom",
  "quick-open": "file-search",
} as const;

export type StaticCustomIconName = keyof typeof STATIC_CUSTOM_ICONS;
export type CustomIconAliasName = keyof typeof CUSTOM_ICON_ALIASES;
export type TabNumberIconName =
  | "tab-1"
  | "tab-2"
  | "tab-3"
  | "tab-4"
  | "tab-5"
  | "tab-6"
  | "tab-7"
  | "tab-8"
  | "tab-9";
export type CustomIconName =
  | StaticCustomIconName
  | CustomIconAliasName
  | TabNumberIconName;

function tabNumberParts(number: number): readonly CustomSvgPart[] {
  return [
    ["rect", { x: "3", y: "4", width: "18", height: "16", rx: "2" }],
    ["path", { d: "M8 4v4" }],
    ["path", { d: "M16 4v4" }],
    [
      "text",
      {
        x: "12",
        y: "16.5",
        "text-anchor": "middle",
        fill: "currentColor",
        stroke: "none",
        "font-size": "10",
        "font-weight": "600",
        "font-family": "var(--sat-font-sans)",
      },
      String(number),
    ],
  ];
}

export function customIconParts(
  name: string,
): readonly CustomSvgPart[] | undefined {
  if (name in STATIC_CUSTOM_ICONS) {
    return STATIC_CUSTOM_ICONS[name as StaticCustomIconName];
  }
  const tab = /^tab-([1-9])$/.exec(name);
  return tab ? tabNumberParts(Number(tab[1])) : undefined;
}
