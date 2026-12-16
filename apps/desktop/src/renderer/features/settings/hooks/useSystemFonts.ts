import { useEffect, useState } from "react";
import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";

let systemFontsRequest: Promise<string[]> | undefined;

function loadSystemFonts(): Promise<string[]> {
  systemFontsRequest ??= getViewEndpoints()
    .queries.get_system_fonts()
    .then(expectSuccess);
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
