# UI Adapter Documentation Index

Each non-internal adapter under `packages/ui/src/components/ui/` has a doc file
at `docs/ui/adapters/<name>.md` and a row here. `check:ui-docs` enforces both
directions: every adapter is documented, and every identifier in the Exports
column is exported by the source.

| Adapter | Exports |
| --- | --- |
| accordion | Accordion, AccordionHeader, AccordionHeaderProps, AccordionItem, AccordionItemProps, AccordionItemStateProps, AccordionPanel, AccordionPanelProps, AccordionProps, AccordionStateProps, AccordionTrigger, AccordionTriggerProps, AccordionValueChangeReason, createAccordionController |
| alert-dialog | AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogCloseProps, AlertDialogCloseStateProps, AlertDialogContent, AlertDialogContentProps, AlertDialogDescription, AlertDialogStateProps, AlertDialogTitle, createAlertDialogController, createConfirm |
| autocomplete | Autocomplete, AutocompleteClear, AutocompleteClearProps, AutocompleteContent, AutocompleteContentProps, AutocompleteContentStateProps, AutocompleteEmpty, AutocompleteEmptyProps, AutocompleteEmptyStateProps, AutocompleteGroup, AutocompleteGroupLabel, AutocompleteGroupLabelProps, AutocompleteGroupProps, AutocompleteInput, AutocompleteInputProps, AutocompleteInputStateProps, AutocompleteItem, AutocompleteItemData, AutocompleteItemIcon, AutocompleteItemIconProps, AutocompleteItemProps, AutocompleteItemStateProps, AutocompleteItemText, AutocompleteItemTextProps, AutocompleteLabel, AutocompleteLabelProps, AutocompleteList, AutocompleteListProps, AutocompleteListStateProps, AutocompleteProps, AutocompleteSeparator, AutocompleteSeparatorProps, AutocompleteSubmitDetails, AutocompleteTrigger, AutocompleteTriggerProps, AutocompleteValueChangeDetails |
| badge | Badge |
| button | Button, ButtonProps, ButtonStateProps, UnstyledButton, UnstyledButtonProps |
| calendar | Calendar, CalendarClassNames, CalendarDayButtonProps, CalendarDayInfo, CalendarMode, CalendarMonthChangeReason, CalendarProps, CalendarUnavailable, CalendarValue, CalendarValueChangeReason, createCalendarController |
| checkbox | Checkbox, CheckboxCheckedChangeReason, CheckboxIndicatorProps, CheckboxRootProps, CheckboxStateProps, createCheckboxController |
| combobox | Combobox, ComboboxChip, ComboboxChipProps, ComboboxChipRemove, ComboboxChipRemoveProps, ComboboxChips, ComboboxChipsProps, ComboboxContent, ComboboxContentProps, ComboboxCreate, ComboboxCreateProps, ComboboxEmpty, ComboboxEmptyProps, ComboboxInput, ComboboxInputProps, ComboboxItem, ComboboxItemData, ComboboxItemIndicator, ComboboxItemIndicatorProps, ComboboxItemProps, ComboboxItemText, ComboboxItemTextProps, ComboboxList, ComboboxListProps, ComboboxProps, ComboboxTrigger, ComboboxTriggerProps, ComboboxValue, ComboboxValueProps |
| context-menu | ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger, ContextMenuTriggerStateProps, createMenuController |
| dialog | Dialog, DialogClose, DialogCloseProps, DialogContent, DialogContentProps, DialogContentStateProps, DialogDescription, DialogDescriptionProps, DialogFinalFocus, DialogFooter, DialogHeader, DialogInitialFocus, DialogOpenChangeDetails, DialogOpenChangeReason, DialogProps, DialogTitle, DialogTitleProps, createDialogController |
| dialog-frame | DialogFrame, DialogFrameProps |
| dropdown-menu | DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, MenuCheckedChangeDetails, MenuOpenChangeDetails, MenuOpenChangeReason, MenuValueChangeDetails, createMenuController |
| input | Input, InputClear, InputClearProps, InputGroup, InputGroupProps, InputGroupSize, InputProps, InputStateProps, InputValueChangeReason, createInputController |
| input-clear-button | InputClearButton, InputClearButtonProps, InputClearGlyph |
| label | Label, LabelProps |
| menu-shared | MenuCheckboxItemAdapter, MenuCheckboxItemAdapterProps, MenuCheckedChangeDetails, MenuContentAdapter, MenuContentAdapterProps, MenuGroupAdapter, MenuGroupAdapterProps, MenuItemAdapter, MenuItemAdapterProps, MenuLabelAdapter, MenuLabelAdapterProps, MenuOpenChangeDetails, MenuOpenChangeReason, MenuRadioGroupAdapter, MenuRadioGroupAdapterProps, MenuRadioItemAdapter, MenuRadioItemAdapterProps, MenuRootAdapter, MenuRootAdapterProps, MenuSeparatorAdapter, MenuSeparatorAdapterProps, MenuShortcutAdapter, MenuShortcutAdapterProps, MenuSubAdapter, MenuSubAdapterProps, MenuSubContentAdapter, MenuSubTriggerAdapter, MenuSubTriggerAdapterProps, MenuTriggerStateProps, MenuValueChangeDetails |
| popover | Popover, PopoverContent, PopoverContentProps, PopoverOpenChangeDetails, PopoverOpenChangeReason, PopoverProps, PopoverTrigger, PopoverTriggerProps, PopoverTriggerStateProps, createPopoverController |
| popup-surface | PopupSurface, PopupSurfaceProps |
| progress | Progress, ProgressIndicator, ProgressIndicatorProps, ProgressLabel, ProgressPartProps, ProgressProps, ProgressStateProps, ProgressTrack, ProgressTrackProps, ProgressValue, ProgressValueStateProps |
| scroll-area | ScrollArea, ScrollAreaProps, ScrollAreaStateProps, ScrollAreaVisibility, ScrollBarProps, createScrollAreaController |
| search-input | SearchInput, SearchInputProps |
| segmented-control | SegmentedControl, SegmentedControlIndicator, SegmentedControlIndicatorProps, SegmentedControlIndicatorStateProps, SegmentedControlItem, SegmentedControlItemProps, SegmentedControlItemStateProps, SegmentedControlOrientation, SegmentedControlProps, SegmentedControlSize, SegmentedControlStateProps, SegmentedControlValueChangeReason, createSegmentedControlController |
| select | ListHighlightDetails, Select, SelectClear, SelectClearProps, SelectClearStateProps, SelectContent, SelectContentProps, SelectContentStateProps, SelectGroup, SelectGroupLabel, SelectGroupLabelProps, SelectGroupProps, SelectItem, SelectItemData, SelectItemIndicator, SelectItemIndicatorProps, SelectItemIndicatorStateProps, SelectItemProps, SelectItemStateProps, SelectItemText, SelectItemTextProps, SelectItemTextStateProps, SelectLabel, SelectLabelProps, SelectOpenChangeReason, SelectProps, SelectSeparator, SelectSeparatorProps, SelectTrigger, SelectTriggerProps, SelectTriggerStateProps, SelectValue, SelectValueChangeReason, SelectValueProps, SelectValueStateProps, createSelectController |
| separator | Separator, SeparatorProps, SeparatorStateProps |
| slider | Slider, SliderControlProps, SliderIndicatorProps, SliderRootProps, SliderStateProps, SliderThumbProps, SliderThumbStateProps, SliderTrackProps, SliderValueChangeDetails, SliderValueChangeReason, SliderValueCommitDetails, createSliderController |
| spinner | Spinner, SpinnerProps |
| switch | Switch, SwitchCheckedChangeReason, SwitchRootProps, SwitchStateProps, SwitchThumbProps, createSwitchController |
| tabs | Tabs, TabsIndicator, TabsIndicatorProps, TabsIndicatorStateProps, TabsList, TabsListProps, TabsListStateProps, TabsProps, TabsStateProps, TabsTrigger, TabsTriggerProps, TabsTriggerStateProps, TabsValueChangeReason, createTabsController |
| textarea | Textarea, TextareaProps, TextareaStateProps |
| toggle | Toggle, ToggleGroup, ToggleGroupProps, ToggleGroupStateProps, ToggleGroupValueChangeReason, ToggleIcon, ToggleIconProps, ToggleIconStateProps, TogglePressedChangeReason, ToggleProps, ToggleSize, ToggleStateProps, createToggleController, createToggleGroupController |
| tooltip | Tooltip, TooltipContent, TooltipContentProps, TooltipContentStateProps, TooltipOpenChangeReason, TooltipProps, TooltipTrigger, TooltipTriggerProps, TooltipTriggerStateProps, createTooltipController |
