import type { DocViewNode, OverlayRect } from "@workspace/editor/lens";
import { Button } from "@workspace/ui/components/ui/button";

interface Props {
  nodes: readonly DocViewNode[];
  truncated: boolean;
  rects: readonly OverlayRect[];
  onMeasure: () => void;
}

/** Tile tree + a scaled map of the boxes CM measured.
 *
 *  The map is drawn from `coordsAtPos`, which forces a layout read, so it is
 *  refreshed by an explicit button instead of on a timer: a debug panel that
 *  reads layout every 400ms would be measuring its own interference. */
export function EditorLensStructure({ nodes, truncated, rects, onMeasure }: Props) {
  return (
    <section className="flex flex-col gap-2">
      <header className="flex items-center justify-between">
        <h3 className="sat-type-compact text-[var(--sat-text-secondary)]">
          rendered tiles ({nodes.length}
          {truncated ? "+" : ""})
        </h3>
        <Button variant="outline" size="xs" onClick={onMeasure}>
          Refresh layout
        </Button>
      </header>

      {rects.length > 0 && (
        <div className="relative h-28 w-full overflow-hidden rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]">
          {rects.map((rect, index) => (
            <div
              key={`${rect.kind}-${rect.from}-${index}`}
              title={`${rect.kind} ${rect.from}–${rect.to}`}
              className="absolute border border-[var(--sat-accent-primary)]"
              style={{
                left: `${rect.left}px`,
                top: `${rect.top}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
              }}
            />
          ))}
        </div>
      )}

      <div className="max-h-64 overflow-auto rounded border border-[var(--sat-layout-border)]">
        <table className="w-full text-left sat-type-compact">
          <thead className="sticky top-0 bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)]">
            <tr>
              <th className="px-2 py-1">tile</th>
              <th className="px-2 py-1">range</th>
              <th className="px-2 py-1">dom</th>
              <th className="px-2 py-1">widget</th>
            </tr>
          </thead>
          <tbody className="text-[var(--sat-text-secondary)]">
            {nodes.slice(0, 120).map((node, index) => (
              <tr
                key={`${node.kind}-${node.from}-${index}`}
                className="border-t border-[var(--sat-layout-border)]"
              >
                <td className="px-2 py-0.5">{node.kind}</td>
                <td className="px-2 py-0.5">
                  {node.from}–{node.to}
                </td>
                <td className="px-2 py-0.5">
                  {node.tag}
                  {node.className ? `.${node.className.split(" ")[0]}` : ""}
                </td>
                <td className="px-2 py-0.5">{node.widget ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
