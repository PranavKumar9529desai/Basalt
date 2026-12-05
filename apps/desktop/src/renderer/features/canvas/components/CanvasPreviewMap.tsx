import type { PreviewAlign } from "@workspace/views";
import type { CanvasPreviewMap } from "../lib/preview-map";

export interface CanvasPreviewMapProps {
  map: CanvasPreviewMap;
  align?: PreviewAlign;
}

/**
 * The fitted render of a canvas document's own geometry. Presentational only:
 * it performs no arithmetic on positions — every coordinate, colour role and
 * stroke weight arrives pre-computed from `buildCanvasPreviewMap`.
 */
export function CanvasPreviewMap({ map, align = "center" }: CanvasPreviewMapProps) {
  return (
    <div className="h-full w-full overflow-hidden rounded bg-[var(--sat-surface-1)]">
      <svg
        viewBox={`${map.viewBox.x} ${map.viewBox.y} ${map.viewBox.width} ${map.viewBox.height}`}
        preserveAspectRatio={align === "top" ? "xMidYMin meet" : "xMidYMid meet"}
        className="h-full w-full"
      >
          <title>{`Canvas map: ${map.cards} ${
            map.cards === 1 ? "card" : "cards"
          }, ${map.connections} ${
            map.connections === 1 ? "connection" : "connections"
          }`}</title>
          <defs>
            {map.markers.map((marker) => (
              <marker
                key={marker.id}
                id={marker.id}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="4"
                markerHeight="4"
                markerUnits="strokeWidth"
                orient="auto"
              >
                <path
                  d="M0,0 L10,5 L0,10 z"
                  style={{ fill: marker.color }}
                />
              </marker>
            ))}
          </defs>
          {map.rects.map((rect) => (
            <rect
              key={rect.key}
              x={rect.x}
              y={rect.y}
              width={rect.width}
              height={rect.height}
              rx={rect.rx}
              style={{
                fill: rect.fill,
                fillOpacity: rect.fillOpacity,
                stroke: rect.stroke,
                strokeWidth: rect.strokeWidth,
                strokeDasharray: rect.dash,
              }}
            />
          ))}
          {map.paths.map((path) => (
            <path
              key={path.key}
              d={path.d}
              markerEnd={
                path.markerId ? `url(#${path.markerId})` : undefined
              }
              style={{
                fill: "none",
                stroke: path.stroke,
                strokeWidth: path.strokeWidth,
              }}
            />
          ))}
          {map.labels.map((label) => (
            <text
              key={label.key}
              x={label.x}
              y={label.y}
              fontSize={label.fontSize}
              style={{ fill: label.fill }}
            >
              {label.text}
            </text>
          ))}
          {map.focusRect && (
            <rect
              x={map.focusRect.x}
              y={map.focusRect.y}
              width={map.focusRect.width}
              height={map.focusRect.height}
              rx={map.focusRect.rx}
              style={{
                fill: "none",
                stroke: map.focusRect.stroke,
                strokeWidth: map.focusRect.strokeWidth,
              }}
            />
          )}
        </svg>
    </div>
  );
}
