import { Icon } from "@workspace/ui/components/icons";
import { useEffect, useState } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu as MenuRoot,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from "@workspace/ui/components/ui/context-menu";
import { editorControllerRegistry } from "../lib/registry";
import {
  choosePasteAs,
  dismissPasteAsPicker,
  dismissPasteWarning,
  getPasteOutcome,
  getPendingPasteAs,
  pasteChooserOptions,
  pasteProvenanceLabel,
  subscribePasteAsPicker,
  visiblePasteWarnings,
} from "../lib/pasteAsPicker";

/**
 * The paste point, read at render: the active pane's cursor is where the last
 * paste landed. `null` when no editor is mounted (then nothing is shown).
 */
function livePastePoint(): { x: number; y: number } | null {
  // Split layouts mount several editors; the warning belongs to the one the user
  // is typing in, not whichever the registry happens to visit first.
  let focused: { x: number; y: number } | null = null;
  let fallback: { x: number; y: number } | null = null;
  editorControllerRegistry.forEach((controller) => {
    const view = controller.getView();
    if (!view) return;
    const rect = view.coordsAtPos(view.state.selection.main.head);
    if (!rect) return;
    const point = { x: rect.left, y: rect.bottom + 4 };
    if (view.hasFocus) focused ??= point;
    else fallback ??= point;
  });
  return focused ?? fallback;
}

/**
 * Non-blocking paste warnings, attached to the paste point. One line per
 * failure kind, dismissible, cleared by the next paste. Never a toast queue:
 * it reuses this widget's anchor and disappears with the paste.
 */
function PasteWarnings() {
  const warnings = visiblePasteWarnings();
  if (warnings.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 px-1.5 py-1">
      {warnings.map((warning) => (
        <output
          key={warning.id}
          className="flex items-start gap-1 sat-type-compact text-[var(--sat-text-muted)]"
        >
          <span className="flex-1">{warning.text}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss paste warning"
            onClick={() => dismissPasteWarning(warning.id)}
            className="shrink-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          >
            <Icon name="x" />
          </Button>
        </output>
      ))}
    </div>
  );
}

/** Managed ContextMenu anchored at the paste point.  Rendered once globally
 *  (Overlays.tsx) — the module store ensures only one pane is active at a time.
 *  Also the single anchor for paste warnings when no chooser is open.
 *
 *  `showProvenance` is the shell's `pasteShowProvenance` setting: this feature
 *  may not import the settings feature, so the shell hands it in. */
export function PasteAsPicker({ showProvenance = true }: { showProvenance?: boolean }) {
  const [, rerender] = useState(0);

  useEffect(() => {
    return subscribePasteAsPicker(() => rerender((c) => c + 1));
  }, []);

  const pending = getPendingPasteAs();
  const outcome = getPasteOutcome();
  const provenance = showProvenance
    ? pasteProvenanceLabel(outcome?.sourceUrl)
    : null;
  const warnings = visiblePasteWarnings();
  // Read per render: warnings have no request to anchor to, so they follow the
  // caret — the paste point — like the chooser does.
  const point = pending?.request.anchor ?? livePastePoint();
  if (!point) return null;
  const anchor = {
    getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0),
  };

  // Nothing to choose, but a warning to report (media failed, widget kept as
  // Markdown): show it at the paste point instead of swallowing it.
  if (!pending) {
    if (warnings.length === 0) return null;
    return (
      <MenuRoot
        open
        onOpenChange={(open) => {
          if (open) return;
          for (const warning of warnings) dismissPasteWarning(warning.id);
        }}
      >
        <ContextMenuContent anchor={anchor} className="min-w-[200px]">
          <PasteWarnings />
        </ContextMenuContent>
      </MenuRoot>
    );
  }

  const options = pasteChooserOptions(pending.request, outcome);

  return (
    <MenuRoot
      open
      onOpenChange={(open) => {
        // Escape / click-away: the default paste stands untouched.
        if (!open) dismissPasteAsPicker();
      }}
    >
      <ContextMenuContent anchor={anchor} className="min-w-[200px]">
        {provenance && (
          <div
            role="note"
            className="px-1.5 py-1 sat-type-compact text-[var(--sat-text-muted)]"
          >
            {provenance}
          </div>
        )}
        {options.map((opt) => (
          <ContextMenuItem key={opt.id} onClick={() => choosePasteAs(opt.id)}>
            {opt.label}
            {opt.isDefault && (
              <span className="ml-auto text-[var(--sat-text-secondary)]">
                default
              </span>
            )}
          </ContextMenuItem>
        ))}
        <ContextMenuSeparator />
        <ContextMenuItem onClick={dismissPasteAsPicker}>
          Revert to default paste
        </ContextMenuItem>
        <PasteWarnings />
      </ContextMenuContent>
    </MenuRoot>
  );
}
