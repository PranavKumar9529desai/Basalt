import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

let systemFontsRequest: Promise<string[]> | undefined;

function loadSystemFonts(): Promise<string[]> {
  systemFontsRequest ??= invoke<string[]>("get_system_fonts");
  return systemFontsRequest;
}

export function useSystemFonts() {
  const [fonts, setFonts] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    loadSystemFonts().then(
      (result) => {
        if (active) setFonts(result);
      },
      () => {
        if (active) setLoadError(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return { fonts, loadError };
}
