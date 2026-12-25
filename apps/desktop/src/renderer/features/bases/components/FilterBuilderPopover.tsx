import { useEffect, useRef } from "react";
import { signal } from "@workspace/utils/pure";
import { useViewServices } from "@workspace/views/react";
import type { BaseResult, ExtendedBaseConfigPatch } from "../types";
import {
  mountFilterBuilderPopover,
  type NativeFilterBuilderHandle,
} from "./native/filterBuilder";

export interface FilterBuilderPopoverProps {
  result: BaseResult | null;
  patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  onNotice: (message: string) => void;
}

/**
 * Thin React host bridge over native `mountFilterBuilderPopover`
 * (T38 / #637 proof slice, ADR-0151). Keeps unowned `BasesToolbar` compatible
 * while all popover, rule, expression, and suggestion logic runs natively.
 */
export function FilterBuilderPopover({
  result,
  patch,
  onNotice,
}: FilterBuilderPopoverProps) {
  const services = useViewServices();
  const hostRef = useRef<HTMLDivElement>(null);
  const resultSigRef = useRef(signal<BaseResult | null>(result));
  const callbacksRef = useRef({ patch, onNotice, services });
  callbacksRef.current = { patch, onNotice, services };
  const handleRef = useRef<NativeFilterBuilderHandle | null>(null);

  useEffect(() => {
    resultSigRef.current.set(result);
  }, [result]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountFilterBuilderPopover({
      result: resultSigRef.current,
      patch: (change) => callbacksRef.current.patch(change),
      onNotice: (msg) => callbacksRef.current.onNotice(msg),
      listFolders: () => callbacksRef.current.services?.listFolders?.() ?? [],
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className="inline-flex" />;
}
