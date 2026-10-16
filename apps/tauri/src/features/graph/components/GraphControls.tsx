import type { FC } from "react";
import { IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Select } from "@workspace/ui/components/ui/select";
import { Slider } from "@workspace/ui/components/ui/slider";
import { Switch } from "@workspace/ui/components/ui/switch";
import {
  AccordionRoot,
  AccordionItem,
  AccordionHeader,
  AccordionTrigger,
  AccordionPanel,
} from "@workspace/ui/components/ui/accordion";
import type { GraphColorGroup, GraphColorMode } from "../types";

const COLOR_MODES: { label: string; value: GraphColorMode }[] = [
  { label: "Single", value: "single" },
  { label: "Tag", value: "tag" },
  { label: "Folder", value: "folder" },
  { label: "Cluster", value: "cluster" },
];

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
    <label className="flex items-center gap-2 py-1.5 text-xs text-[var(--sat-text-primary)]">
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
    <div className="flex items-center gap-2 py-1.5 text-xs text-[var(--sat-text-primary)]">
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

function ColorGroupRow({
  group,
  onChange,
  onRemove,
}: {
  group: GraphColorGroup;
  onChange: (g: GraphColorGroup) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 py-1.5">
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
        className="h-6 flex-1 text-xs"
      />
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onRemove}
        aria-label="Remove group"
      >
        <IconTrash className="size-3" />
      </Button>
    </div>
  );
}

interface GraphControlsProps {
  query: string;
  onQueryChange: (q: string) => void;
  local: boolean;
  onToggleLocal: () => void;
  localDepth: number;
  onLocalDepthChange: (n: number) => void;
  onCenter: () => void;
  onFit: () => void;
  showOrphans: boolean;
  onToggleOrphans: () => void;
  showTags: boolean;
  onToggleTags: () => void;
  showFolders: boolean;
  onToggleFolders: () => void;
  showAttach: boolean;
  onToggleAttach: () => void;
  hideUnresolved: boolean;
  onToggleHideUnresolved: () => void;
  showArrows: boolean;
  onToggleArrows: () => void;
  colorMode: GraphColorMode;
  onColorModeChange: (m: GraphColorMode) => void;
  colorGroups: GraphColorGroup[];
  onColorGroupsChange: (g: GraphColorGroup[]) => void;
  localForelinks: boolean;
  onToggleForelinks: () => void;
  localBacklinks: boolean;
  onToggleBacklinks: () => void;
  localInterlinks: boolean;
  onToggleInterlinks: () => void;
  nodeSizeMult: number;
  onNodeSizeMultChange: (v: number) => void;
  lineSizeMult: number;
  onLineSizeMultChange: (v: number) => void;
  textFadeMult: number;
  onTextFadeMultChange: (v: number) => void;
  repelStrength: number;
  onRepelStrengthChange: (v: number) => void;
  linkDistance: number;
  onLinkDistanceChange: (v: number) => void;
  linkStrength: number;
  onLinkStrengthChange: (v: number) => void;
  centerStrength: number;
  onCenterStrengthChange: (v: number) => void;
  onClose: () => void;
}

// Graph settings inspector: collapsible accordion sections for Filters,
// Scope, Display, and Color. Pure presentational — state lives in the leaf.
export const GraphControls: FC<GraphControlsProps> = ({
  query,
  onQueryChange,
  local,
  onToggleLocal,
  localDepth,
  onLocalDepthChange,
  onCenter,
  onFit,
  showOrphans,
  onToggleOrphans,
  showTags,
  onToggleTags,
  showFolders,
  onToggleFolders,
  showAttach,
  onToggleAttach,
  hideUnresolved,
  onToggleHideUnresolved,
  showArrows,
  onToggleArrows,
  colorMode,
  onColorModeChange,
  colorGroups,
  onColorGroupsChange,
  localForelinks,
  onToggleForelinks,
  localBacklinks,
  onToggleBacklinks,
  localInterlinks,
  onToggleInterlinks,
  nodeSizeMult,
  onNodeSizeMultChange,
  lineSizeMult,
  onLineSizeMultChange,
  textFadeMult,
  onTextFadeMultChange,
  repelStrength,
  onRepelStrengthChange,
  linkDistance,
  onLinkDistanceChange,
  linkStrength,
  onLinkStrengthChange,
  centerStrength,
  onCenterStrengthChange,
  onClose,
}) => {
  const addGroup = () => {
    onColorGroupsChange([
      ...colorGroups,
      { id: crypto.randomUUID(), query: "", color: "#888888" },
    ]);
  };

  return (
    <div className="absolute top-3 right-3 z-40 w-60 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/95 backdrop-blur-sm shadow-[var(--sat-shadow-md)]">
      <div className="flex items-center justify-between border-b border-[var(--sat-layout-border)] px-3 py-2">
        <span className="text-xs font-semibold text-[var(--sat-text-primary)]">
          Graph Settings
        </span>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
          <IconX className="size-3.5" />
        </Button>
      </div>

      <AccordionRoot defaultValue={["filters", "display"]}>
        {/* ── Filters ── */}
        <AccordionItem value="filters">
          <AccordionHeader>
            <AccordionTrigger>Filters</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <Input
              placeholder="Search notes…"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              className="mb-2 h-7 text-xs"
            />
            <ToggleRow label="Show orphans" checked={showOrphans} onChange={onToggleOrphans} />
            <ToggleRow label="Show tags" checked={showTags} onChange={onToggleTags} />
            <ToggleRow label="Show folders" checked={showFolders} onChange={onToggleFolders} />
            <ToggleRow label="Show attachments" checked={showAttach} onChange={onToggleAttach} />
            <ToggleRow label="Hide unresolved" checked={hideUnresolved} onChange={onToggleHideUnresolved} />
          </AccordionPanel>
        </AccordionItem>

        {/* ── Scope ── */}
        <AccordionItem value="scope">
          <AccordionHeader>
            <AccordionTrigger>Scope</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <ToggleRow label="Local graph" checked={local} onChange={onToggleLocal} />
            {local && (
              <>
                <div className="mt-1 flex items-center gap-2 text-xs text-[var(--sat-text-primary)]">
                  <span className="shrink-0">Depth</span>
                  <Slider.Root
                    min={1}
                    max={5}
                    value={localDepth}
                    onValueChange={(v) => onLocalDepthChange(typeof v === "number" ? v : (v[0] ?? 1))}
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
                <div className="mt-2 border-t border-[var(--sat-layout-border)] pt-2">
                  <ToggleRow label="Forelinks" checked={localForelinks} onChange={onToggleForelinks} />
                  <ToggleRow label="Backlinks" checked={localBacklinks} onChange={onToggleBacklinks} />
                  <ToggleRow label="Interlinks" checked={localInterlinks} onChange={onToggleInterlinks} />
                </div>
              </>
            )}
            <div className="mt-2 flex gap-1.5">
              <Button variant="outline" size="xs" onClick={onCenter} className="flex-1">
                Center
              </Button>
              <Button variant="outline" size="xs" onClick={onFit} className="flex-1">
                Fit
              </Button>
            </div>
          </AccordionPanel>
        </AccordionItem>

        {/* ── Display ── */}
        <AccordionItem value="display">
          <AccordionHeader>
            <AccordionTrigger>Display</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <ToggleRow label="Show arrows" checked={showArrows} onChange={onToggleArrows} />
            <SliderRow
              label="Node size"
              value={nodeSizeMult}
              min={0.25}
              max={4}
              step={0.25}
              onChange={onNodeSizeMultChange}
              format={(v) => `${v.toFixed(2)}×`}
            />
            <SliderRow
              label="Line size"
              value={lineSizeMult}
              min={0.25}
              max={4}
              step={0.25}
              onChange={onLineSizeMultChange}
              format={(v) => `${v.toFixed(2)}×`}
            />
            <SliderRow
              label="Text fade"
              value={textFadeMult}
              min={-2}
              max={4}
              step={0.5}
              onChange={onTextFadeMultChange}
              format={(v) => (v === 0 ? "auto" : v > 0 ? `+${v}` : `${v}`)}
            />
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
              onChange={onCenterStrengthChange}
              format={(v) => v.toFixed(2)}
            />
            <SliderRow
              label="Repel force"
              value={repelStrength}
              min={0}
              max={20}
              step={0.5}
              onChange={onRepelStrengthChange}
              format={(v) => v.toFixed(1)}
            />
            <SliderRow
              label="Link force"
              value={linkStrength}
              min={0}
              max={1}
              step={0.05}
              onChange={onLinkStrengthChange}
              format={(v) => v.toFixed(2)}
            />
            <SliderRow
              label="Link distance"
              value={linkDistance}
              min={30}
              max={500}
              step={10}
              onChange={onLinkDistanceChange}
              format={(v) => `${Math.round(v)}`}
            />
          </AccordionPanel>
        </AccordionItem>

        {/* ── Color ── */}
        <AccordionItem value="color">
          <AccordionHeader>
            <AccordionTrigger>Color</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <Select.Root
              value={colorMode}
              onValueChange={(v) => onColorModeChange(v as GraphColorMode)}
              items={COLOR_MODES}
            >
              <Select.Trigger className="h-7 w-full text-xs">
                <Select.Value />
              </Select.Trigger>
              <Select.Portal>
                <Select.Positioner sideOffset={4} className="z-[60]">
                  <Select.Popup>
                    <Select.List>
                      {COLOR_MODES.map((m) => (
                        <Select.Item key={m.value} value={m.value}>
                          <Select.ItemText>{m.label}</Select.ItemText>
                        </Select.Item>
                      ))}
                    </Select.List>
                  </Select.Popup>
                </Select.Positioner>
              </Select.Portal>
            </Select.Root>
            <div className="mt-2 border-t border-[var(--sat-layout-border)] pt-1">
              {colorGroups.map((g) => (
                <ColorGroupRow
                  key={g.id}
                  group={g}
                  onChange={(updated) =>
                    onColorGroupsChange(
                      colorGroups.map((x) => (x.id === g.id ? updated : x)),
                    )
                  }
                  onRemove={() =>
                    onColorGroupsChange(colorGroups.filter((x) => x.id !== g.id))
                  }
                />
              ))}
              <Button
                variant="ghost"
                size="xs"
                onClick={addGroup}
                className="mt-1 w-full text-xs"
              >
                <IconPlus className="mr-1 size-3" />
                Add color group
              </Button>
            </div>
          </AccordionPanel>
        </AccordionItem>
      </AccordionRoot>
    </div>
  );
};
