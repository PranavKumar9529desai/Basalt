import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import { formatSize } from "@workspace/ui";

import type { AssetInfo } from "../types";

/** Project one vault asset into the file picker's declarative row shape. */
export function toPickerCandidate(asset: AssetInfo): PickerCandidate {
  return {
    id: asset.path,
    title: asset.file_name,
    subtitle: asset.path,
    badge: asset.file_type === "other" ? undefined : asset.file_type,
    trailing: formatSize(asset.size_bytes),
    stacked: true,
  };
}
