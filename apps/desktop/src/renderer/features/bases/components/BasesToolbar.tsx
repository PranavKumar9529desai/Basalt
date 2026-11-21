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

const LIMITS: Array<{ label: string; value: number | null }> = [
  { label: "No limit", value: null },
  { label: "10 rows", value: 10 },
  { label: "25 rows", value: 25 },
  { label: "50 rows", value: 50 },
  { label: "100 rows", value: 100 },
  { label: "500 rows", value: 500 },
];

const OPERATORS = ["==", "!=", ">", "<", "contains", "hasTag", "hasProperty"] as const;

function quote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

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
  const [operator, setOperator] = useState<(typeof OPERATORS)[number]>("==");
  const [value, setValue] = useState("");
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
  const applyRule = () => {
    if (!property && operator !== "hasTag" && operator !== "hasProperty") return;
    const target = operator === "hasTag" || operator === "hasProperty" ? "file" : property;
    const expression =
      operator === "contains"
        ? `contains(${target}, ${quote(value)})`
        : operator === "hasTag" || operator === "hasProperty"
          ? `${target}.${operator}(${quote(value)})`
          : `${target} ${operator} ${quote(value)}`;
    run({ filters: expression });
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
                const name = `View ${(result?.views.length ?? 0) + 1}`;
                run({ addView: { name, type: result?.viewType ?? "table" }, view: name });
                onView(name);
              }}
            >
              New view
            </DropdownMenuItem>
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
                  onSelect={() => run({ groupBy: { property: id, direction: "asc" } })}
                >
                  {id}
                  {group?.property === id ? " ✓" : ""}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
              <IconFilter size={14} />
              Filter
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-72 p-2">
              <div className="flex gap-1">
                <Input
                  aria-label="Filter property"
                  value={property}
                  onChange={(event) => setProperty(event.target.value)}
                  placeholder="property"
                  className="h-6 min-w-0 flex-1"
                />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="h-6 shrink-0 px-2 sat-type-compact">
                    {operator}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {OPERATORS.map((item) => (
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
                <Button type="button" size="xs" onClick={applyRule}>
                  Apply
                </Button>
              </div>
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

      <div className="flex h-8 items-center gap-2 border-b border-[var(--sat-layout-border)] px-3">
        <IconSearch size={14} className="text-[var(--sat-text-faint)]" />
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
          className="h-6 rounded-none border-0 bg-transparent px-0 shadow-none sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-faint)] focus-visible:ring-0"
        />
      </div>
    </div>
  );
}
