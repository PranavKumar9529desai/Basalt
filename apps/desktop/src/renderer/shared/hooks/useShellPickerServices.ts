import type { PickerServices } from "@workspace/views";
import { useCallback, useMemo } from "react";

import {
  fetchAssets,
  filterAssets,
  assetToPickerCandidate,
  type AssetFilter,
} from "../../features/assets";
import { noteToPickerCandidate, searchFiles } from "../../features/search";

/** The shell wires canonical candidate sources once, without feature imports. */
export function useShellPickerServices(): PickerServices {
  const searchNotes = useCallback(async (query: string) => {
    const results = await searchFiles(query, 20);
    return results.map(noteToPickerCandidate);
  }, []);

  const listAssets = useCallback(async (query: string, kind?: string) => {
    const assets = await fetchAssets();
    const filtered = filterAssets(
      assets,
      (kind ?? "all") as AssetFilter,
      query,
      false,
      false,
    );
    return filtered.map(assetToPickerCandidate);
  }, []);

  return useMemo(
    () => ({ searchNotes, listAssets }),
    [searchNotes, listAssets],
  );
}
