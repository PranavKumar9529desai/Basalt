/**
 * Temporary thin React wrapper over the native Bases mount
 * (`native/basesView.ts`). Kept only because unowned
 * `app-shell/registrations.ts` still deep-imports this module as a React lazy
 * component; #647 switches `type: "base"` to `createView: createBasesView`.
 * Contains zero Bases UI logic, state, or React hooks beyond mount lifecycle.
 */
import { memo, useEffect, useRef } from "react";
import type { ViewProps } from "@workspace/views";
import {
  mountBasesView,
  type NativeBasesViewHandle,
} from "./native/basesView";

export const BasesView = memo(function BasesView({ tab }: ViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeBasesViewHandle | null>(null);
  const initialTabRef = useRef(tab);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountBasesView(host, { tab: initialTabRef.current });
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.destroy();
    };
  }, []);

  useEffect(() => {
    handleRef.current?.updateTab(tab);
  }, [tab]);

  return <div ref={hostRef} className="h-full min-h-0 w-full" />;
});
