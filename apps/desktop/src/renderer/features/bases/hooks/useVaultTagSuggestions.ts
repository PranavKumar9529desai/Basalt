import { useEffect, useState } from "react";
import { fetchVaultTagValues } from "../lib/valueOptions";

/** Debounced vault tag lookup for a settled prefix; failures yield no tags. */
export function useVaultTagSuggestions(enabled: boolean, prefix: string): string[] {
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void fetchVaultTagValues(prefix).then((values) => {
        if (!cancelled) setTags(values);
      });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, prefix]);

  return tags;
}
