import {
  HighlightedText,
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
  PaletteVirtualList,
  usePaletteController,
} from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { basenameWithoutMd } from "@workspace/ui";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { insertTemplate } from "../lib/commands";
import { filterTemplates, useTemplatePickerStore } from "../store";

import { useShallow } from "zustand/react/shallow";
function TemplateRow({
  id,
  name,
  query,
  isSelected,
  onClick,
}: {
  id: string;
  name: string;
  query: string;
  isSelected: boolean;
  onClick: () => void;
}) {
  const displayName = basenameWithoutMd(name);
  return (
    <Button
      id={id}
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- row is a Button for styling; the listbox owns focus
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      tabIndex={-1}
      className={[
        "w-full justify-start gap-2.5 px-4 py-2 h-auto rounded-md",
        isSelected
          ? "bg-accent text-accent-foreground *:[svg]:text-accent-foreground"
          : "",
      ].join(" ")}
      onClick={onClick}
    >
      <span className="sat-type-body font-medium truncate">
        <HighlightedText text={displayName} query={query} />
      </span>
    </Button>
  );
}

/**
 * Template picker modal (ADR-046). Lists templates from the configured
 * template folder; confirming inserts the expanded template at the cursor in
 * the active editor.
 */
export function TemplatePicker() {
  const { isOpen, templates, isLoading, error, close } =
    useTemplatePickerStore(
      useShallow((s) => ({
        isOpen: s.isOpen,
        templates: s.templates,
        isLoading: s.isLoading,
        error: s.error,
        close: s.close,
      })),
    );

  const inputRef = useRef<HTMLInputElement>(null);

  const getItems = useCallback(
    (query: string) => filterTemplates(templates, query),
    [templates],
  );
  // Confirm semantics: close first, then insert (fire-and-forget).
  const confirm = useCallback(
    (name: string) => {
      close();
      void insertTemplate(name);
    },
    [close],
  );
  const controller = usePaletteController({
    open: isOpen,
    getItems,
    onSelect: confirm,
    onClose: close,
  });
  const items = useMemo(() => [...controller.items], [controller.items]);

  // Focus input when modal opens.
  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  return (
    <PaletteShell
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      maxWidth="sm:max-w-[600px]"
    >
      <PaletteShellHeader
        inputRef={inputRef}
        value={controller.query}
        onChange={(e) => controller.setQuery(e.target.value)}
        onKeyDown={controller.onKeyDown}
        placeholder="Insert template…"
        isLoading={isLoading}
        inputProps={{
          role: "combobox",
          "aria-expanded": controller.items.length > 0,
          "aria-controls": "template-picker-results",
          "aria-activedescendant": controller.items[controller.selectedIndex]
            ? `template-picker-results-item-${controller.selectedIndex}`
            : undefined,
          "aria-autocomplete": "list",
        }}
      />
      {!error && !isLoading && controller.items.length > 0 ? (
        <PaletteVirtualList
          items={items}
          selectedIndex={controller.selectedIndex}
          getItemKey={(name) => name}
          onSelect={controller.onSelectItem}
          id="template-picker-results"
          ariaLabel="Templates"
          maxHeight={320}
          renderItem={(name, isSelected, optionId, onSelect) => (
            <TemplateRow
              id={optionId}
              name={name}
              query={controller.query}
              isSelected={isSelected}
              onClick={onSelect}
            />
          )}
        />
      ) : (
        <div
          id="template-picker-results"
          // Virtualized rows require an ARIA listbox container rather than native select.
          // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows need a listbox container; no native equivalent scales
          role="listbox"
          aria-label="Templates"
          className="max-h-[320px] overflow-y-auto px-2"
        >
          {error ? (
            <p className="px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
              {error}
            </p>
          ) : isLoading ? null : (
            <p className="px-4 py-3 sat-type-body text-[var(--sat-text-muted)]">
              No templates yet — add Markdown files to your template folder
            </p>
          )}
        </div>
      )}

      <PaletteShellFooter />
    </PaletteShell>
  );
}