import { Button } from "@workspace/ui/components/ui/button";
import {
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionPanel,
} from "@workspace/ui/components/ui/accordion";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
import type { GraphMapLens, GraphMapScene } from "../types";

export interface GraphMapSectionProps {
  visible: boolean;
  mapLens: GraphMapLens | null;
  mapInfo?: GraphMapScene | null;
  onLensChange: (lens: GraphMapLens) => void;
  onResetLayout?: () => void;
}

/** Map panel section: lens switcher, summary counts, and Reset layout. */
export function GraphMapSection({
  visible,
  mapLens,
  mapInfo,
  onLensChange,
  onResetLayout,
}: GraphMapSectionProps) {
  return (
    <AccordionItem value="map" hidden={!visible}>
      <AccordionHeader>
        <AccordionTrigger>Map</AccordionTrigger>
      </AccordionHeader>
      <AccordionPanel>
        <div className="flex flex-col gap-1 py-1 sat-type-compact text-[var(--sat-text-primary)]">
          <span>Lens</span>
          <SegmentedControl<GraphMapLens>
            name="graph-map-lens"
            aria-label="Map lens"
            size="sm"
            value={mapInfo?.lens ?? mapLens ?? "folders"}
            onValueChange={onLensChange}
            className="w-full"
          >
            <SegmentedControlItem value="folders" className="flex-1">
              Folders
            </SegmentedControlItem>
            <SegmentedControlItem value="tags" className="flex-1">
              Tags
            </SegmentedControlItem>
            <SegmentedControlItem value="communities" className="flex-1">
              Communities
            </SegmentedControlItem>
          </SegmentedControl>
        </div>
        <div className="flex flex-col gap-0.5 border-t border-[var(--sat-layout-border)] py-1.5 sat-type-compact text-[var(--sat-text-muted)]">
          <span>Visible notes: {mapInfo?.visibleNotes ?? 0}</span>
          <span>Areas: {mapInfo?.areas.length ?? 0}</span>
          <span>Area links: {mapInfo?.edgeWeights.length ?? 0}</span>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => onResetLayout?.()}
          className="mt-1 w-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-compact hover:bg-[var(--sat-surface-3)]/80"
        >
          Reset layout
        </Button>
      </AccordionPanel>
    </AccordionItem>
  );
}
