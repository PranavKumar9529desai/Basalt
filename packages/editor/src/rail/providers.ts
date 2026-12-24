import type { RailItem, RailProvider } from "./types";

export const headingsRailProvider: RailProvider = {
  id: "headings",
  collect: ({ items }) =>
    items.map<RailItem>((item) => ({
      id: `heading:${item.line}`,
      label: item.label,
      depth: item.depth,
      anchor: { line: item.line },
    })),
};
