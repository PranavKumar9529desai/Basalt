import type { GraphMapScene } from "../types";
import { mapAreaLinks, mapAreaProvenance } from "../lib/mapScene";

export interface MapAreaCardProps {
  x: number;
  y: number;
  areaIndex: number;
  scene: GraphMapScene;
}

/** Hover popover for a Map overview area (provenance, counts, tags, links). */
export function MapAreaCard({ x, y, areaIndex, scene }: MapAreaCardProps) {
  const area = scene.areas[areaIndex];
  if (!area) return null;
  const links = mapAreaLinks(scene, areaIndex);
  return (
    <div
      style={{
        position: "absolute",
        left: x + 12,
        top: y + 44,
        maxWidth: 280,
        padding: "6px 8px",
        background: "var(--sat-surface-1)",
        color: "var(--sat-text-primary)",
        fontSize: "var(--sat-type-compact)",
        borderRadius: 6,
        pointerEvents: "none",
        zIndex: 5,
      }}
    >
      <div style={{ fontWeight: 600 }}>{area.label}</div>
      <div style={{ opacity: 0.75 }}>
        {mapAreaProvenance(area.provenance)} · {area.memberCount} notes
      </div>
      {area.topTags.length > 0 && (
        <div style={{ opacity: 0.85, marginTop: 4 }}>
          Top tags: {area.topTags.join(", ")}
        </div>
      )}
      {links.length > 0 && (
        <div style={{ opacity: 0.85, marginTop: 4 }}>
          Links:{" "}
          {links
            .slice(0, 4)
            .map((l) => `${l.otherLabel} (${l.weight})`)
            .join(", ")}
        </div>
      )}
    </div>
  );
}
