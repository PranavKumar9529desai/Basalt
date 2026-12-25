import { useEffect, useRef } from "react";
import { mountSettingsNav } from "./SettingsNav.native";

/**
 * Thin React host bridge around the native Settings sidebar (ADR-0151).
 * Keeps unowned `SettingsModal` (#645) compatible until it mounts natively;
 * all navigation, search, and agent controls run outside React.
 */
export function SettingsNav() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountSettingsNav(host);
    return () => {
      handle.destroy();
    };
  }, []);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
