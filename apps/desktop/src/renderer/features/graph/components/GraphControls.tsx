import { Icon } from "@workspace/ui/components/icons";
import type { FC } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Slider } from "@workspace/ui/components/ui/slider";
import { Switch } from "@workspace/ui/components/ui/switch";
import {
  AccordionRoot,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionPanel,
} from "@workspace/ui/components/ui/accordion";
import type { GraphColorGroup } from "../types";
import { readThemeColors } from "../lib/themeColors";
import { useGraphControlsStore } from "../store";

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
    <label className="flex items-center gap-2 py-1.5 sat-type-compact text-[var(--sat-text-primary)]">
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        className="h-[18px] w-[30px]"
      >
        <Switch.Thumb className="size-3 translate-x-[3px] bg-[var(--sat-text-muted)] transition-transform data-[checked]:translate-x-[15px] data-[checked]:bg-[var(--sat-text-inverse)]" />
      </Switch.Root>
      <span>{label}</span>
    </label>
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
        value={value}
        onValueChange={(v) => onChange(typeof v === "number" ? v : (v[0] ?? min))}
        className="flex-1"
      >
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
          </Slider.Track>
          <Slider.Thumb />
        </Slider.Control>
      </Slider.Root>
      <span className="w-8 text-right tabular-nums text-[var(--sat-text-muted)]">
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
        aria-label="Drag to reorder"
      >
        <Icon name="grip-vertical" className="size-3" />
      </span>
      <input
        type="color"
        value={group.color.startsWith("#") ? group.color.slice(0, 7) : "#888888"}
        onChange={(e) => onChange({ ...group, color: e.target.value })}
        className="size-5 shrink-0 cursor-pointer rounded border border-[var(--sat-layout-border)] bg-transparent p-0"
        aria-label="Color"
      />
      <Input
        value={group.query}
        onChange={(e) => onChange({ ...group, query: e.target.value })}
        placeholder="tag:work  -path:archive"
        className="h-6 flex-1 sat-type-compact"
      />
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onRemove}
        aria-label="Remove group"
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
}

export const GraphControls: FC<GraphControlsProps> = ({ onAnimate }) => {
  const query = useGraphControlsStore((s) => s.query);
  const local = useGraphControlsStore((s) => s.local);
  const localDepth = useGraphControlsStore((s) => s.localDepth);
  const showOrphans = useGraphControlsStore((s) => s.showOrphans);
  const showTags = useGraphControlsStore((s) => s.showTags);
  const showAttach = useGraphControlsStore((s) => s.showAttach);
  const hideUnresolved = useGraphControlsStore((s) => s.hideUnresolved);
  const showArrows = useGraphControlsStore((s) => s.showArrows);
  const colorGroups = useGraphControlsStore((s) => s.colorGroups);
  const localForelinks = useGraphControlsStore((s) => s.localForelinks);
  const localBacklinks = useGraphControlsStore((s) => s.localBacklinks);
  const localInterlinks = useGraphControlsStore((s) => s.localInterlinks);
  const nodeSizeMult = useGraphControlsStore((s) => s.nodeSizeMult);
  const lineSizeMult = useGraphControlsStore((s) => s.lineSizeMult);
  const textFadeMult = useGraphControlsStore((s) => s.textFadeMult);
  const repelStrength = useGraphControlsStore((s) => s.repelStrength);
  const linkDistance = useGraphControlsStore((s) => s.linkDistance);
  const linkStrength = useGraphControlsStore((s) => s.linkStrength);
  const centerStrength = useGraphControlsStore((s) => s.centerStrength);

  const setQuery = useGraphControlsStore((s) => s.setQuery);
  const setLocalDepth = useGraphControlsStore((s) => s.setLocalDepth);
  const setShowOrphans = useGraphControlsStore((s) => s.setShowOrphans);
  const setShowTags = useGraphControlsStore((s) => s.setShowTags);
  const setShowAttach = useGraphControlsStore((s) => s.setShowAttach);
  const setHideUnresolved = useGraphControlsStore((s) => s.setHideUnresolved);
  const setShowArrows = useGraphControlsStore((s) => s.setShowArrows);
  const setColorGroups = useGraphControlsStore((s) => s.setColorGroups);
  const setLocalForelinks = useGraphControlsStore((s) => s.setLocalForelinks);
  const setLocalBacklinks = useGraphControlsStore((s) => s.setLocalBacklinks);
  const setLocalInterlinks = useGraphControlsStore((s) => s.setLocalInterlinks);
  const setNodeSizeMult = useGraphControlsStore((s) => s.setNodeSizeMult);
  const setLineSizeMult = useGraphControlsStore((s) => s.setLineSizeMult);
  const setTextFadeMult = useGraphControlsStore((s) => s.setTextFadeMult);
  const setRepelStrength = useGraphControlsStore((s) => s.setRepelStrength);
  const setLinkDistance = useGraphControlsStore((s) => s.setLinkDistance);
  const setLinkStrength = useGraphControlsStore((s) => s.setLinkStrength);
  const setCenterStrength = useGraphControlsStore((s) => s.setCenterStrength);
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
      <AccordionRoot defaultValue={["filters", "display"]}>
        {/* ── Filters ── */}
        <AccordionItem value="filters">
          <AccordionHeader>
            <AccordionTrigger>Filters</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <Input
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
                    value={localDepth}
                    onValueChange={(v) => setLocalDepth(typeof v === "number" ? v : (v[0] ?? 1))}
                    className="flex-1"
                  >
                    <Slider.Control>
                      <Slider.Track>
                        <Slider.Indicator />
                      </Slider.Track>
                      <Slider.Thumb />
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
            <ToggleRow label="Arrows" checked={showArrows} onChange={() => setShowArrows(!showArrows)} />
            <SliderRow
              label="Text fade threshold"
              value={textFadeMult}
              min={-3}
              max={3}
              step={0.1}
              onChange={setTextFadeMult}
              format={(v) => v.toFixed(2)}
            />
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
            {!local && (
              <Button
                variant="outline"
                size="xs"
                onClick={onAnimate}
                className="mt-2 w-full sat-type-compact"
              >
                Animate
              </Button>
            )}
          </AccordionPanel>
        </AccordionItem>

        {/* Forces */}
        <AccordionItem value="forces">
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

      </AccordionRoot>
    </div>
  );
};
