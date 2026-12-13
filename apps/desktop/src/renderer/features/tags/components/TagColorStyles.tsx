import { useEffect } from "react";
import { loadTagRecords, useTagRecords } from "../lib/tagRecords";
import type { TagCountsAppLike, TagRecord } from "../types";

/** Must match the Rust write-time whitelist: hex literal or `--sat-*` token. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

export interface TagColorStylesProps {
  /** App hub slice supplied by the shell host; records pull through it. */
  app?: TagCountsAppLike | null;
}

/**
 * One stylesheet for every colored tag. Surfaces opt in by emitting
 * `data-tag-key`; the rule overrides the tag CSS vars they already read, so
 * the editor pill, the properties pill and any future surface pick a color up
 * without per-surface logic. Mounted once from the workspace layout.
 *
 * Records are presentation settings shared with the Tags pane through the
 * `tagRecords` snapshot: this global chrome loads them on mount and reloads
 * on vault reset/revalidation (mounted once at the shell root).
 */
export function TagColorStyles({ app }: TagColorStylesProps = {}) {
  const records = useTagRecords();

  useEffect(() => {
    if (!app) return;
    const reload = () =>
      void loadTagRecords(() => app.metadata.getTagRecords<TagRecord[]>());
    reload();
    const offs = [
      app.events.on("vault:reset", reload),
      app.events.on("vault:revalidated", reload),
      app.events.on("vault:indexing-complete", reload),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [app]);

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
