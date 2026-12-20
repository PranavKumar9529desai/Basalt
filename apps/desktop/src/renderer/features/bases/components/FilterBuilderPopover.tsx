import { useEffect, useRef, useState } from "react";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import {
  CONJUNCTION_OPTIONS,
  appendFilterNode,
  catalogPickerOptions,
  collectAvailableProperties,
  compileFilterRule,
  formatPropertyLabel,
  hasInvalidFilterExpression,
  operatorsForKind,
  propertyKind,
  parseFilterLeaf,
  parseFilterValue,
  serializeFilterGroup,
  setFilterGroupConjunction,
  updateFilterNode,
  validateFilterExpression,
} from "../lib/table";
import { FilterValueInput } from "./FilterValueInput";
import type {
  BaseResult,
  ExtendedBaseConfigPatch,
  FilterGroupNode,
} from "../types";

export interface FilterBuilderPopoverProps {
  result: BaseResult | null;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  onNotice: (message: string) => void;
}

let localRuleCounter = 0;
function nextLocalId(prefix: string): string {
  localRuleCounter += 1;
  return `${prefix}-ui-${localRuleCounter}`;
}

interface FilterGroupEditorProps {
  group: FilterGroupNode;
  rootGroup: FilterGroupNode;
  isRoot?: boolean;
  availableProps: readonly string[];
  result: BaseResult | null;
  onChange: (nextRoot: FilterGroupNode, debounce: boolean) => void;
  onRemoveGroup?: () => void;
}

function FilterGroupEditor({
  group,
  rootGroup,
  isRoot = false,
  availableProps,
  result,
  onChange,
  onRemoveGroup,
}: FilterGroupEditorProps) {
  const [openPropForId, setOpenPropForId] = useState<string | null>(null);
  const conjunctionLabel =
    CONJUNCTION_OPTIONS.find((opt) => opt.value === group.conjunction)?.label ??
    "All the following are true";

  const addRule = () => {
    const prop = availableProps[0] ?? "file.name";
    const op = operatorsForKind(prop, propertyKind(result, prop))[0]?.id ?? "==";
    onChange(
      appendFilterNode(rootGroup, group.id, {
        id: nextLocalId("rule"),
        kind: "rule",
        property: prop,
        operator: op,
        value: "",
      }),
      false,
    );
  };

  const addSubGroup = () => {
    onChange(
      appendFilterNode(rootGroup, group.id, {
        id: nextLocalId("grp"),
        kind: "group",
        conjunction: "and",
        items: [],
      }),
      false,
    );
  };

  return (
    <div
      className={
        isRoot
          ? "flex flex-col gap-1.5"
          : "flex flex-col gap-1.5 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-2"
      }
    >
      <div className="flex items-center justify-between gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="ghost" size="xs">
                <span>{conjunctionLabel}</span>
                <Icon name="chevron-down" size={12} />
              </Button>
            }
          />
          <DropdownMenuContent align="start">
            {CONJUNCTION_OPTIONS.map((opt) => (
              <DropdownMenuItem
                key={opt.value}
                onClick={() =>
                  onChange(setFilterGroupConjunction(rootGroup, group.id, opt.value), false)
                }
              >
                {opt.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {!isRoot && onRemoveGroup && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Remove filter group"
            onClick={onRemoveGroup}
          >
            <Icon name="close" size={12} />
          </Button>
        )}
      </div>

      {group.items.map((node, nodeIndex) => {
        if (node.kind === "group") {
          return (
            <FilterGroupEditor
              key={node.id}
              group={node}
              rootGroup={rootGroup}
              availableProps={availableProps}
              result={result}
              onChange={onChange}
              onRemoveGroup={() =>
                onChange(updateFilterNode(rootGroup, node.id, () => null), false)
              }
            />
          );
        }

        if (node.kind === "expr") {
          const err = validateFilterExpression(node.expression);
          return (
            <div key={node.id} className="flex flex-col gap-0.5">
              <div className="flex items-center gap-1">
                <Input
                  aria-label={`Filter expression ${nodeIndex + 1}`}
                  value={node.expression}
                  placeholder='status == "done"'
                  onChange={(event) => {
                    const expr = event.target.value;
                    onChange(
                      updateFilterNode(rootGroup, node.id, () => ({ ...node, expression: expr })),
                      true,
                    );
                  }}
                  className="h-7 flex-1 sat-type-compact"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-xs"
                  aria-label={`Switch filter expression ${nodeIndex + 1} to structured rule`}
                  onClick={() =>
                    onChange(updateFilterNode(rootGroup, node.id, () => parseFilterLeaf(node.expression)), false)
                  }
                >
                  <Icon name="code" size={12} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={
                    node.expression.trim()
                      ? `Remove filter expression "${node.expression}"`
                      : `Remove filter expression ${nodeIndex + 1}`
                  }
                  onClick={() => onChange(updateFilterNode(rootGroup, node.id, () => null), false)}
                >
                  <Icon name="close" size={12} />
                </Button>
              </div>
              {err && <span className="sat-type-micro text-[var(--sat-state-danger)]">{err}</span>}
            </div>
          );
        }

        const ops = operatorsForKind(node.property, propertyKind(result, node.property));
        const activeOp = ops.find((op) => op.id === node.operator) ?? ops[0];

        return (
          <div key={node.id} className="flex items-center gap-1">
            <Popover
              open={openPropForId === node.id}
              onOpenChange={(nextOpen) => setOpenPropForId(nextOpen ? node.id : null)}
            >
              <PopoverTrigger
                render={
                  <Button type="button" variant="outline" size="xs" className="max-w-32 truncate">
                    <span className="truncate">{formatPropertyLabel(node.property, result)}</span>
                  </Button>
                }
              />
              <PopoverContent align="start" className="p-0">
                <SearchablePicker
                  className="py-1.5"
                  options={catalogPickerOptions(result)}
                  selectedId={node.property}
                  searchLabel="Filter properties"
                  searchPlaceholder="Property…"
                  listLabel="Filter properties"
                  onSelect={(opt) => {
                    setOpenPropForId(null);
                    const nextOps = operatorsForKind(opt.id, propertyKind(result, opt.id));
                    const nextOp = nextOps.some((o) => o.id === node.operator)
                      ? node.operator
                      : (nextOps[0]?.id ?? "==");
                    onChange(
                      updateFilterNode(rootGroup, node.id, () => ({ ...node, property: opt.id, operator: nextOp })),
                      false,
                    );
                  }}
                  onEscape={() => setOpenPropForId(null)}
                />
              </PopoverContent>
            </Popover>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="outline" size="xs">
                    <span>{activeOp?.label ?? node.operator}</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="start">
                {ops.map((op) => (
                  <DropdownMenuItem
                    key={op.id}
                    onClick={() =>
                      onChange(updateFilterNode(rootGroup, node.id, () => ({ ...node, operator: op.id })), false)
                    }
                  >
                    {op.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {activeOp?.needsValue !== false && (
              <FilterValueInput
                property={node.property}
                operator={node.operator}
                value={node.value}
                result={result}
                onChange={(val) =>
                  onChange(
                    updateFilterNode(rootGroup, node.id, () => ({
                      ...node,
                      value: val,
                    })),
                    true,
                  )
                }
                onCommit={(val) =>
                  onChange(
                    updateFilterNode(rootGroup, node.id, () => ({
                      ...node,
                      value: val,
                    })),
                    false,
                  )
                }
              />
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Toggle expression mode for filter ${nodeIndex + 1}`}
              onClick={() =>
                onChange(
                  updateFilterNode(rootGroup, node.id, () => ({
                    id: node.id,
                    kind: "expr",
                    expression: compileFilterRule(node.property, node.operator, node.value),
                  })),
                  false,
                )
              }
            >
              <Icon name="code" size={12} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove filter ${node.property} ${node.operator}`}
              onClick={() => onChange(updateFilterNode(rootGroup, node.id, () => null), false)}
            >
              <Icon name="close" size={12} />
            </Button>
          </div>
        );
      })}

      <div className="flex items-center gap-1 pt-0.5">
        <Button type="button" variant="ghost" size="xs" onClick={addRule}>
          <Icon name="plus" size={12} />
          <span>Add filter</span>
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={addSubGroup}>
          <Icon name="plus" size={12} />
          <span>Add filter group</span>
        </Button>
      </div>
    </div>
  );
}

export function FilterBuilderPopover({ result, patch, onNotice }: FilterBuilderPopoverProps) {
  const [open, setOpen] = useState(false);
  const [allViewsExpanded, setAllViewsExpanded] = useState(false);
  const [thisViewExpanded, setThisViewExpanded] = useState(true);
  const [globalGroup, setGlobalGroup] = useState<FilterGroupNode>(() =>
    parseFilterValue(result?.global_filters),
  );
  const [viewGroup, setViewGroup] = useState<FilterGroupNode>(() =>
    parseFilterValue(result?.view_state.filters),
  );

  const syncedRef = useRef<{ global: unknown; view: unknown }>({
    global: result?.global_filters,
    view: result?.view_state.filters,
  });
  if (
    syncedRef.current.global !== result?.global_filters ||
    syncedRef.current.view !== result?.view_state.filters
  ) {
    syncedRef.current = { global: result?.global_filters, view: result?.view_state.filters };
    setGlobalGroup(parseFilterValue(result?.global_filters));
    setViewGroup(parseFilterValue(result?.view_state.filters));
  }

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const availableProps = collectAvailableProperties(result);

  const applyPatch = (scope: "global" | "view", nextGroup: FilterGroupNode, debounce: boolean) => {
    if (scope === "global") setGlobalGroup(nextGroup);
    else setViewGroup(nextGroup);
    if (hasInvalidFilterExpression(nextGroup)) return;
    const commit = () => {
      const serialized = serializeFilterGroup(nextGroup);
      const payload: ExtendedBaseConfigPatch =
        scope === "global" ? { global_filters: serialized } : { filters: serialized };
      void patch(payload).catch((err: unknown) => onNotice(String(err)));
    };
    if (timerRef.current) clearTimeout(timerRef.current);
    if (debounce) timerRef.current = setTimeout(commit, 200);
    else commit();
  };

  const activeCount = globalGroup.items.length + viewGroup.items.length;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" variant="ghost" size="xs">
            <Icon name="filter" size={13} />
            <span>Filter</span>
            {activeCount > 0 && (
              <span className="sat-type-micro text-[var(--sat-text-muted)]">({activeCount})</span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" className="min-w-[300px] max-w-[calc(100vw-24px)] p-0">
        <div className="flex flex-col">
          <div className="flex flex-col gap-1 border-b border-[var(--sat-layout-border)] px-2.5 py-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="justify-between"
              onClick={() => setAllViewsExpanded((prev) => !prev)}
            >
              <span className="sat-type-label font-medium text-[var(--sat-text-secondary)]">
                All views
              </span>
              <Icon name={allViewsExpanded ? "chevron-down" : "chevron-right"} size={12} />
            </Button>
            {allViewsExpanded && (
              <FilterGroupEditor
                group={globalGroup}
                rootGroup={globalGroup}
                isRoot
                availableProps={availableProps}
                result={result}
                onChange={(next, debounce) => applyPatch("global", next, debounce)}
              />
            )}
          </div>
          <div className="flex flex-col gap-1 p-2.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="justify-between"
              onClick={() => setThisViewExpanded((prev) => !prev)}
            >
              <span className="sat-type-label font-medium text-[var(--sat-text-secondary)]">
                This view
              </span>
              <Icon name={thisViewExpanded ? "chevron-down" : "chevron-right"} size={12} />
            </Button>
            {thisViewExpanded && (
              <FilterGroupEditor
                group={viewGroup}
                rootGroup={viewGroup}
                isRoot
                availableProps={availableProps}
                result={result}
                onChange={(next, debounce) => applyPatch("view", next, debounce)}
              />
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
