import { useEffect, useRef } from "react";
import type { NativeSettingsSearchHandle } from "./nativeSearch";
import { mountSettingsSearch } from "./nativeSearch";

export interface SettingsSearchProps {
  value: string;
  onChange: (query: string) => void;
  autoFocus?: boolean;
}

/**
 * Thin React host bridge over the native Settings search field (ADR-0151).
 * Kept for the legacy React SettingsSearch seam until #647 removes the
 * remaining compatibility components.
 */
export function SettingsSearch({
  value,
  onChange,
  autoFocus,
}: SettingsSearchProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<NativeSettingsSearchHandle | null>(null);
  const onChangeRef = useRef(onChange);
  const initialValueRef = useRef(value);
  const autoFocusRef = useRef(autoFocus);
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountSettingsSearch(host, {
      value: initialValueRef.current,
      ariaLabel: "Search settings",
      placeholder: "Search settings...",
      clearLabel: "Clear settings search",
      autoFocus: autoFocusRef.current,
      onValueChange: (query) => onChangeRef.current(query),
    });
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.destroy();
    };
  }, []);

  useEffect(() => {
    handleRef.current?.setValue(value);
  }, [value]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
