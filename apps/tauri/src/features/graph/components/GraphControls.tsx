import type { FC } from "react";
import { IconX } from "@tabler/icons-react";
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
import type { GraphColorMode } from "../types";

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
    <label className="flex items-center gap-2 py-1 text-xs text-[var(--sat-text-primary)]">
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
  showFolders: boolean;
  onToggleFolders: () => void;
  showAttach: boolean;
  onToggleAttach: () => void;
  colorMode: GraphColorMode;
  onColorModeChange: (m: GraphColorMode) => void;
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
  showFolders,
  onToggleFolders,
  showAttach,
  onToggleAttach,
  colorMode,
  onColorModeChange,
  onClose,
}) => {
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
            <ToggleRow label="Show folders" checked={showFolders} onChange={onToggleFolders} />
            <ToggleRow label="Show attachments" checked={showAttach} onChange={onToggleAttach} />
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
              <div className="mt-1 flex items-center gap-2 text-xs text-[var(--sat-text-primary)]">
                <span className="shrink-0">Depth</span>
                <Slider.Root
                  min={1}
                  max={5}
                  value={[localDepth]}
                  onValueChange={(v) => onLocalDepthChange(v[0] ?? 1)}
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

        {/* ── Color ── */}
        <AccordionItem value="color">
          <AccordionHeader>
            <AccordionTrigger>Color</AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel>
            <Select.Root
              value={colorMode}
              onValueChange={(v) => onColorModeChange(v as GraphColorMode)}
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
          </AccordionPanel>
        </AccordionItem>
      </AccordionRoot>
    </div>
  );
};
