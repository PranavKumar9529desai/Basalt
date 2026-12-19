import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  commandService,
  fuzzyMatch,
  type CommandPaletteOption,
  type CommandPaletteStep,
} from "@workspace/commands";
import type { CommandItemProps } from "@workspace/ui/components/command-palette";
import { useListKeyboardNav } from "@workspace/utils";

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

function isComposingEvent(event: KeyboardEvent<HTMLInputElement>): boolean {
  const native = event.nativeEvent as
    | { isComposing?: boolean; keyCode?: number }
    | undefined;
  return (
    native?.isComposing === true ||
    native?.keyCode === 229 ||
    (event as { keyCode?: number }).keyCode === 229
  );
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
  const [loaded, setLoaded] = useState<LoadedStep>({
    activeStep: null,
    items: [],
    isLoading: false,
  });
  const [query, setQueryState] = useState("");
  const deferredQuery = useDeferredValue(query);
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
      return;
    }
    // Open straight into a command's picker step (e.g. "Change Vault"), the
    // same surface the user would reach by selecting that command from root.
    if (!initialCommandId) return;
    const step = commandService.getPaletteStep(initialCommandId);
    if (!step) return;
    setStepStack([{ step, commandId: initialCommandId }]);
    setQueryState("");
  }, [isOpen, initialCommandId]);

  useEffect(() => {
    if (!isOpen || !current) return;
    let active = true;
    setLoaded({ activeStep: current, items: [], isLoading: true });
    void Promise.resolve(current.step.loadItems())
      .then((items) => {
        if (active) setLoaded({ activeStep: current, items, isLoading: false });
      })
      .catch((error: unknown) => {
        if (active) {
          setLoaded({
            activeStep: current,
            items: [],
            error: String(error),
            isLoading: false,
          });
        }
      });
    return () => {
      active = false;
    };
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

  const selectRef = useRef<(item: CommandItemProps) => void>(() => {});
  const escapeRef = useRef<() => void>(() => {});
  const onKeyboardSelect = useCallback((item: CommandItemProps) => {
    selectRef.current(item);
  }, []);
  const onKeyboardEscape = useCallback(() => {
    escapeRef.current();
  }, []);
  const nav = useListKeyboardNav<CommandItemProps>({
    items,
    onSelect: onKeyboardSelect,
    wrap: true,
    pageSize: 10,
    onEscape: onKeyboardEscape,
  });
  const resetSelection = nav.reset;

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      resetSelection();
    },
    [resetSelection],
  );

  const pushStep = useCallback(
    (step: CommandPaletteStep, commandId: string) => {
      setStepStack((stack) => [...stack, { step, commandId }]);
      setQueryState("");
      resetSelection();
    },
    [resetSelection],
  );

  const popStep = useCallback(() => {
    setStepStack((stack) => stack.slice(0, -1));
    setQueryState("");
    resetSelection();
  }, [resetSelection]);

  const onBack = useCallback(() => {
    if (current) popStep();
    else onClose();
  }, [current, onClose, popStep]);
  escapeRef.current = onBack;

  useEffect(() => {
    resetSelection();
  }, [current, isOpen, resetSelection]);

  const selectItem = useCallback(
    async (selected: CommandItemProps) => {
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
        setLoaded({
          activeStep: current,
          items: [],
          error: String(error),
          isLoading: false,
        });
      }
    },
    [current, onComplete, onRootSelect, pushStep, query, stepItems],
  );
  selectRef.current = selectItem;

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (
        event.key === "Backspace" &&
        !query &&
        current &&
        !isComposingEvent(event)
      ) {
        event.preventDefault();
        popStep();
        return;
      }
      nav.onKeyDown(event);
    },
    [current, nav, popStep, query],
  );

  return {
    items,
    query,
    setQuery,
    selectedIndex: nav.selectedIndex,
    scrollRequest: nav.scrollRequest,
    onHover: nav.hover,
    onSelect: selectItem,
    onKeyDown,
    onBack,
    isLoading:
      current !== undefined &&
      loaded.activeStep === current &&
      loaded.isLoading,
    placeholder: current?.step.placeholder,
    emptyText: loaded.error ?? current?.step.emptyText,
  };
}
