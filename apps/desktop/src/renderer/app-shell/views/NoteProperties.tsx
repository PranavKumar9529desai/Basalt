import { IconInfoCircle } from "@tabler/icons-react";
import { useActiveNoteStore } from "../../features/editor";
import { useActiveNoteTab } from "../../shared";

export function NoteProperties() {
  const activeNote = useActiveNoteStore((s) => s.activeNote);
  const activeNoteTab = useActiveNoteTab();

  return (
    <section className="h-44 shrink-0 overflow-auto border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-3 py-2">
      <div className="mb-2 flex items-center gap-1.5 text-[var(--sat-type-xs)] font-semibold uppercase tracking-wide text-[var(--sat-text-muted)]">
        <IconInfoCircle size={14} stroke={2} />
        Properties
      </div>
      {!activeNote ? (
        <p className="text-xs text-[var(--sat-text-muted)]">
          Select a note to view its properties.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5 text-xs">
          <PropertyRow label="Title" value={activeNote.name} />
          <PropertyRow label="Type" value={activeNoteTab?.viewType ?? "note"} />
          <PropertyRow
            label="Status"
            value={activeNoteTab?.isDirty ? "Unsaved changes" : "Saved"}
            accent={activeNoteTab?.isDirty}
          />
          <PropertyRow
            label="Mode"
            value={
              activeNoteTab?.viewMode === "reading" ? "Reading" : "Editing"
            }
          />
        </div>
      )}
    </section>
  );
}

function PropertyRow({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded px-1.5 py-0.5 hover:bg-[var(--sat-surface-3)] transition-colors">
      <span className="text-[var(--sat-type-md)] text-[var(--sat-text-muted)] shrink-0">
        {label}
      </span>
      <span
        className={
          accent
            ? "truncate text-[var(--sat-type-md)] text-[var(--sat-accent-primary)] font-medium"
            : "truncate text-[var(--sat-type-md)] text-[var(--sat-text-primary)]"
        }
      >
        {value}
      </span>
    </div>
  );
}
