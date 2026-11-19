import { useState } from "react";
import { IconChevronLeft, IconChevronRight, IconPlus } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import type { BaseColumn, BaseResult } from "../types";
import type { BasePatch } from "../lib/patch";
import { exportCsv } from "../lib/table";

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
  view: string | undefined;
  columns: BaseColumn[];
  loading: boolean;
  page: number;
  search: string;
  onSearch: (value: string) => void;
  onView: (name: string) => void;
  onPage: (page: number) => void;
  onRefresh: () => void;
  onNotice: (message: string) => void;
  patch: (change: BasePatch) => Promise<void>;
  newItem: () => Promise<{ matched: boolean; partial: boolean }>;
}

export function Toolbar({
  result,
  columns,
  loading,
  page,
  search,
  onSearch,
  onView,
  onPage,
  onRefresh,
  onNotice,
  patch,
  newItem,
}: ToolbarProps) {
  const [property, setProperty] = useState("");
  const [operator, setOperator] = useState<(typeof OPERATORS)[number]>("==");
  const [value, setValue] = useState("");
  const state = result?.viewState;
  const sort = state?.sort ?? [];
  const order = state?.order ?? columns.map((column) => column.id);
  const group = state?.groupBy;

  const run = (change: BasePatch) => {
    void patch(change).catch((error: unknown) => onNotice(String(error)));
  };
  const toggleSort = (id: string, direction: "asc" | "desc") => {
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
        else if (created.partial) onNotice("Some filter rules could not be applied to the new note.");
      })
      .catch((error: unknown) => onNotice(String(error)));
  };

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[var(--sat-layout-border)] px-2">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
          {result?.view ?? "View"}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Views</DropdownMenuLabel>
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

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
          Sort
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          {columns.map((column) => (
            <DropdownMenuItem key={column.id} onSelect={() => toggleSort(column.id, "asc")}>
              {column.name}
              {sort.some((entry) => entry.property === column.id && entry.direction === "asc") ? " ↑" : ""}
              {sort.some((entry) => entry.property === column.id && entry.direction === "desc") ? " ↓" : ""}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => run({ sort: null })}>Clear sort</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
          Group
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => run({ groupBy: null })}>No grouping</DropdownMenuItem>
          <DropdownMenuSeparator />
          {columns.map((column) => (
            <DropdownMenuItem
              key={column.id}
              onSelect={() => run({ groupBy: { property: column.id, direction: "asc" } })}
            >
              {column.name}
              {group?.property === column.id ? " ✓" : ""}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
          Filter
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-72 p-2">
          <div className="flex gap-1">
            <Input
              aria-label="Filter property"
              value={property}
              onChange={(event) => setProperty(event.target.value)}
              placeholder="property"
              className="h-6 min-w-0 flex-1"
            />
            <select
              aria-label="Filter operator"
              value={operator}
              onChange={(event) => setOperator(event.target.value as (typeof OPERATORS)[number])}
              className="h-6 rounded-sm border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-1 sat-type-compact"
            >
              {OPERATORS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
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
          Properties
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {columns.map((column) => (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={order.includes(column.id)}
              onCheckedChange={() => toggleColumn(column.id)}
              onSelect={(event) => event.preventDefault()}
            >
              {column.name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="xs" />}>
          Results
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {LIMITS.map((limit) => (
            <DropdownMenuItem
              key={limit.label}
              onSelect={() => run({ limit: limit.value })}
            >
              {limit.label}
              {state?.limit === limit.value ? " ✓" : ""}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <input
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        placeholder="Search this view…"
        aria-label="Search this view"
        className="h-6 min-w-24 rounded-sm border border-[var(--sat-layout-border)] bg-[var(--sat-surface-3)] px-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-faint)] focus:outline-none"
      />

      <div className="ml-auto flex items-center gap-1">
        <Button type="button" variant="ghost" size="xs" disabled={loading || page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <IconChevronLeft size={14} />
        </Button>
        <span className="sat-type-micro tabular-nums">{page + 1}</span>
        <Button type="button" variant="ghost" size="xs" disabled={loading || !result?.hasMore} onClick={() => onPage(page + 1)} aria-label="Next page">
          <IconChevronRight size={14} />
        </Button>
        <Button type="button" variant="ghost" size="xs" onClick={onRefresh}>Refresh</Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={!result}
          onClick={() => result && exportCsv(result)}
        >
          Export CSV
        </Button>
        <Button type="button" variant="default" size="xs" onClick={create}>
          <IconPlus size={13} />
          New
        </Button>
      </div>
    </div>
  );
}
