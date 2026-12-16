import { Icon } from "@workspace/ui/components/icons";

interface ExternalDropOverlayProps {
  label: string;
}

/** Full-surface cue shown while OS files hover a folder grid or list. */
export function ExternalDropOverlay({ label }: ExternalDropOverlayProps) {
  return (
    <div
      data-external-drop-overlay="true"
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-[var(--sat-radius-xl)] border-2 border-dashed border-[var(--sat-accent-primary)] bg-[var(--sat-surface-1)]/85 backdrop-blur-[2px]"
    >
      <div className="flex items-center gap-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-4 py-2 sat-type-compact text-[var(--sat-text-primary)] shadow-md">
        <Icon
          name="folder"
          size={14}
          className="text-[var(--sat-accent-primary)]"
        />
        <span>{label}</span>
      </div>
    </div>
  );
}
