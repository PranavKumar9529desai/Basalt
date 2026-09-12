/**
 * ```tasks toolbar island (island architecture, Phase 3). Mounted by the
 * host into `[data-slot="task-toolbar"]` in live mode only — reading and
 * search-preview surfaces keep the DOM shell without React (ADR-007/019).
 *
 * Each control is a shadcn Popover that rewrites the block body through the
 * pure instruction builder (packages/editor) — a normal `view.dispatch`, so
 * toolbar edits are undoable text edits. All state is derived from the
 * rendered `parsed` snapshot; applying an edit triggers a re-parse + fresh
 * DOM + remount, so controls never hold stale state.
 */
import {
  IconAdjustmentsHorizontal,
  IconHierarchy2,
  IconInfoCircle,
  IconListNumbers,
  IconSortAscending,
} from "@tabler/icons-react";
import type {
  TaskDisplayOptions,
  TaskQueryIslandCtx,
  TaskQueryBodyEdits,
} from "@workspace/editor";
import { DEFAULT_TASK_DISPLAY } from "@workspace/editor";
import { explainParsedTaskQuery } from "@workspace/editor";
import { Button } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { useState } from "react";
import { applyTaskQueryBodyEdits } from "./applyBodyEdits";

const SORT_OPTIONS: Array<{ field: string; label: string }> = [
  { field: "due", label: "Due date" },
  { field: "priority", label: "Priority" },
  { field: "urgency", label: "Urgency" },
  { field: "status", label: "Status" },
  { field: "description", label: "Description" },
  { field: "path", label: "File path" },
  { field: "scheduled", label: "Scheduled" },
  { field: "start", label: "Start" },
  { field: "created", label: "Created" },
  { field: "happens", label: "Happens" },
  { field: "line", label: "Line" },
];

const GROUP_OPTIONS: Array<{ field: string; label: string }> = [
  { field: "status", label: "Status" },
  { field: "priority", label: "Priority" },
  { field: "urgency", label: "Urgency" },
  { field: "due", label: "Due date" },
  { field: "scheduled", label: "Scheduled" },
  { field: "start", label: "Start" },
  { field: "created", label: "Created" },
  { field: "path", label: "File path" },
  { field: "recurrence", label: "Recurrence" },
];

const DISPLAY_OPTIONS: Array<{
  key: keyof TaskDisplayOptions;
  label: string;
}> = [
  { key: "hidePriority", label: "Hide priority" },
  { key: "hideDue", label: "Hide due date" },
  { key: "hideScheduled", label: "Hide scheduled date" },
  { key: "hideStart", label: "Hide start date" },
  { key: "hideCreated", label: "Hide created date" },
  { key: "hideRecurrence", label: "Hide recurrence rule" },
  { key: "hideTags", label: "Hide tags" },
  { key: "hideTaskCount", label: "Hide task count" },
  { key: "showUrgency", label: "Show urgency" },
];

function ToolbarButton({
  label,
  icon,
}: {
  label: string;
  icon: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      className="text-[var(--sat-text-muted)]"
    >
      {icon}
    </Button>
  );
}

export function TaskQueryToolbar({ ctx }: { ctx: TaskQueryIslandCtx }) {
  const { view, from, to, parsed, result } = ctx;
  const apply = (edits: TaskQueryBodyEdits) =>
    applyTaskQueryBodyEdits(view, from, to, edits);
  const explain = explainParsedTaskQuery(parsed);

  const sort = parsed.query.sorts[0];
  const group = parsed.query.groups[0] ?? null;
  const limit = parsed.query.limit;
  const [limitDraft, setLimitDraft] = useState(limit?.toString() ?? "");

  const summary =
    result && result.rows.length > 0
      ? result.total > result.rows.length
        ? `${result.rows.length} of ${result.total} tasks`
        : `${result.total} tasks`
      : "No tasks";

  return (
    <div className="flex items-center gap-1 text-xs text-[var(--sat-text-muted)]">
      <span className="mr-auto flex-1 truncate">{summary}</span>

      <Popover>
        <PopoverTrigger render={<ToolbarButton label="Sort" icon={<IconSortAscending />} />} />
        <PopoverContent align="end" className="w-56">
          <PopoverHeader>
            <PopoverTitle>Sort by</PopoverTitle>
          </PopoverHeader>
          <div className="grid max-h-64 gap-0.5 overflow-y-auto">
            <MenuItemButton
              active={!sort}
              onClick={() => apply({ sorts: [] })}
            >
              None
            </MenuItemButton>
            {SORT_OPTIONS.map(({ field, label }) => {
              const active = sort?.field === field;
              return (
                <MenuItemButton
                  key={field}
                  active={active}
                  onClick={() =>
                    apply({
                      sorts: [{ field, reverse: active ? !sort.reverse : false }],
                    })
                  }
                >
                  {label}
                  {active ? (
                    <span className="ml-auto text-[var(--sat-accent-primary)]">
                      {sort.reverse ? "↓" : "↑"}
                    </span>
                  ) : null}
                </MenuItemButton>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger render={<ToolbarButton label="Group by" icon={<IconHierarchy2 />} />} />
        <PopoverContent align="end" className="w-52">
          <PopoverHeader>
            <PopoverTitle>Group by</PopoverTitle>
          </PopoverHeader>
          <div className="grid max-h-64 gap-0.5 overflow-y-auto">
            <MenuItemButton
              active={group === null}
              onClick={() => apply({ group: null })}
            >
              No grouping
            </MenuItemButton>
            {GROUP_OPTIONS.map(({ field, label }) => (
              <MenuItemButton
                key={field}
                active={group === field}
                onClick={() => apply({ group: field })}
              >
                {label}
              </MenuItemButton>
            ))}
          </div>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger render={<ToolbarButton label="Limit" icon={<IconListNumbers />} />} />
        <PopoverContent align="end" className="w-52">
          <PopoverHeader>
            <PopoverTitle>Limit results</PopoverTitle>
          </PopoverHeader>
          <div className="flex items-center gap-2 p-1">
            <Input
              type="number"
              min={1}
              value={limitDraft}
              placeholder="Number of results"
              onChange={(e) => setLimitDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const n = Number(limitDraft);
                  apply({ limit: Number.isFinite(n) && n > 0 ? n : null });
                }
              }}
              className="h-7 text-xs"
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => apply({ limit: null })}
            >
              Clear
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger render={<ToolbarButton label="Display options" icon={<IconAdjustmentsHorizontal />} />} />
        <PopoverContent align="end" className="w-64">
          <PopoverHeader>
            <PopoverTitle>Display</PopoverTitle>
          </PopoverHeader>
          <div className="grid gap-1.5 p-1">
            {DISPLAY_OPTIONS.map(({ key, label }) => {
              const checked = parsed.display[key];
              const rowId = `tq-display-${key}`;
              return (
                <div
                  key={key}
                  className="flex items-center gap-2 rounded px-1 hover:bg-[var(--sat-surface-3)]"
                >
                  <Checkbox.Root
                    id={rowId}
                    checked={checked}
                    onCheckedChange={(next) =>
                      apply({ display: { ...parsed.display, [key]: next } })
                    }
                  />
                  <Label
                    htmlFor={rowId}
                    className="cursor-pointer leading-none"
                  >
                    {label}
                  </Label>
                </div>
              );
            })}
            <Button
              variant="outline"
              size="sm"
              onClick={() => apply({ display: { ...DEFAULT_TASK_DISPLAY } })}
            >
              Full mode
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger render={<ToolbarButton label="Explain this query" icon={<IconInfoCircle />} />} />
        <PopoverContent align="end" className="w-80">
          <PopoverHeader>
            <PopoverTitle>Query explanation</PopoverTitle>
          </PopoverHeader>
          {explain.filters.length > 0 ? (
            <ExplainSection title="Filters" items={explain.filters} />
          ) : null}
          {explain.sorts.length > 0 ? (
            <ExplainSection title="Sort" items={explain.sorts} />
          ) : null}
          {explain.groups.length > 0 ? (
            <ExplainSection title="Group" items={explain.groups} />
          ) : null}
          {explain.limit ? (
            <ExplainSection title="Limit" items={[explain.limit]} />
          ) : null}
          <ExplainSection title="Display" items={explain.display} />
          {explain.unsupported.length > 0 ? (
            <ExplainSection
              title="Unsupported"
              items={explain.unsupported}
              danger
            />
          ) : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ExplainSection({
  title,
  items,
  danger = false,
}: {
  title: string;
  items: string[];
  danger?: boolean;
}) {
  return (
    <div className="grid gap-1">
      <span
        className={cn(
          "text-xs font-medium uppercase tracking-wide",
          danger
            ? "text-[var(--sat-state-warning)]"
            : "text-[var(--sat-text-muted)]",
        )}
      >
        {title}
      </span>
      <ul className="grid gap-0.5">
        {items.map((item) => (
          <li
            key={item}
            className="text-xs text-[var(--sat-text-secondary)]"
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MenuItemButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={onClick}
      className={cn(
        "justify-start text-xs",
        active
          ? "text-[var(--sat-text-primary)]"
          : "text-[var(--sat-text-secondary)]",
      )}
    >
      {children}
    </Button>
  );
}