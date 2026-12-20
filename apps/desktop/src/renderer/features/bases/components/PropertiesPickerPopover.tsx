import { useState } from "react";
import { Icon, resolveIconName } from "@workspace/ui/components/icons";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import {
  catalogPickerOptions,
  formatPropertyLabel,
  propertyDescriptor,
} from "../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../types";

export interface PropertiesPickerPopoverProps {
  result: BaseResult | null;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  onNotice: (message: string) => void;
}

const SUMMARY_AGGREGATES = [
  "",
  "Empty",
  "Filled",
  "Unique",
  "Sum",
  "Average",
  "Min",
  "Max",
  "Median",
  "Range",
  "Stddev",
  "Earliest",
  "Latest",
  "Checked",
  "Unchecked",
] as const;

export function PropertiesPickerPopover({
  result,
  patch,
  onNotice,
}: PropertiesPickerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "config" | "formula">("list");
  const [configPropId, setConfigPropId] = useState<string>("");
  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [displayNameSeed, setDisplayNameSeed] = useState("");
  const [formulaExprDraft, setFormulaExprDraft] = useState("");
  const [newFormulaName, setNewFormulaName] = useState("");
  const [newFormulaExpr, setNewFormulaExpr] = useState("");

  // The resolved columns are the in-view order (absent persisted order has
  // already been resolved to the row source's defaults by the backend).
  const order = result?.columns.map((column) => column.id) ?? ["file.name"];

  const run = (change: ExtendedBaseConfigPatch) => {
    void patch(change).catch((err: unknown) => onNotice(String(err)));
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setMode("list");
    }
  };

  const openPropertyConfig = (propId: string) => {
    setConfigPropId(propId);
    // Seed from the current label (custom display name when one is set);
    // blur writes only when the draft actually changed from this seed.
    const seeded = propertyDescriptor(result, propId)?.label ?? "";
    setDisplayNameSeed(seeded);
    setDisplayNameDraft(seeded);
    const formulaKey = propId.startsWith("formula.")
      ? propId.slice("formula.".length)
      : "";
    setFormulaExprDraft(
      formulaKey ? (result?.formulas?.[formulaKey] ?? "") : "",
    );
    setMode("config");
  };

  const toggleProperty = (id: string, nextSelected: boolean) => {
    const nextOrder = nextSelected
      ? order.includes(id)
        ? order
        : [...order, id]
      : order.filter((entry) => entry !== id);
    run({ order: nextOrder });
  };

  const createProperty = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!order.includes(trimmed)) {
      run({ order: [...order, trimmed] });
    }
  };

  const commitFormula = () => {
    const name = newFormulaName.trim();
    const expr = newFormulaExpr.trim();
    if (!name || !expr) return;
    const formulaId = `formula.${name}`;
    const nextOrder = order.includes(formulaId) ? order : [...order, formulaId];
    run({ formulas: { [name]: expr }, order: nextOrder });
    setNewFormulaName("");
    setNewFormulaExpr("");
    setMode("list");
  };

  const toActiveOption = (id: string) => ({
    id,
    label: formatPropertyLabel(id, result),
    icon: resolveIconName(propertyDescriptor(result, id)?.icon),
    hasSubView: true,
  });

  const activeItems = order.map(toActiveOption);
  // Each property appears exactly once: the In view section owns the
  // selected ones, All properties lists only the rest.
  const options = catalogPickerOptions(result)
    .filter((option) => !order.includes(option.id))
    .map((option) => ({
      ...option,
      hasSubView: true,
    }));

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button type="button" variant="ghost" size="xs">
            <Icon name="sliders-horizontal" size={13} />
            <span>Properties</span>
          </Button>
        }
      />
      <PopoverContent align="end" className="p-0">
        {mode === "list" && (
          <SearchablePicker
            className="py-1.5"
            mode="multi"
            closeOnSelect={false}
            options={options}
            selectedIds={order}
            activeItems={activeItems}
            activeLabel="In view"
            inactiveLabel="All properties"
            searchPlaceholder="Find or create…"
            searchLabel="Find or create property"
            listLabel="Properties"
            onToggle={(opt, nextSelected) =>
              toggleProperty(opt.id, nextSelected)
            }
            onCreate={createProperty}
            createLabel={(q) => `Add property "${q}"`}
            onReorderActive={(nextOrder) => run({ order: [...nextOrder] })}
            onDrillDown={(opt) => openPropertyConfig(opt.id)}
            footerActions={[
              {
                id: "add-formula",
                label: "Add formula",
                icon: "calculator",
                onSelect: () => setMode("formula"),
              },
              {
                id: "hide-all",
                label: "Hide all",
                icon: "close",
                onSelect: () => run({ order: [] }),
              },
            ]}
            onEscape={() => setOpen(false)}
          />
        )}

        {mode === "formula" && (
          <div className="flex w-64 flex-col gap-2 p-2.5">
            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setMode("list")}
              >
                <Icon name="chevron-left" size={14} />
                <span>Add formula</span>
              </Button>
            </div>
            <Input
              aria-label="Formula name"
              placeholder="Formula name"
              value={newFormulaName}
              onChange={(event) => setNewFormulaName(event.target.value)}
              className="h-7 sat-type-compact"
            />
            <Input
              aria-label="Formula expression"
              placeholder="e.g. rating * 2"
              value={newFormulaExpr}
              onChange={(event) => setNewFormulaExpr(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitFormula();
              }}
              className="h-7 sat-type-compact"
            />
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={!newFormulaName.trim() || !newFormulaExpr.trim()}
              onClick={commitFormula}
            >
              Save formula
            </Button>
          </div>
        )}

        {mode === "config" && (
          <div className="flex w-64 flex-col">
            <div className="flex items-center justify-between border-b border-[var(--sat-layout-border)] px-2.5 py-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setMode("list")}
              >
                <Icon name="chevron-left" size={14} />
                <span className="max-w-44 truncate">
                  {formatPropertyLabel(configPropId, result)}
                </span>
              </Button>
            </div>

            <div className="flex flex-col gap-3 p-2.5">
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor="prop-display-name"
                  className="sat-type-label font-normal text-[var(--sat-text-secondary)]"
                >
                  Display name
                </Label>
                <Input
                  id="prop-display-name"
                  aria-label="Display name"
                  value={displayNameDraft}
                  placeholder={formatPropertyLabel(configPropId, result)}
                  onChange={(event) => setDisplayNameDraft(event.target.value)}
                  onBlur={() => {
                    const next = displayNameDraft.trim();
                    if (next === displayNameSeed.trim()) return;
                    setDisplayNameSeed(next);
                    run({
                      properties: {
                        [configPropId]: {
                          displayName: next || null,
                        },
                      },
                    });
                  }}
                  className="h-7 sat-type-compact"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="sat-type-label text-[var(--sat-text-secondary)]">
                  Summary
                </span>
                <div className="flex flex-wrap gap-1">
                  {SUMMARY_AGGREGATES.map((agg) => (
                    <Button
                      key={agg || "none"}
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        run({
                          summaries: { [configPropId]: agg || null },
                        })
                      }
                    >
                      {agg || "None"}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            {configPropId.startsWith("formula.") && (
              <div className="flex flex-col gap-1 border-t border-[var(--sat-layout-border)] px-2.5 py-2">
                <Label
                  htmlFor="prop-formula-expr"
                  className="sat-type-label font-normal text-[var(--sat-text-secondary)]"
                >
                  Formula expression
                </Label>
                <Input
                  id="prop-formula-expr"
                  aria-label="Formula expression"
                  value={formulaExprDraft}
                  onChange={(event) => setFormulaExprDraft(event.target.value)}
                  className="h-7 sat-type-compact"
                />
                <div className="flex items-center justify-between gap-1">
                  <Button
                    type="button"
                    variant="default"
                    size="xs"
                    onClick={() => {
                      const name = configPropId.slice("formula.".length);
                      if (!formulaExprDraft.trim()) return;
                      run({ formulas: { [name]: formulaExprDraft.trim() } });
                    }}
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="text-[var(--sat-state-danger)]"
                    onClick={() => {
                      const name = configPropId.slice("formula.".length);
                      run({
                        formulas: { [name]: null },
                        order: order.filter((id) => id !== configPropId),
                      });
                      setMode("list");
                    }}
                  >
                    Delete formula
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
