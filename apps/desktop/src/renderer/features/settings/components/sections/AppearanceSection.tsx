import { useEffect, useRef } from "react";
import { signal } from "@workspace/utils/pure";
import { useSettingsModalStore } from "../../store";
import { mountAppearanceSection } from "./AppearanceSection.native";

/**
 * Thin React host bridge around the native Vanilla TS Appearance section
 * (ADR-0151). Keeps unowned `SettingsContent` / `registrations.ts` compatible
 * while all settings controls, filtering, font picking, and CSS snippet
 * toggles run natively outside React.
 */
export function AppearanceSection() {
  const hostRef = useRef<HTMLDivElement>(null);
  const querySignalRef = useRef(signal(useSettingsModalStore.getState().searchQuery));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountAppearanceSection(host, {
      query: querySignalRef.current,
    });
    const unsubscribeQuery = useSettingsModalStore.subscribe((state) => {
      querySignalRef.current.set(state.searchQuery);
    });
    return () => {
      unsubscribeQuery();
      handle.destroy();
    };
  }, []);

  return <div ref={hostRef} />;
}
