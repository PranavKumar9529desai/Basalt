import { useState } from "react";
import { Icon, type IconName } from "@workspace/ui/components/icons";
import { SearchablePicker } from "@workspace/ui/components/searchable-picker";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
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
  collectAvailableProperties,
  formatPropertyLabel,
  getLayoutDefinition,
} from "../lib/table";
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
  const availableProps = collectAvailableProperties(result);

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
          <Button
            type="button"
            variant={foldersFirst ? "secondary" : "ghost"}
            size="xs"
            aria-pressed={foldersFirst}
            onClick={() =>
              isVirtualFolder
                ? onToggleFoldersFirst?.()
                : run({ view: targetView || currentView, view_data: { [field.key]: !foldersFirst } })
            }
          >
            {foldersFirst ? "On" : "Off"}
          </Button>
        </div>
      );
    }
    if (field.kind === "select" && field.options) {
      const currentVal = String(viewData[field.key] ?? field.options[0]?.value ?? "");
      return (
        <div key={field.key} className="flex items-center justify-between gap-3 py-1">
          <span className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">{field.label}</span>
          <div className="inline-flex items-center gap-0.5 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-0.5">
            {field.options.map((opt) => {
              const active = currentVal === opt.value;
              const button = (
                <Button
                  key={opt.value}
                  type="button"
                  variant={active ? "secondary" : "ghost"}
                  size={opt.icon ? "icon-xs" : "xs"}
                  aria-label={opt.label}
                  aria-pressed={active}
                  className={opt.icon ? "h-6 w-7" : "h-6 px-2"}
                  onClick={() => run({ view: targetView || currentView, view_data: { [field.key]: opt.value } })}
                >
                  {opt.icon ? <Icon name={opt.icon} size={14} /> : opt.label}
                </Button>
              );
              if (!opt.icon) return button;
              return (
                <Tooltip key={opt.value}>
                  <TooltipTrigger render={button} />
                  <TooltipContent>{opt.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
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
            <PopoverContent align="end" className="p-1.5">
              <SearchablePicker
                options={[{ id: "", label: "None" }, ...availableProps.map((prop) => ({ id: prop, label: formatPropertyLabel(prop, result) }))]}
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
        <label htmlFor={`view-opt-${field.key}`} className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]">
          {field.label}
        </label>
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
      <PopoverContent align="start" className="p-1.5">
        {mode === "list" && (
          <SearchablePicker
            options={views.map((viewName) => ({
              id: viewName,
              label: viewName,
              icon: (viewName === currentView
                ? currentLayout.icon
                : "layout-grid") as IconName,
              hasSubView: !isVirtualFolder,
            }))}
            selectedId={currentView}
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
              {BASE_LAYOUT_DEFINITIONS.map((def) => (
                <Button
                  key={def.id}
                  type="button"
                  variant={newViewLayout === def.id ? "secondary" : "ghost"}
                  size="xs"
                  onClick={() => setNewViewLayout(def.id)}
                >
                  <Icon name={def.icon} size={12} />
                  <span>{def.label}</span>
                </Button>
              ))}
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
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="View actions"
                        />
                      }
                    >
                      <span>⋮</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => {
                          const copyName = `${targetView} copy`;
                          run({
                            duplicate_view: { from: targetView, to: copyName },
                            view: copyName,
                          });
                          onView(copyName);
                          setOpen(false);
                        }}
                      >
                        Duplicate view
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={views.length <= 1}
                        onClick={() => {
                          run({ delete_view: targetView });
                          setOpen(false);
                        }}
                      >
                        Delete view
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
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
                <label
                  htmlFor="configure-view-name"
                  className="shrink-0 whitespace-nowrap sat-type-compact text-[var(--sat-text-secondary)]"
                >
                  Name
                </label>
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
                <PopoverContent align="end" className="p-1.5">
                  <SearchablePicker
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
