import { useCallback, useDeferredValue, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { commandService, fuzzyMatch, type CommandPaletteOption, type CommandPaletteStep } from "@workspace/commands";
import type { CommandItemProps } from "@workspace/ui/components/command-palette";

interface ActiveStep {
  commandId: string;
  step: CommandPaletteStep;
}

interface LoadedStep {
  activeStep: ActiveStep | null;
  items: CommandPaletteOption[];
  error?: string;
  isLoading: boolean;
}

export function useCommandPaletteSteps(
  isOpen: boolean,
  getRootItems: (query: string) => CommandItemProps[],
  onRootSelect: (item: CommandItemProps) => CommandPaletteStep | undefined,
  onComplete: (commandId: string) => void,
  onClose: () => void,
  initialCommandId?: string | null,
) {
  const [stepStack, setStepStack] = useState<ActiveStep[]>([]);
  const [loaded, setLoaded] = useState<LoadedStep>({ activeStep: null, items: [], isLoading: false });
  const [query, setQueryState] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const current = stepStack[stepStack.length - 1];
  const stepItems = useMemo(
    () => (current && loaded.activeStep === current ? loaded.items : []),
    [current, loaded.activeStep, loaded.items],
  );

  useEffect(() => {
    if (!isOpen) {
      setStepStack([]);
      setLoaded({ activeStep: null, items: [], isLoading: false });
      setQueryState("");
      setSelectedIndex(0);
      return;
    }
    // Open straight into a command's picker step (e.g. "Change Vault"), the
    // same surface the user would reach by selecting that command from root.
    if (!initialCommandId) return;
    const step = commandService.getPaletteStep(initialCommandId);
    if (!step) return;
    setStepStack([{ step, commandId: initialCommandId }]);
    setQueryState("");
    setSelectedIndex(0);
  }, [isOpen, initialCommandId]);

  useEffect(() => {
    if (!isOpen || !current) return;
    let active = true;
    setLoaded({ activeStep: current, items: [], isLoading: true });
    void Promise.resolve(current.step.loadItems()).then((items) => {
      if (active) setLoaded({ activeStep: current, items, isLoading: false });
    }).catch((error: unknown) => {
      if (active) setLoaded({ activeStep: current, items: [], error: String(error), isLoading: false });
    });
    return () => { active = false; };
  }, [current, isOpen]);

  const items: CommandItemProps[] = useMemo(() => {
    if (current) {
      const visible = current.step.inputMode
        ? stepItems.map((item) => ({ item, indices: [] as number[] }))
        : fuzzyMatch(stepItems, deferredQuery, (item) => item.name);
      return visible.map(({ item, indices }) => ({
        id: item.id,
        name: item.name,
        icon: item.icon,
        category: item.category,
        badge: item.badge,
        isRecent: item.isRecent,
        indices,
      }));
    }
    return isOpen ? getRootItems(deferredQuery) : [];
  }, [current, deferredQuery, getRootItems, isOpen, stepItems]);

  const setQuery = useCallback((value: string) => {
    setQueryState(value);
    setSelectedIndex(0);
  }, []);

  const pushStep = useCallback((step: CommandPaletteStep, commandId: string) => {
    setStepStack((stack) => [...stack, { step, commandId }]);
    setQuery("");
  }, [setQuery]);

  const popStep = useCallback(() => {
    setStepStack((stack) => stack.slice(0, -1));
    setQuery("");
  }, [setQuery]);

  const selectItem = useCallback(async (selected: CommandItemProps) => {
    if (!current) {
      const step = onRootSelect(selected);
      if (step) pushStep(step, selected.id);
      return;
    }
    const option = stepItems.find((item) => item.id === selected.id);
    if (!option) return;
    try {
      const nextStep = await option.onSelect(query);
      if (nextStep) pushStep(nextStep, current.commandId);
      else onComplete(current.commandId);
    } catch (error) {
      setLoaded({ activeStep: current, items: [], error: String(error), isLoading: false });
    }
  }, [current, onComplete, onRootSelect, pushStep, query, stepItems]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length) setSelectedIndex((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const selected = items[selectedIndex];
      if (selected) void selectItem(selected);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (current) popStep();
      else onClose();
    } else if (event.key === "Backspace" && !query && current) {
      event.preventDefault();
      popStep();
    }
  }, [current, items, onClose, popStep, query, selectItem, selectedIndex]);

  return {
    items,
    query,
    setQuery,
    selectedIndex,
    onSelect: selectItem,
    onKeyDown,
    isLoading: current !== undefined && loaded.activeStep === current && loaded.isLoading,
    placeholder: current?.step.placeholder,
    emptyText: loaded.error ?? current?.step.emptyText,
  };
}
