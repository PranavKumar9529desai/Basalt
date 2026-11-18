import { useEffect } from "react";
import { useVaultTagsStore } from "../vaultTagsStore";

/** Must match the Rust write-time whitelist: hex literal or `--sat-*` token. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

/**
 * One stylesheet for every colored tag. Surfaces opt in by emitting
 * `data-tag-key`; the rule overrides the tag CSS vars they already read, so
 * the editor pill, the properties pill and any future surface pick a color up
 * without per-surface logic. Mounted once from the workspace layout.
 */
export function TagColorStyles() {
  const records = useVaultTagsStore((s) => s.records);
  const load = useVaultTagsStore((s) => s.loadRecords);

  useEffect(() => {
    void load();
  }, [load]);

  const rules = Object.values(records)
    .filter((record) => record.color && SAFE_COLOR.test(record.color))
    .map((record) => {
      // Newlines would end the declaration and let the rest parse as rules.
      const key = record.key
        .replace(/[\r\n]/g, "")
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"');
      const color = record.color;
      return `[data-tag-key="${key}"]{--sat-tag-color:${color};--sat-tag-bg:color-mix(in srgb, ${color} 16%, transparent);--sat-tag-hover-bg:color-mix(in srgb, ${color} 26%, transparent);}`;
    })
    .join("");

  return <style>{rules}</style>;
}
