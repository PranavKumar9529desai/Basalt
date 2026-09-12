/**
 * Single shadcn component tree for the ```tasks query widget. Renders in the
 * live-preview host path only — reading / search-preview / PDF-export surfaces
 * use the DOM fallback (no React host facet). Replaces the island/portal
 * architecture: toolbar, grouped rows, row-action menus, footer, and
 * error/loading states all live in one React root per container.
 */
import type {
  TaskQueryIslandCtx,
  TaskRowView,
  TaskRowChip,
} from "@workspace/editor";
import { buildTaskRowGroups } from "@workspace/editor";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import {
  IconCircleCheck,
  IconDots,
  IconExternalLink,
  IconPencil,
} from "@tabler/icons-react";
import { TaskQueryToolbar } from "./toolbar";

export function TaskQueryBlock({ ctx }: { ctx: TaskQueryIslandCtx }) {
  const { parsed, isLive } = ctx;

  return (
    <>
      {isLive && !parsed.display.hideToolbar ? (
        <div className="cm-task-toolbar">
          <TaskQueryToolbar ctx={ctx} />
        </div>
      ) : null}
      <TaskBody ctx={ctx} />
    </>
  );
}

// ── body ─────────────────────────────────────────────────────────────

function TaskBody({ ctx }: { ctx: TaskQueryIslandCtx }) {
  const { result, error, parsed } = ctx;

  // Loading state — engine in flight.
  if (result === null && error === undefined) {
    return <div className="cm-task-loading">Loading tasks…</div>;
  }

  // Fetch failed.
  if (error) {
    return <div className="cm-task-error">{error}</div>;
  }

  // Empty result.
  if (!result || result.rows.length === 0) {
    return <div className="cm-task-empty">No tasks found</div>;
  }

  const groups = buildTaskRowGroups(result, parsed);

  return (
    <>
      {parsed.query.groups[0]
        ? groups.map((group) => (
            <section key={group.key} className="cm-task-group">
              <h4 className="cm-task-group-title">
                {group.key}{" "}
                <span className="cm-task-group-count">{group.count}</span>
              </h4>
              <ul className="cm-task-list">
                {group.rows.map((row, i) => (
                  <TaskRow
                    key={`${group.key}-${row.path}-${row.line}-${i}`}
                    row={row}
                    ctx={ctx}
                  />
                ))}
              </ul>
            </section>
          ))
        : groups.map((group) => (
            <ul key="" className="cm-task-list">
              {group.rows.map((row, i) => (
                <TaskRow
                  key={`${row.path}-${row.line}-${i}`}
                  row={row}
                  ctx={ctx}
                />
              ))}
            </ul>
          ))}
      <TaskFooter ctx={ctx} />
    </>
  );
}

// ── row ──────────────────────────────────────────────────────────────

function TaskRow({ row, ctx }: { row: TaskRowView; ctx: TaskQueryIslandCtx }) {
  const { isLive, onToggleTask, onOpenLink } = ctx;

  return (
    <li className="cm-task-item" data-path={row.path} data-line={row.line}>
      <TaskCheckbox
        status={row.status}
        path={row.path}
        line={row.line}
        onToggle={isLive ? onToggleTask : undefined}
      />
      <span className="cm-task-body">
        <span className="cm-task-desc">
          {row.desc ? (
            row.desc
          ) : (
            <em>Untitled task</em>
          )}
        </span>
        {row.chips.length > 0 ? (
          <TaskChips chips={row.chips} />
        ) : null}
      </span>
      {row.link ? (
        <span className="cm-task-file">
          <a
            className="cm-task-backlink internal-link"
            href="#/"
            data-name={row.link.name}
            data-path={row.link.path}
            onClick={(e) => {
              e.preventDefault();
              onOpenLink?.(row.link!.name);
            }}
          >
            {row.link.name}
          </a>
        </span>
      ) : null}
      {isLive ? (
        <TaskRowActionsMenu
          path={row.path}
          line={row.line}
          link={row.link}
          ctx={ctx}
        />
      ) : null}
    </li>
  );
}

// ── checkbox ─────────────────────────────────────────────────────────

function TaskCheckbox({
  status,
  path,
  line,
  onToggle,
}: {
  status: string;
  path: string;
  line: string;
  onToggle?: (path: string, line: number) => void;
}) {
  const dataProps = {
    "data-status": status,
    "data-path": path,
    "data-line": line,
  };

  if (onToggle) {
    return (
      // eslint-disable-next-line basalt/no-raw-button-in-apps -- CSS-drawn task checkbox (shared cm-task-checkbox styling, focusable + clickable); shadcn Button can't render the box
      <button
        type="button"
        className="cm-task-checkbox"
        aria-label="Toggle task"
        {...dataProps}
        onClick={() => onToggle(path, Number(line))}
      />
    );
  }

  return <span className="cm-task-checkbox" {...dataProps} />;
}

// ── chips ────────────────────────────────────────────────────────────

function TaskChips({ chips }: { chips: TaskRowChip[] }) {
  return (
    <span className="cm-task-chips">
      {chips.map((chip) => (
        <span key={chip.text} className={`cm-task-chip ${chip.className}`}>
          {chip.text}
        </span>
      ))}
    </span>
  );
}

// ── row-menu ─────────────────────────────────────────────────────────

function TaskRowActionsMenu({
  path,
  line,
  link,
  ctx,
}: {
  path: string;
  line: string;
  link?: { name: string; path: string };
  ctx: TaskQueryIslandCtx;
}) {
  const { onToggleTask, onEditTask, onOpenLink } = ctx;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Task actions"
        className="flex size-6 cursor-pointer items-center justify-center rounded text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] data-[popup-open]:bg-[var(--sat-surface-3)] data-[popup-open]:text-[var(--sat-text-primary)]"
      >
        <IconDots />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onToggleTask ? (
          <DropdownMenuItem
            onClick={() => onToggleTask(path, Number(line))}
          >
            <IconCircleCheck />
            Toggle task
          </DropdownMenuItem>
        ) : null}
        {onEditTask ? (
          <DropdownMenuItem
            onClick={() => onEditTask(path, Number(line))}
          >
            <IconPencil />
            Edit…
          </DropdownMenuItem>
        ) : null}
        {link ? <DropdownMenuSeparator /> : null}
        {link ? (
          <DropdownMenuItem
            onClick={() => onOpenLink?.(link.name)}
          >
            <IconExternalLink />
            Open note
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── footer ───────────────────────────────────────────────────────────

function TaskFooter({ ctx }: { ctx: TaskQueryIslandCtx }) {
  const { result, parsed } = ctx;
  if (!result) return null;

  return (
    <>
      {!parsed.display.hideTaskCount ? (
        <div className="cm-task-footer">
          {result.total > result.rows.length
            ? `${result.rows.length} of ${result.total} tasks`
            : `${result.total} task${result.total === 1 ? "" : "s"}`}
        </div>
      ) : null}
      {parsed.unsupported.length > 0 ? (
        <div className="cm-task-unsupported">
          Unsupported: {parsed.unsupported.join(" · ")}
        </div>
      ) : null}
    </>
  );
}
