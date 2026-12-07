import { useState } from "react";
import { Icon, type IconName } from "@workspace/ui/components/icons";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import {
  BUILTIN_FILE_PROPERTIES,
  collectAvailableProperties,
  formatPropertyLabel,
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

function iconForProperty(id: string, result: BaseResult | null): IconName | undefined {
  if (id.startsWith("formula.")) return "calculator";
  const kind =
    result?.property_kinds[id] ??
    BUILTIN_FILE_PROPERTIES.find((b) => b.id === id)?.kind;
  switch (kind) {
    case "number":
      return "math";
    case "date":
      return "calendar";
    case "bool":
      return "checkbox";
    case "link":
      return "link";
    case "list":
      return "list";
    default:
      return undefined;
  }
}

export function PropertiesPickerPopover({
  result,
  patch,
  onNotice,
}: PropertiesPickerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "config" | "formula">("list");
  const [configPropId, setConfigPropId] = useState<string>("");
  const [displayNameDraft, setDisplayNameDraft] = useState("");
  const [formulaExprDraft, setFormulaExprDraft] = useState("");
  const [newFormulaName, setNewFormulaName] = useState("");
  const [newFormulaExpr, setNewFormulaExpr] = useState("");

  const order = result?.view_state.order ?? ["file.name"];
  const availableProps = collectAvailableProperties(result);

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
    setDisplayNameDraft(result?.properties?.[propId]?.displayName ?? "");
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

  const toOption = (id: string) => ({
    id,
    label: formatPropertyLabel(id, result),
    icon: iconForProperty(id, result),
    hasSubView: true,
  });

  const activeItems = order.map(toOption);
  const options = availableProps.map(toOption);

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
      <PopoverContent align="end" className="p-1.5">
        {mode === "list" && (
          <SearchablePicker
            mode="multi"
            closeOnSelect={false}
            options={options}
            selectedIds={order}
            activeItems={activeItems}
            activeLabel="In view"
            inactiveLabel="All properties"
            searchPlaceholder="Find or create…"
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
          <div className="flex flex-col gap-2 p-1">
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
          <div className="flex flex-col gap-2 p-1">
            <div className="flex items-center justify-between border-b border-[var(--sat-layout-border)] pb-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setMode("list")}
              >
                <Icon name="chevron-left" size={14} />
                <span className="max-w-44 truncate">{configPropId}</span>
              </Button>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="prop-display-name"
                className="sat-type-label text-[var(--sat-text-secondary)]"
              >
                Display name
              </label>
              <Input
                id="prop-display-name"
                aria-label="Display name"
                value={displayNameDraft}
                placeholder={formatPropertyLabel(configPropId, result)}
                onChange={(event) => setDisplayNameDraft(event.target.value)}
                onBlur={() =>
                  run({
                    properties: {
                      [configPropId]: {
                        displayName: displayNameDraft.trim() || null,
                      },
                    },
                  })
                }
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

            {configPropId.startsWith("formula.") && (
              <div className="flex flex-col gap-1 border-t border-[var(--sat-layout-border)] pt-1.5">
                <label
                  htmlFor="prop-formula-expr"
                  className="sat-type-label text-[var(--sat-text-secondary)]"
                >
                  Formula expression
                </label>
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
