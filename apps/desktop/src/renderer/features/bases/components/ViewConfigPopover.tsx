import { useState } from "react";
import { Icon, type IconName } from "@workspace/ui/components/icons";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
import { Toggle } from "@workspace/ui/components/ui/toggle";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
import {
  BASE_LAYOUT_DEFINITIONS,
  catalogPickerOptions,
  formatPropertyLabel,
  getLayoutDefinition,
} from "../lib/table";
import { BaseSourcePicker } from "./BaseSourcePicker";
import { ViewActionsMenu } from "./ViewActionsMenu";
import type {
  BaseLayoutId,
  BaseLayoutOptionField,
  BaseResult,
  ExtendedBaseConfigPatch,
} from "../types";

export interface ViewConfigPopoverProps {
  result: BaseResult | null;
  isFolder: boolean;
  isVirtualFolder: boolean;
  activeViewType: string;
  foldersFirst: boolean;
  onView: (name: string) => void;
  onLayoutChange?: (viewType: BaseLayoutId) => void;
  onToggleFoldersFirst?: () => void;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  onNotice: (message: string) => void;
}

export function ViewConfigPopover({
  result,
  isFolder,
  isVirtualFolder,
  activeViewType,
  foldersFirst,
  onView,
  onLayoutChange,
  onToggleFoldersFirst,
  patch,
  onNotice,
}: ViewConfigPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "configure" | "create">("list");
  const [targetView, setTargetView] = useState("");
  const [draftName, setDraftName] = useState("");
  const [newViewName, setNewViewName] = useState("");
  const [newViewLayout, setNewViewLayout] = useState<BaseLayoutId>("cards");
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const [imagePickerOpen, setImagePickerOpen] = useState(false);

  const views = result?.views ?? [result?.view ?? "Default view"];
  const currentView = result?.view ?? views[0] ?? "Default view";
  const currentLayout = getLayoutDefinition(activeViewType);
  const viewData = result?.view_data ?? {};

  const run = (change: ExtendedBaseConfigPatch) => {
    void patch(change).catch((err: unknown) => onNotice(String(err)));
  };

  const openConfigure = (viewName: string) => {
    setTargetView(viewName);
    setDraftName(viewName);
    setMode("configure");
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setMode("list");
      setLayoutPickerOpen(false);
      setImagePickerOpen(false);
    }
  };

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === targetView) return;
    run({ rename_view: { from: targetView, to: trimmed }, view: trimmed });
    if (targetView === currentView) {
      onView(trimmed);
    }
    setTargetView(trimmed);
  };

  const commitNewView = () => {
    const trimmed = newViewName.trim();
    if (!trimmed) return;
    run({ add_view: { name: trimmed, type: newViewLayout }, view: trimmed });
    onView(trimmed);
    setNewViewName("");
    setNewViewLayout("cards");
    setOpen(false);
    setMode("list");
  };

  const handleSelectLayout = (nextId: BaseLayoutId) => {
    setLayoutPickerOpen(false);
    if (isVirtualFolder) {
      onLayoutChange?.(nextId);
      return;
    }
    run({ view: targetView || currentView, view_type: nextId });
  };

  const renderOptionField = (field: BaseLayoutOptionField) => {
    if (field.folderOnly && !isFolder) return null;
    if (field.kind === "toggle") {
      return (
        <div key={field.key} className="flex items-center justify-between gap-3 py-1">
          <span className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">{field.label}</span>
          <Toggle
            size="xs"
            aria-label={field.label}
            pressed={foldersFirst}
            onPressedChange={() =>
              isVirtualFolder
                ? onToggleFoldersFirst?.()
                : run({ view: targetView || currentView, view_data: { [field.key]: !foldersFirst } })
            }
          >
            {foldersFirst ? "On" : "Off"}
          </Toggle>
        </div>
      );
    }
    if (field.kind === "select" && field.options) {
      const currentVal = String(viewData[field.key] ?? field.options[0]?.value ?? "");
      return (
        <div key={field.key} className="flex items-center justify-between gap-3 py-1">
          <span className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">{field.label}</span>
          <SegmentedControl
            name={`view-field-${field.key}`}
            aria-label={field.label}
            value={currentVal}
            onValueChange={(next) =>
              run({ view: targetView || currentView, view_data: { [field.key]: next } })
            }
            className="rounded-[var(--sat-radius-sm)]"
          >
            {field.options.map((opt) => {
              const item = (
                <SegmentedControlItem
                  key={opt.value}
                  value={opt.value}
                  aria-label={opt.label}
                  className={opt.icon ? "px-1.5" : undefined}
                >
                  {opt.icon ? <Icon name={opt.icon} size={14} /> : opt.label}
                </SegmentedControlItem>
              );
              if (!opt.icon) return item;
              return (
                <Tooltip key={opt.value}>
                  <TooltipTrigger render={item} />
                  <TooltipContent>{opt.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </SegmentedControl>
        </div>
      );
    }
    if (field.kind === "property") {
      const currentProp = typeof viewData[field.key] === "string" ? viewData[field.key] : "";
      return (
        <div key={field.key} className="flex items-center justify-between gap-3 py-1">
          <span className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">{field.label}</span>
          <Popover open={imagePickerOpen} onOpenChange={setImagePickerOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 w-36 justify-between"
                />
              }
            >
              <span className="truncate">{currentProp ? formatPropertyLabel(String(currentProp), result) : field.placeholder ?? "None"}</span>
              <Icon name="chevron-down" size={12} className="shrink-0" />
            </PopoverTrigger>
            <PopoverContent align="end" className="p-0">
              <SearchablePicker
                className="py-1.5"
                options={[{ id: "", label: "None" }, ...catalogPickerOptions(result)]}
                selectedId={String(currentProp)}
                searchPlaceholder="Find property…"
                listLabel={field.label}
                onSelect={(opt) => {
                  setImagePickerOpen(false);
                  run({ view: targetView || currentView, view_data: { [field.key]: opt.id || null } });
                }}
                onEscape={() => setImagePickerOpen(false)}
              />
            </PopoverContent>
          </Popover>
        </div>
      );
    }
    const rawVal = field.key === "limit" ? result?.view_state.limit || "" : viewData[field.key] ?? "";
    return (
      <div key={field.key} className="flex items-center justify-between gap-3 py-1">
        <Label htmlFor={`view-opt-${field.key}`} className="shrink-0 whitespace-nowrap sat-type-compact font-normal text-[var(--sat-text-secondary)]">
          {field.label}
        </Label>
        <Input
          id={`view-opt-${field.key}`}
          type="number"
          min={field.min}
          max={field.max}
          step={field.step}
          defaultValue={String(rawVal)}
          placeholder={field.placeholder}
          className="h-7 w-36 sat-type-compact"
          onBlur={(event) => {
            const parsed = Number.parseFloat(event.target.value);
            const nextVal = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
            run(
              field.key === "limit"
                ? { view: targetView || currentView, limit: nextVal }
                : { view: targetView || currentView, view_data: { [field.key]: nextVal } },
            );
          }}
        />
      </div>
    );
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="View switcher"
          />
        }
      >
        <Icon name={currentLayout.icon} size={14} />
        <span className="max-w-36 truncate">{currentView}</span>
        <Icon name="chevron-down" size={12} />
      </PopoverTrigger>
      <PopoverContent align="start" className="p-0">
        {mode === "list" && (
          <SearchablePicker
            className="py-1.5"
            options={views.map((viewName) => ({
              id: viewName,
              label: viewName,
              icon: (viewName === currentView
                ? currentLayout.icon
                : "layout-grid") as IconName,
              hasSubView: !isVirtualFolder,
            }))}
            selectedId={currentView}
            searchLabel="Search views"
            searchPlaceholder="Search…"
            listLabel="Views"
            onSelect={(opt) => {
              onView(opt.id);
              setOpen(false);
            }}
            onDrillDown={(opt) => openConfigure(opt.id)}
            footerActions={
              isVirtualFolder
                ? [
                    {
                      id: "configure-current",
                      label: "Configure view",
                      icon: "settings",
                      onSelect: () => openConfigure(currentView),
                    },
                  ]
                : [
                    {
                      id: "add-view",
                      label: "Add view",
                      icon: "plus",
                      onSelect: () => setMode("create"),
                    },
                  ]
            }
            onEscape={() => setOpen(false)}
          />
        )}

        {mode === "create" && (
          <div className="flex flex-col gap-2 p-1">
            <div className="flex items-center justify-between gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setMode("list")}
              >
                <Icon name="chevron-left" size={14} />
                <span>Add view</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Close"
                onClick={() => setOpen(false)}
              >
                <Icon name="close" size={12} />
              </Button>
            </div>
            <Input
              aria-label="New view name"
              placeholder="View name"
              value={newViewName}
              onChange={(event) => setNewViewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") commitNewView();
              }}
              className="h-7 sat-type-compact"
            />
            <div className="flex items-center gap-1">
              <SegmentedControl
                name="new-view-layout"
                aria-label="New view layout"
                value={newViewLayout}
                onValueChange={setNewViewLayout}
              >
                {BASE_LAYOUT_DEFINITIONS.map((def) => (
                  <SegmentedControlItem key={def.id} value={def.id}>
                    <Icon name={def.icon} size={12} />
                    <span>{def.label}</span>
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
            <Button
              type="button"
              variant="default"
              size="xs"
              disabled={!newViewName.trim()}
              onClick={commitNewView}
            >
              Create view
            </Button>
          </div>
        )}

        {mode === "configure" && (
          <div className="flex w-[264px] flex-col gap-2 p-1">
            <div className="flex items-center justify-between gap-1 border-b border-[var(--sat-layout-border)] pb-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setMode("list")}
              >
                <Icon name="chevron-left" size={14} />
                <span>Configure view</span>
              </Button>
              <div className="flex items-center gap-0.5">
                {!isVirtualFolder && (
                  <ViewActionsMenu
                    viewName={targetView}
                    deleteDisabled={views.length <= 1}
                    onDuplicate={() => {
                      const copyName = `${targetView} copy`;
                      run({
                        duplicate_view: { from: targetView, to: copyName },
                        view: copyName,
                      });
                      onView(copyName);
                      setOpen(false);
                    }}
                    onDelete={() => {
                      run({ delete_view: targetView });
                      setOpen(false);
                    }}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Close"
                  onClick={() => setOpen(false)}
                >
                  <Icon name="close" size={12} />
                </Button>
              </div>
            </div>

            {!isVirtualFolder && (
              <div className="flex items-center justify-between gap-3 py-0.5">
                <Label
                  htmlFor="configure-view-name"
                  className="shrink-0 whitespace-nowrap sat-type-compact font-normal text-[var(--sat-text-secondary)]"
                >
                  Name
                </Label>
                <Input
                  id="configure-view-name"
                  aria-label="View name"
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") commitRename();
                  }}
                  className="h-7 w-36 sat-type-compact"
                />
              </div>
            )}

            {!isFolder && (
              <BaseSourcePicker
                source={result?.source ?? "files"}
                onSelect={(next) => run({ source: next === "files" ? null : next })}
              />
            )}

            <div className="flex items-center justify-between gap-3 py-0.5">
              <span className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">
                Layout
              </span>
              <Popover open={layoutPickerOpen} onOpenChange={setLayoutPickerOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      aria-label="Layout selector"
                      className="h-7 w-36 justify-between"
                    />
                  }
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <Icon name={currentLayout.icon} size={12} className="shrink-0" />
                    <span className="truncate">{currentLayout.label}</span>
                  </span>
                  <Icon name="chevron-down" size={12} className="shrink-0" />
                </PopoverTrigger>
                <PopoverContent align="end" className="p-0">
                  <SearchablePicker
                    className="py-1.5"
                    options={BASE_LAYOUT_DEFINITIONS.map((def) => ({
                      id: def.id,
                      label: def.label,
                      icon: def.icon,
                    }))}
                    selectedId={currentLayout.id}
                    searchPlaceholder="Layout…"
                    listLabel="Layout"
                    onSelect={(opt) => handleSelectLayout(opt.id as BaseLayoutId)}
                    onEscape={() => setLayoutPickerOpen(false)}
                  />
                </PopoverContent>
              </Popover>
            </div>

            <div className="flex flex-col gap-0.5 border-t border-[var(--sat-layout-border)] pt-1.5">
              {currentLayout.getViewOptions().map(renderOptionField)}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
