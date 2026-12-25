import { useEffect, useRef } from "react";
import { signal } from "@workspace/utils/pure";
import type { SettingItemSpec } from "../../types";
import { mountSettingsFields } from "./nativeLayout";

export interface SettingsFieldsProps {
  /** Declarative item specs for the active section. */
  specs: SettingItemSpec[];
  /** Deep-search query — non-matching items are filtered out (ADR-030 §5). */
  query?: string;
}

/**
 * Thin React host wrapper over native `mountSettingsFields` (ADR-0151).
 * Keeps unowned callers compatible while spec controls and live search
 * highlights run natively via signals and vanilla primitives.
 */
export function SettingsFields({ specs, query = "" }: SettingsFieldsProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const querySignalRef = useRef(signal(query));

  useEffect(() => {
    querySignalRef.current.set(query);
  }, [query]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountSettingsFields({
      specs,
      query: querySignalRef.current,
    });
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
    };
  }, [specs]);

  return <div ref={hostRef} />;
}
