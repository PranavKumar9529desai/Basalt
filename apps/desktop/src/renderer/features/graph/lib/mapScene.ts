import type { GraphMapArea, GraphMapScene } from "../types";
import type { ThemeColors } from "./themeColors";

/** Area labels include their membership count, e.g. `projects · 42`. */
export function buildMapDisplayPaths(areas: GraphMapArea[]): string[] {
  return areas.map(
    (area) =>
      `${area.label} · ${area.memberCount}${area.provenance === 3 ? " · derived" : ""}`,
  );
}

/** Semantic lens colours use the theme's series palette in stable order. */
export function buildMapColors(
  count: number,
  colors: ThemeColors,
): Float32Array {
  const out = new Float32Array(count * 3);
  const series = colors.series.length > 0 ? colors.series : [colors.note];
  for (let i = 0; i < count; i++) {
    const c = series[i % series.length] ?? colors.note;
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  return out;
}

export interface MapAreaLinkInfo {
  otherIndex: number;
  otherLabel: string;
  weight: number;
}

/** Aggregate backbone links incident to one area, heaviest first. */
export function mapAreaLinks(
  scene: GraphMapScene,
  areaIndex: number,
): MapAreaLinkInfo[] {
  const links: MapAreaLinkInfo[] = [];
  const count = scene.edges.length / 2;
  for (let e = 0; e < count; e++) {
    const u = scene.edges[e * 2];
    const v = scene.edges[e * 2 + 1];
    if (u === undefined || v === undefined) continue;
    if (u !== areaIndex && v !== areaIndex) continue;
    const other = u === areaIndex ? v : u;
    const area = scene.areas[other];
    if (!area) continue;
    links.push({
      otherIndex: other,
      otherLabel: area.label,
      weight: scene.edgeWeights[e] ?? 0,
    });
  }
  links.sort(
    (a, b) => b.weight - a.weight || a.otherIndex - b.otherIndex,
  );
  return links;
}

export function mapAreaProvenance(provenance: number): string {
  switch (provenance) {
    case 0:
      return "Folder";
    case 1:
      return "Root notes";
    case 2:
      return "Rolled-up aggregate";
    case 3:
      return "Derived";
    case 4:
      return "Tag";
    case 5:
      return "Untagged";
    default:
      return "Area";
  }
}
