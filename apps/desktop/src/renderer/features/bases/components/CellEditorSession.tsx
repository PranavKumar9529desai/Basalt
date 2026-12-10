import { useCallback, useEffect, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { cn } from "@workspace/ui/lib/utils";
import type { PropertyMutationOp } from "../lib/commands";

export interface CellEditorSessionArgs {
  onMutate?: (op: PropertyMutationOp) => Promise<void> | void;
  onFinish?: () => void;
  onTabMove?: (direction: 1 | -1) => void;
  active: boolean;
}

export interface CellEditorSession {
  readonly committed: boolean;
  readonly finished: boolean;
  add: (op: PropertyMutationOp) => void;
  commitAndFinish: (op?: PropertyMutationOp) => void;
  cancel: () => void;
  tab: (direction: 1 | -1, op?: PropertyMutationOp) => void;
  frameProps: { onClick: (event: ReactMouseEvent) => void };
}

export function useCellEditorSession(args: CellEditorSessionArgs): CellEditorSession {
  const argsRef = useRef(args);
  argsRef.current = args;
  const stateRef = useRef({ committed: false, finished: false });
  const wasActiveRef = useRef(args.active);

  useEffect(() => {
    if (args.active && !wasActiveRef.current) {
      stateRef.current = { committed: false, finished: false };
    }
    wasActiveRef.current = args.active;
  }, [args.active]);

  const add = useCallback((op: PropertyMutationOp) => {
    const state = stateRef.current;
    if (state.finished) return;
    state.committed = true;
    void argsRef.current.onMutate?.(op);
  }, []);

  const commitAndFinish = useCallback((op?: PropertyMutationOp) => {
    const state = stateRef.current;
    if (state.finished) return;
    state.finished = true;
    if (op && !state.committed) {
      state.committed = true;
      void argsRef.current.onMutate?.(op);
    }
    argsRef.current.onFinish?.();
  }, []);

  const cancel = useCallback(() => {
    const state = stateRef.current;
    if (state.finished) return;
    state.finished = true;
    argsRef.current.onFinish?.();
  }, []);

  const tab = useCallback(
    (direction: 1 | -1, op?: PropertyMutationOp) => {
      const state = stateRef.current;
      if (state.finished) return;
      state.finished = true;
      if (op && !state.committed) {
        state.committed = true;
        void argsRef.current.onMutate?.(op);
      }
      argsRef.current.onTabMove?.(direction);
    },
    [],
  );

  const frameProps = useMemo(
    () => ({
      onClick: (event: ReactMouseEvent) => {
        event.stopPropagation();
      },
    }),
    [],
  );

  return {
    get committed() {
      return stateRef.current.committed;
    },
    get finished() {
      return stateRef.current.finished;
    },
    add,
    commitAndFinish,
    cancel,
    tab,
    frameProps,
  };
}

export interface CellEditorFrameProps {
  session: CellEditorSession;
  className?: string;
  children: ReactNode;
}

export function CellEditorFrame({ session, className, children }: CellEditorFrameProps) {
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- containment frame only stops click bubbling; it is not itself interactive
    <div className={cn("min-w-0 flex-1", className)} onClick={session.frameProps.onClick}>
      {children}
    </div>
  );
}
