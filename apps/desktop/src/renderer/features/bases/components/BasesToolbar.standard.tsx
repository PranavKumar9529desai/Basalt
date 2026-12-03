import { useState } from "react";
import { Icon } from "@workspace/ui/components/icons";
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
import type { BaseConfigPatch } from "@workspace/platform";
import type { BaseResult } from "../types";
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

export interface StandardToolbarProps {
  result: BaseResult | null;
  search: string;
  onSearch: (value: string) => void;
  onView: (name: string) => void;
  onNotice: (message: string) => void;
  patch: (change: BaseConfigPatch) => Promise<void>;
  newItem: () => Promise<{ matched: boolean; partial: boolean }>;
}

export function StandardBasesToolbar({
  result,
  search,
  onSearch,
  onView,
  onNotice,
  patch,
  newItem,
}: StandardToolbarProps) {
  const [property, setProperty] = useState("");
  const [operator, setOperator] = useState<string>("==");
  const [value, setValue] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [expression, setExpression] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewManager, setViewManager] = useState<"new" | "rename" | null>(null);
  const [viewName, setViewName] = useState("");
  const [viewType, setViewType] = useState("table");
  const state = result?.view_state;
  const sort = state?.sort ?? [];
  const properties = result?.all_properties ?? ["file.name"];
  const order = state?.order ?? ["file.name"];
  const group = state?.group_by;

  const run = (change: BaseConfigPatch) => {
    void patch(change).catch((error: unknown) => onNotice(String(error)));
  };
  const toggleSort = (id: string) => {
    const current = sort.find((entry) => entry.property === id);
    const direction = current ? (current.direction === "asc" ? "desc" : null) : "asc";
    // A newly chosen property becomes primary and is prepended; placing it
    // behind `file.name` (unique) would leave the visible order unchanged.
    // Existing keys keep their position when their direction changes.
    const next = direction
      ? current
        ? sort.map((entry) => (entry.property === id ? { ...entry, direction } : entry))
        : [{ property: id, direction }, ...sort]
      : sort.filter((entry) => entry.property !== id);
    run({ sort: next.length ? next : null });
  };
  const toggleColumn = (id: string) => {
    const next = order.includes(id) ? order.filter((entry) => entry !== id) : [...order, id];
    run({ order: next.length ? next : null });
  };
  const operatorsFor = (id: string): readonly string[] => {
    if (id.startsWith("file.")) return FILE_OPERATORS;
    const kind = result?.property_kinds[id] ?? result?.columns.find((column) => column.id === id)?.kind;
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
    run({ add_view: { name: viewName.trim(), type: viewType }, view: viewName.trim() });
    onView(viewName.trim());
    setViewName("");
    setViewManager(null);
  };
  const applyRename = () => {
    if (!currentView || !viewName.trim()) return;
    const to = viewName.trim();
    run({ rename_view: { from: currentView, to }, view: to });
    onView(to);
    setViewName("");
    setViewManager(null);
  };
  const deleteCurrentView = () => {
    if (!currentView || (result?.views.length ?? 0) < 2) return;
    const remaining = (result?.views ?? []).filter((name) => name !== currentView);
    run({ delete_view: currentView });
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
        {!searchOpen && (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
                <Icon name="layout-grid" size={14} />
                {result?.view ?? "View"}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {(result?.views ?? []).map((name) => (
                  <DropdownMenuItem key={name} onClick={() => onView(name)}>
                    {name}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    setViewName(`View ${(result?.views.length ?? 0) + 1}`);
                    setViewType(result?.view_type ?? "table");
                    setViewManager("new");
                  }}
                >
                  New view…
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setViewName("");
                    setViewManager("rename");
                  }}
                  disabled={!currentView}
                >
                  Rename view…
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={deleteCurrentView}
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
                            <DropdownMenuItem key={type} onClick={() => setViewType(type)}>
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
          </>
        )}
        {searchOpen && (
          <Input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                onSearch("");
                setSearchOpen(false);
              }
            }}
            placeholder="Find..."
            aria-label="Find in this view"
            className="h-6 w-64 sat-type-compact"
          />
        )}

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setSearchOpen((open) => !open)}
            aria-label="Search this view"
          >
            <Icon name="search" size={14} />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <Icon name="sort" size={14} />
              Sort
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {properties.map((id) => (
                <DropdownMenuItem key={id} onClick={() => toggleSort(id)}>
                  {id}
                  {sort.some((entry) => entry.property === id && entry.direction === "asc") ? " ↑" : ""}
                  {sort.some((entry) => entry.property === id && entry.direction === "desc") ? " ↓" : ""}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => run({ sort: null })}>Clear sort</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <Icon name="list" size={14} />
              Group
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => run({ group_by: null })}>No grouping</DropdownMenuItem>
              <DropdownMenuSeparator />
              {properties.map((id) => (
                <DropdownMenuItem
                  key={id}
                  onClick={() => run({ group_by: { property: id, direction: group?.direction ?? "asc" } })}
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
                          onClick={() => run({ group_by: { ...group, direction } })}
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
                              onClick={() => {
                                const next = [...keys];
                                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                                run({ group_order: next });
                              }}
                            >
                              Move {bucket.label || "(Empty)"} up
                            </DropdownMenuItem>
                          );
                        })}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => run({ group_order: null })}>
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
              <Icon name="settings" size={14} />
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
                      <DropdownMenuItem key={id} onClick={() => chooseProperty(id)}>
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
                      <DropdownMenuItem key={item} onClick={() => setOperator(item)}>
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
              <DropdownMenuItem
                closeOnClick={false}
                onClick={() => setAdvanced((current) => !current)}
              >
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
              <DropdownMenuItem onClick={() => run({ filters: null })}>Clear filter</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <Icon name="columns" size={14} />
              Properties
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {properties.map((id) => (
                <DropdownMenuItem key={id} onClick={() => toggleColumn(id)}>
                  {order.includes(id) ? "✓ " : ""}{id}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              ⋯
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {LIMITS.map((limit) => (
                <DropdownMenuItem key={limit.label} onClick={() => run({ limit: limit.value })}>
                  {limit.label}
                  {state?.limit === limit.value ? " ✓" : ""}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button type="button" variant="default" size="xs" onClick={create}>
            <Icon name="plus" size={13} />
            New
          </Button>
        </div>
      </div>
    </div>
  );
}
