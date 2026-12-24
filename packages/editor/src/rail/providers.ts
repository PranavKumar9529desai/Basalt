import type { RailItem, RailProvider } from "./types";

export const headingsRailProvider: RailProvider = {
  id: "headings",
  label: "Headings",
  order: 0,
  defaultVisible: true,
  collect: ({ items }) =>
    items
      .filter((item) => item.kind === "heading")
      .map<RailItem>((item) => ({
        id: `heading:${item.line}`,
        kind: "heading",
        role: "heading",
        label: item.label,
        depth: item.depth,
        anchor: { line: item.line },
      })),
};
