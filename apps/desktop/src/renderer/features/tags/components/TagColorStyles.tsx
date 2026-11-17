import { useEffect } from "react";
import { useTagRecordsStore } from "../store";

/**
 * One stylesheet for every colored tag. Surfaces opt in by emitting
 * `data-tag-key`; the rule overrides the tag CSS vars they already read, so
 * the editor pill, the properties pill and any future surface pick a color up
 * without per-surface logic. Mounted once from the workspace layout.
 */
export function TagColorStyles() {
  const records = useTagRecordsStore((s) => s.records);
  const load = useTagRecordsStore((s) => s.load);

  useEffect(() => {
    void load();
  }, [load]);

  const rules = Object.values(records)
    .filter((record) => record.color)
    .map((record) => {
      const key = record.key.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const color = record.color;
      return `[data-tag-key="${key}"]{--sat-tag-color:${color};--sat-tag-bg:color-mix(in srgb, ${color} 16%, transparent);--sat-tag-hover-bg:color-mix(in srgb, ${color} 26%, transparent);}`;
    })
    .join("");

  return <style>{rules}</style>;
}
