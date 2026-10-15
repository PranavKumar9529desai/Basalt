import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { fuzzyMatch } from "@workspace/commands";
import type { CommandItemProps } from "@workspace/ui/components/command-palette/CommandPalette";

export interface PaletteStep<T = unknown> {
  id: string;
  title: string;
  placeholder?: string;
  emptyText?: string;
  loadItems: () => Promise<T[]> | T[];
  getItemText: (item: T) => string;
  getItemKey: (item: T) => string;
  getItemIcon?: (item: T) => ReactNode;
  onSelect: (item: T) => void | Promise<void>;
}

export function useCommandPaletteSteps(
  isOpen: boolean,
  rootItems: CommandItemProps[],
  onRootSelect: (item: CommandItemProps) => void,
  onClose: () => void,
) {
  const [stepStack, setStepStack] = useState<PaletteStep[]>([]);
  const [stepItems, setStepItems] = useState<unknown[]>([]);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const currentStep = stepStack[stepStack.length - 1];
  useEffect(() => {
    if (isOpen) return;
    setStepStack([]);
    setStepItems([]);
    setQuery("");
    setSelectedIndex(0);
  }, [isOpen]);

  useEffect(() => {
    let active = true;
    if (!currentStep) {
      setStepItems([]);
      return;
    }
    void Promise.resolve(currentStep.loadItems()).then((loaded) => {
      if (active) setStepItems(loaded);
    });
    return () => { active = false; };
  }, [currentStep]);

  const items: CommandItemProps[] = currentStep
    ? fuzzyMatch(stepItems, query, (item) => currentStep.getItemText(item)).map(({ item, indices }) => ({
        id: currentStep.getItemKey(item),
        name: currentStep.getItemText(item),
        icon: currentStep.getItemIcon?.(item),
        indices,
      }))
    : fuzzyMatch(rootItems, query, (item) => item.name).map(({ item, indices }) => ({ ...item, indices }));

  const pushStep = useCallback((step: PaletteStep) => {
    setStepStack((stack) => [...stack, step]);
    setQuery("");
    setSelectedIndex(0);
  }, []);

  const popStep = useCallback(() => {
    setStepStack((stack) => stack.slice(0, -1));
    setQuery("");
    setSelectedIndex(0);
  }, []);

  const selectItem = useCallback((selected: CommandItemProps) => {
    if (!currentStep) {
      onRootSelect(selected);
      return;
    }
    const source = stepItems.find((item) => currentStep.getItemKey(item) === selected.id);
    if (source !== undefined) void currentStep.onSelect(source);
  }, [currentStep, onRootSelect, stepItems]);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length) setSelectedIndex((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const selected = items[selectedIndex];
      if (selected) selectItem(selected);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (currentStep) popStep();
      else onClose();
    } else if (event.key === "Backspace" && !query && currentStep) {
      event.preventDefault();
      popStep();
    }
  }, [currentStep, items, onClose, popStep, query, selectItem, selectedIndex]);

  useEffect(() => {
    setSelectedIndex((index) => Math.min(index, Math.max(0, items.length - 1)));
  }, [items.length]);

  return {
    items,
    query,
    setQuery,
    selectedIndex,
    setSelectedIndex,
    breadcrumbs: stepStack.map((step) => step.title),
    pushStep,
    selectItem,
    onKeyDown,
    placeholder: currentStep?.placeholder,
    emptyText: currentStep?.emptyText,
  };
}
