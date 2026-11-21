import { useState } from "react";
import {
  IconAdjustments,
  IconArrowsSort,
  IconColumns3,
  IconFilter,
  IconLayoutGrid,
  IconLayoutRows,
  IconPlus,
  IconSearch,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import type { BaseResult } from "../types";
import type { BasePatch } from "../lib/patch";
import { compileFilterRule, groupKeyScalar } from "../lib/table";

const LIMITS: Array<{ label: string; value: number | null }> = [
  { label: "No limit", value: null },
  { label: "10 rows", value: 10 },
  { label: "25 rows", value: 25 },
  { label: "50 rows", value: 50 },
  { label: "100 rows", value: 100 },
  { label: "500 rows", value: 500 },
];

const FILE_OPERATORS = ["==", "!=", "contains", "hasTag", "hasProperty", "inFolder"] as const;
const TEXT_OPERATORS = ["==", "!=", "contains"] as const;
const NUMBER_OPERATORS = ["==", "!=", "<", ">"] as const;
const BOOL_OPERATORS = ["==", "!="] as const;
const VIEW_TYPES = ["table", "cards", "list", "kanban"] as const;

interface ToolbarProps {
  result: BaseResult | null;
  search: string;
  onSearch: (value: string) => void;
  onView: (name: string) => void;
  onNotice: (message: string) => void;
  patch: (change: BasePatch) => Promise<void>;
  newItem: () => Promise<{ matched: boolean; partial: boolean }>;
}

export function BasesToolbar({
  result,
  search,
  onSearch,
  onView,
  onNotice,
  patch,
  newItem,
}: ToolbarProps) {
  const [property, setProperty] = useState("");
  const [operator, setOperator] = useState<string>("==");
  const [value, setValue] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [expression, setExpression] = useState("");
  const [viewManager, setViewManager] = useState<"new" | "rename" | null>(null);
  const [viewName, setViewName] = useState("");
  const [viewType, setViewType] = useState("table");
  const state = result?.viewState;
  const sort = state?.sort ?? [];
  const properties = result?.allProperties ?? ["file.name"];
  const order = state?.order ?? ["file.name"];
  const group = state?.groupBy;

  const run = (change: BasePatch) => {
    void patch(change).catch((error: unknown) => onNotice(String(error)));
  };
  const toggleSort = (id: string) => {
    const current = sort.find((entry) => entry.property === id);
    const direction = current ? (current.direction === "asc" ? "desc" : null) : "asc";
    const next = sort.filter((entry) => entry.property !== id);
    if (direction) next.push({ property: id, direction });
    run({ sort: next.length ? next : null });
  };
  const toggleColumn = (id: string) => {
    const next = order.includes(id) ? order.filter((entry) => entry !== id) : [...order, id];
    run({ order: next.length ? next : null });
  };
  const operatorsFor = (id: string): readonly string[] => {
    if (id.startsWith("file.")) return FILE_OPERATORS;
    const kind = result?.propertyKinds[id] ?? result?.columns.find((column) => column.id === id)?.kind;
    if (kind === "number" || kind === "date") return NUMBER_OPERATORS;
    if (kind === "bool") return BOOL_OPERATORS;
    return TEXT_OPERATORS;
  };
  const chooseProperty = (id: string) => {
    setProperty(id);
    const allowed = operatorsFor(id);
    if (!allowed.includes(operator)) setOperator(allowed[0]);
  };
  const applyRule = () => {
    if (!property) return;
    run({ filters: compileFilterRule(property, operator, value) });
  };
  const applyExpression = () => {
    if (!expression.trim()) return;
    run({ filters: expression.trim() });
  };
  const currentView = result?.view;
  const applyNewView = () => {
    if (!viewName.trim()) return;
    run({ addView: { name: viewName.trim(), type: viewType }, view: viewName.trim() });
    onView(viewName.trim());
    setViewName("");
    setViewManager(null);
  };
  const applyRename = () => {
    if (!currentView || !viewName.trim()) return;
    const to = viewName.trim();
    run({ renameView: { from: currentView, to }, view: to });
    onView(to);
    setViewName("");
    setViewManager(null);
  };
  const deleteCurrentView = () => {
    if (!currentView || (result?.views.length ?? 0) < 2) return;
    const remaining = (result?.views ?? []).filter((name) => name !== currentView);
    run({ deleteView: currentView });
    onView(remaining[0]);
  };
  const create = () => {
    void newItem()
      .then((created) => {
        if (!created.matched) onNotice("The new note does not match this view's filters.");
        else if (created.partial) onNotice("Some rules could not be applied to the new note.");
      })
      .catch((error: unknown) => onNotice(String(error)));
  };

  return (
    <div className="shrink-0">
      <div className="flex h-9 items-center gap-2 border-b border-[var(--sat-layout-border)] px-3">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
            <IconLayoutGrid size={14} />
            {result?.view ?? "View"}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(result?.views ?? []).map((name) => (
              <DropdownMenuItem key={name} onSelect={() => onView(name)}>
                {name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                setViewName(`View ${(result?.views.length ?? 0) + 1}`);
                setViewType(result?.viewType ?? "table");
                setViewManager("new");
              }}
            >
              New view…
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setViewName("");
                setViewManager("rename");
              }}
              disabled={!currentView}
            >
              Rename view…
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={deleteCurrentView}
              disabled={!currentView || (result?.views.length ?? 0) < 2}
            >
              Delete view
            </DropdownMenuItem>
            {viewManager && (
              <div className="flex gap-1 px-2 py-1">
                <Input
                  aria-label="View name"
                  value={viewName}
                  onChange={(event) => setViewName(event.target.value)}
                  placeholder="view name"
                  className="h-6 min-w-0 flex-1"
                />
                {viewManager === "new" && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="h-6 shrink-0 px-2 sat-type-compact">
                      {viewType}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {VIEW_TYPES.map((type) => (
                        <DropdownMenuItem key={type} onSelect={() => setViewType(type)}>
                          {type}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                <Button
                  type="button"
                  size="xs"
                  onClick={viewManager === "new" ? applyNewView : applyRename}
                >
                  Save
                </Button>
              </div>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="sat-type-compact tabular-nums text-[var(--sat-text-muted)]">
          {result?.total ?? 0} results
        </span>

        <div className="ml-auto flex items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <IconArrowsSort size={14} />
              Sort
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {properties.map((id) => (
                <DropdownMenuItem key={id} onSelect={() => toggleSort(id)}>
                  {id}
                  {sort.some((entry) => entry.property === id && entry.direction === "asc") ? " ↑" : ""}
                  {sort.some((entry) => entry.property === id && entry.direction === "desc") ? " ↓" : ""}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => run({ sort: null })}>Clear sort</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <IconLayoutRows size={14} />
              Group
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => run({ groupBy: null })}>No grouping</DropdownMenuItem>
              <DropdownMenuSeparator />
              {properties.map((id) => (
                <DropdownMenuItem
                  key={id}
                  onSelect={() => run({ groupBy: { property: id, direction: group?.direction ?? "asc" } })}
                >
                  {id}
                  {group?.property === id ? " ✓" : ""}
                </DropdownMenuItem>
              ))}
              {group && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>Direction</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {(["asc", "desc"] as const).map((direction) => (
                        <DropdownMenuItem
                          key={direction}
                          onSelect={() => run({ groupBy: { ...group, direction } })}
                        >
                          {direction}
                          {group.direction === direction ? " ✓" : ""}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  {(result?.groups ?? []).length > 1 && (
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>Bucket order</DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        {(result?.groups ?? []).map((bucket, index) => {
                          const keys = (result?.groups ?? []).map((entry) => groupKeyScalar(entry.key));
                          return index === 0 ? null : (
                            <DropdownMenuItem
                              key={bucket.id}
                              onSelect={() => {
                                const next = [...keys];
                                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                                run({ groupOrder: next });
                              }}
                            >
                              Move {bucket.label || "(Empty)"} up
                            </DropdownMenuItem>
                          );
                        })}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => run({ groupOrder: null })}>
                          Clear order
                        </DropdownMenuItem>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <IconFilter size={14} />
              Filter
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-72 p-2">
              <div className="flex gap-1">
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="h-6 min-w-0 flex-1 shrink px-2 sat-type-compact">
                    {property || "property"}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {properties.map((id) => (
                      <DropdownMenuItem key={id} onSelect={() => chooseProperty(id)}>
                        {id}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="h-6 shrink-0 px-2 sat-type-compact">
                    {operator}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {operatorsFor(property || "file.name").map((item) => (
                      <DropdownMenuItem key={item} onSelect={() => setOperator(item)}>
                        {item}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <Input
                  aria-label="Filter value"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  placeholder="value"
                  className="h-6 min-w-0 flex-1"
                />
                <Button type="button" size="xs" onClick={applyRule} disabled={!property}>
                  Apply
                </Button>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setAdvanced((current) => !current)}>
                {advanced ? "Hide expression" : "Advanced expression"}
              </DropdownMenuItem>
              {advanced && (
                <div className="flex gap-1 pt-1">
                  <Input
                    aria-label="Filter expression"
                    value={expression}
                    onChange={(event) => setExpression(event.target.value)}
                    placeholder='status == "done"'
                    className="h-6 min-w-0 flex-1"
                  />
                  <Button type="button" size="xs" onClick={applyExpression}>
                    Apply
                  </Button>
                </div>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => run({ filters: null })}>Clear filter</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <IconColumns3 size={14} />
              Properties
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {properties.map((id) => (
                <DropdownMenuItem key={id} onSelect={() => toggleColumn(id)}>
                  {order.includes(id) ? "✓ " : ""}{id}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <IconAdjustments size={14} />
              Results
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {LIMITS.map((limit) => (
                <DropdownMenuItem key={limit.label} onSelect={() => run({ limit: limit.value })}>
                  {limit.label}
                  {state?.limit === limit.value ? " ✓" : ""}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button type="button" variant="default" size="xs" onClick={create}>
            <IconPlus size={13} />
            New
          </Button>
        </div>
      </div>

      <div className="flex h-9 items-center border-b border-[var(--sat-layout-border)] px-3">
        <div className="relative w-full">
          <IconSearch
            size={13}
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--sat-text-faint)]"
          />
          <Input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Find..."
            aria-label="Find in this view"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                onSearch("");
              }
            }}
            className="h-7 rounded-sm border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] pl-8 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-faint)]"
          />
        </div>
      </div>
    </div>
  );
}
