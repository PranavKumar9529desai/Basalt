import { Icon } from "@workspace/ui/components/icons";

export function ChevronRight({ className }: { className?: string }) {
  return (
    <Icon
      name="chevron-right"
      size={12}
      stroke={1.5}
      aria-hidden="true"
      className={className}
    />
  );
}

export function FolderIcon() {
  return (
    <Icon
      name="folder"
      size={14}
      stroke={1.2}
      aria-hidden="true"
      className="shrink-0 text-[var(--sat-text-muted)]"
    />
  );
}

export function FileIcon() {
  return (
    <Icon
      name="file-text"
      size={13}
      stroke={1}
      aria-hidden="true"
      className="shrink-0 text-[var(--sat-text-muted)]"
    />
  );
}

export function CanvasIcon({ className }: { className?: string }) {
  return (
    <Icon name="artboard"
      size={14}
      stroke={2}
      aria-hidden="true"
      className={
        className ?? "shrink-0 text-[var(--sat-accent-primary,#6366f1)]"
      }
    />
  );
}

export function DrawingIcon({ className }: { className?: string }) {
  return (
    <Icon name="pencil"
      size={14}
      stroke={2}
      aria-hidden="true"
      className={
        className ?? "shrink-0 text-[var(--sat-accent-primary,#6366f1)]"
      }
    />
  );
}

export function KanbanIcon({ className }: { className?: string }) {
  return (
    <Icon name="layout-kanban"
      size={14}
      stroke={2}
      aria-hidden="true"
      className={
        className ?? "shrink-0 text-[var(--sat-accent-primary,#6366f1)]"
      }
    />
  );
}

export function CalendarIcon({ className }: { className?: string }) {
  return (
    <Icon name="calendar"
      size={14}
      stroke={2}
      aria-hidden="true"
      className={
        className ?? "shrink-0 text-[var(--sat-accent-primary,#6366f1)]"
      }
    />
  );
}
