import { Icon } from "@workspace/ui/components/icons";
import { useEffect, useState, type FC } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import { Slider } from "@workspace/ui/components/ui/slider";
import { Switch } from "@workspace/ui/components/ui/switch";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
import {
  Accordion,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionPanel,
} from "@workspace/ui/components/ui/accordion";
import type {
  GraphColorGroup,
  GraphLayoutMode,
  GraphMapScene,
} from "../types";
import { readThemeColors } from "../lib/themeColors";
import { useGraphLeafStore } from "../store/graphLeafStore";

function ToggleRow({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <Label className="flex items-center gap-2 py-1.5 sat-type-compact font-normal text-[var(--sat-text-primary)]">
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        className="h-[18px] w-[30px] data-[checked]:bg-[var(--sat-accent-fill)]"
      >
        <Switch.Thumb className="size-3 translate-x-[3px] bg-[var(--sat-text-muted)] transition-transform data-[checked]:translate-x-[15px] data-[checked]:bg-[var(--sat-surface-1)]/90" />
      </Switch.Root>
      <span>{label}</span>
    </Label>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <div className="flex items-center gap-2 py-1.5 sat-type-compact text-[var(--sat-text-primary)]">
      <span className="shrink-0">{label}</span>
      <Slider.Root
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next ?? min)}
        className="flex-1"
      >
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator className="bg-[var(--sat-accent-fill)]" />
            <Slider.Thumb
              aria-label={label}
              className="size-3.5 border-[var(--sat-layout-border)] bg-[var(--sat-text-primary)]/90"
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <span className="w-8 text-right sat-type-compact tabular-nums text-[var(--sat-text-muted)]">
        {format ? format(value) : value}
      </span>
    </div>
  );
}

function nextGroupColor(count: number): string {
  const series = readThemeColors().series;
  const rgb = series[count % series.length] ?? [0.53, 0.53, 0.53];
  const hex = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
}

function ColorGroupRow({
  group,
  index,
  onChange,
  onRemove,
  onReorder,
}: {
  group: GraphColorGroup;
  index: number;
  onChange: (g: GraphColorGroup) => void;
  onRemove: () => void;
  onReorder: (from: number, to: number) => void;
}) {
  return (
    <div
      className="flex items-center gap-1.5 py-1.5"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData("text/plain"));
        if (Number.isInteger(from)) onReorder(from, index);
      }}
    >
      <span
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", String(index));
          e.dataTransfer.effectAllowed = "move";
        }}
        className="cursor-grab text-[var(--sat-text-muted)] active:cursor-grabbing"
      >
        <Icon name="grip-vertical" className="size-3" />
      </span>
      <input
        type="color"
        value={group.color.startsWith("#") ? group.color.slice(0, 7) : "#888888"}
        onChange={(e) => onChange({ ...group, color: e.target.value })}
        className="size-5 shrink-0 cursor-pointer rounded border border-[var(--sat-layout-border)] bg-transparent p-0"
        aria-label={`Color for group ${index + 1}`}
      />
      <Input
        value={group.query}
        aria-label={`Filter for color group ${index + 1}`}
        onChange={(e) => onChange({ ...group, query: e.target.value })}
        placeholder="tag:work  -path:archive"
        className="h-6 flex-1 sat-type-compact"
      />
      <Button
        variant="ghost"
        size="icon-xs"
        data-agent-confirm={
          group.query
            ? `Deletes the color group for "${group.query}"`
            : "Deletes this empty color group"
        }
        onClick={onRemove}
        aria-label={`Remove color group ${index + 1}`}
      >
        <Icon name="trash" className="size-3" />
      </Button>
    </div>
  );
}

// Graph settings inspector: collapsible accordion sections for Filters,
// Groups, Display, and Forces. Pure presentational — state lives in useGraphControlsStore.
export interface GraphControlsProps {
  onAnimate: () => void;
  /** Effective scene mode resolved by the native graph session. */
  effectiveMode?: "classic" | "map";
  mapInfo?: GraphMapScene | null;
  onResetLayout?: () => void;
}

export const GraphControls: FC<GraphControlsProps> = ({
  onAnimate,
  effectiveMode,
  mapInfo,
  onResetLayout,
}) => {
  const query = useGraphLeafStore((s) => s.query);
  const local = useGraphLeafStore((s) => s.local);
  const localDepth = useGraphLeafStore((s) => s.localDepth);
  const showOrphans = useGraphLeafStore((s) => s.showOrphans);
  const showTags = useGraphLeafStore((s) => s.showTags);
  const showAttach = useGraphLeafStore((s) => s.showAttach);
  const hideUnresolved = useGraphLeafStore((s) => s.hideUnresolved);
  const showArrows = useGraphLeafStore((s) => s.showArrows);
  const overviewLandmarks = useGraphLeafStore((s) => s.overviewLandmarks);
  const labelHalo = useGraphLeafStore((s) => s.labelHalo);
  const layoutMode = useGraphLeafStore((s) => s.layoutMode);
  const colorGroups = useGraphLeafStore((s) => s.colorGroups);
  const localForelinks = useGraphLeafStore((s) => s.localForelinks);
  const localBacklinks = useGraphLeafStore((s) => s.localBacklinks);
  const localInterlinks = useGraphLeafStore((s) => s.localInterlinks);
  const nodeSizeMult = useGraphLeafStore((s) => s.nodeSizeMult);
  const lineSizeMult = useGraphLeafStore((s) => s.lineSizeMult);
  const textFadeMult = useGraphLeafStore((s) => s.textFadeMult);
  const repelStrength = useGraphLeafStore((s) => s.repelStrength);
  const linkDistance = useGraphLeafStore((s) => s.linkDistance);
  const linkStrength = useGraphLeafStore((s) => s.linkStrength);
  const centerStrength = useGraphLeafStore((s) => s.centerStrength);

  const setQuery = useGraphLeafStore((s) => s.setQuery);
  const setLocalDepth = useGraphLeafStore((s) => s.setLocalDepth);
  const setShowOrphans = useGraphLeafStore((s) => s.setShowOrphans);
  const setShowTags = useGraphLeafStore((s) => s.setShowTags);
  const setShowAttach = useGraphLeafStore((s) => s.setShowAttach);
  const setHideUnresolved = useGraphLeafStore((s) => s.setHideUnresolved);
  const setShowArrows = useGraphLeafStore((s) => s.setShowArrows);
  const setOverviewLandmarks = useGraphLeafStore((s) => s.setOverviewLandmarks);
  const setLabelHalo = useGraphLeafStore((s) => s.setLabelHalo);
  const setLayoutMode = useGraphLeafStore((s) => s.setLayoutMode);
  const setColorGroups = useGraphLeafStore((s) => s.setColorGroups);
  const setLocalForelinks = useGraphLeafStore((s) => s.setLocalForelinks);
  const setLocalBacklinks = useGraphLeafStore((s) => s.setLocalBacklinks);
  const setLocalInterlinks = useGraphLeafStore((s) => s.setLocalInterlinks);
  const setNodeSizeMult = useGraphLeafStore((s) => s.setNodeSizeMult);
  const setLineSizeMult = useGraphLeafStore((s) => s.setLineSizeMult);
  const setTextFadeMult = useGraphLeafStore((s) => s.setTextFadeMult);
  const setRepelStrength = useGraphLeafStore((s) => s.setRepelStrength);
  const setLinkDistance = useGraphLeafStore((s) => s.setLinkDistance);
  const setLinkStrength = useGraphLeafStore((s) => s.setLinkStrength);
  const setCenterStrength = useGraphLeafStore((s) => s.setCenterStrength);
  const showMap =
    (effectiveMode ?? (layoutMode === "map" ? "map" : "classic")) === "map";
  const [openSections, setOpenSections] = useState<string[]>(() =>
    showMap ? ["filters", "map"] : ["filters", "display"],
  );
  useEffect(() => {
    setOpenSections(showMap ? ["filters", "map"] : ["filters", "display"]);
  }, [showMap]);
  const moveGroup = (from: number, to: number) => {
    if (from === to || from < 0 || from >= colorGroups.length) return;
    const next = [...colorGroups];
    const moved = next[from];
    if (!moved) return;
    next.splice(from, 1);
    next.splice(to, 0, moved);
    setColorGroups(next);
  };
  return (
    <div className="absolute top-12 right-3 z-40 w-60 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/95 backdrop-blur-sm shadow-[var(--sat-shadow-md)]">
      <div className="flex flex-col gap-1 border-b border-[var(--sat-layout-border)] p-2 sat-type-compact text-[var(--sat-text-primary)]">
        <span>Layout</span>
        <SegmentedControl<GraphLayoutMode>
          name="graph-layout-mode"
          aria-label="Layout mode"
          size="sm"
          value={layoutMode}
          onValueChange={setLayoutMode}
          className="w-full"
        >
          <SegmentedControlItem value="auto" className="flex-1">Auto</SegmentedControlItem>
          <SegmentedControlItem value="classic" className="flex-1">Classic</SegmentedControlItem>
          <SegmentedControlItem value="map" className="flex-1">Map</SegmentedControlItem>
        </SegmentedControl>
      </div>
      <Accordion value={openSections} onValueChange={setOpenSections}>
        {/* ── Filters ── */}
        <AccordionItem value="filters">
          <AccordionHeader>
            <AccordionTrigger>Filters</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <Input
              aria-label="Search files"
              placeholder="Search files…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="mb-2 h-7 sat-type-compact"
            />
            <ToggleRow label="Tags" checked={showTags} onChange={() => setShowTags(!showTags)} />
            <ToggleRow label="Attachments" checked={showAttach} onChange={() => setShowAttach(!showAttach)} />
            <ToggleRow
              label="Existing files only"
              checked={!hideUnresolved}
              onChange={() => setHideUnresolved(!hideUnresolved)}
            />
            <ToggleRow label="Orphans" checked={showOrphans} onChange={() => setShowOrphans(!showOrphans)} />
            {local && (
              <div className="mt-2 border-t border-[var(--sat-layout-border)] pt-2">
                <div className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-primary)]">
                  <span className="shrink-0">Depth</span>
                  <Slider.Root
                    min={1}
                    max={5}
                    value={[localDepth]}
                    onValueChange={([next]) => setLocalDepth(next ?? 1)}
                    className="flex-1"
                  >
                    <Slider.Control>
                      <Slider.Track>
                        <Slider.Indicator className="bg-[var(--sat-accent-fill)]" />
                        <Slider.Thumb
                          aria-label="Depth"
                          className="size-3.5 border-[var(--sat-layout-border)] bg-[var(--sat-text-primary)]/90"
                        />
                      </Slider.Track>
                    </Slider.Control>
                  </Slider.Root>
                  <span className="w-6 text-right tabular-nums">{localDepth}</span>
                </div>
                <ToggleRow label="Forelinks" checked={localForelinks} onChange={() => setLocalForelinks(!localForelinks)} />
                <ToggleRow label="Backlinks" checked={localBacklinks} onChange={() => setLocalBacklinks(!localBacklinks)} />
                <ToggleRow label="Neighbor links" checked={localInterlinks} onChange={() => setLocalInterlinks(!localInterlinks)} />
              </div>
            )}
          </AccordionPanel>
        </AccordionItem>

        {/* ── Groups ── */}
        <AccordionItem value="groups">
          <AccordionHeader>
            <AccordionTrigger>Groups</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            {colorGroups.map((g, index) => (
              <ColorGroupRow
                key={g.id}
                group={g}
                index={index}
                onChange={(updated) =>
                  setColorGroups(
                    colorGroups.map((x) => (x.id === g.id ? updated : x)),
                  )
                }
                onRemove={() =>
                  setColorGroups(colorGroups.filter((x) => x.id !== g.id))
                }
                onReorder={moveGroup}
              />
            ))}
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                setColorGroups([
                  ...colorGroups,
                  {
                    id: crypto.randomUUID(),
                    query: "",
                    color: nextGroupColor(colorGroups.length),
                  },
                ])
              }
              className="mt-1 w-full sat-type-compact"
            >
              <Icon name="plus" className="mr-1 size-3" />
              Add color group
            </Button>
          </AccordionPanel>
        </AccordionItem>

        {/* ── Display ── */}
        <AccordionItem value="display">
          <AccordionHeader>
            <AccordionTrigger>Display</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            {!showMap && (
              <ToggleRow label="Arrows" checked={showArrows} onChange={() => setShowArrows(!showArrows)} />
            )}
            {!showMap && (
              <ToggleRow
                label="Overview landmarks"
                checked={overviewLandmarks}
                onChange={() => setOverviewLandmarks(!overviewLandmarks)}
              />
            )}
            <ToggleRow
              label="Label halo"
              checked={labelHalo}
              onChange={() => setLabelHalo(!labelHalo)}
            />
            {!showMap && (
              <SliderRow
                label="Text fade threshold"
                value={textFadeMult}
                min={-3}
                max={3}
                step={0.1}
                onChange={setTextFadeMult}
                format={(v) => v.toFixed(2)}
              />
            )}
            <SliderRow
              label="Node size"
              value={nodeSizeMult}
              min={0.1}
              max={5}
              step={0.1}
              onChange={setNodeSizeMult}
              format={(v) => v.toFixed(2)}
            />
            <SliderRow
              label="Link thickness"
              value={lineSizeMult}
              min={0.1}
              max={5}
              step={0.1}
              onChange={setLineSizeMult}
              format={(v) => v.toFixed(2)}
            />
            {!local && !showMap && (
              <Button
                variant="secondary"
                size="xs"
                onClick={onAnimate}
                className="mt-2 w-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] sat-type-compact hover:bg-[var(--sat-surface-3)]/80"
              >
                Animate
              </Button>
            )}
          </AccordionPanel>
        </AccordionItem>

        {/* Map — active while the Map overview is shown */}
        <AccordionItem value="map" hidden={!showMap}>
            <AccordionHeader>
              <AccordionTrigger>Map</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>
              <div className="flex items-center justify-between py-1 sat-type-compact text-[var(--sat-text-primary)]">
                <span>Lens</span>
                <span className="text-[var(--sat-text-muted)]">Folders</span>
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

        {/* Forces — Classic-only */}
          <AccordionItem value="forces" hidden={showMap}>
            <AccordionHeader>
              <AccordionTrigger>Forces</AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel>
              <SliderRow
                label="Center force"
                value={centerStrength}
                min={0}
                max={1}
                step={0.01}
                onChange={setCenterStrength}
                format={(v) => v.toFixed(2)}
              />
              <SliderRow
                label="Repel force"
                value={repelStrength}
                min={0}
                max={20}
                step={0.5}
                onChange={setRepelStrength}
                format={(v) => v.toFixed(1)}
              />
              <SliderRow
                label="Link force"
                value={linkStrength}
                min={0}
                max={1}
                step={0.05}
                onChange={setLinkStrength}
                format={(v) => v.toFixed(2)}
              />
              <SliderRow
                label="Link distance"
                value={linkDistance}
                min={30}
                max={500}
                step={10}
                onChange={setLinkDistance}
                format={(v) => `${Math.round(v)}`}
              />
            </AccordionPanel>
          </AccordionItem>

      </Accordion>
    </div>
  );
};
