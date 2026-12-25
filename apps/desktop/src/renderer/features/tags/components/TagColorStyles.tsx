import { useEffect } from "react";
import { getTagRecordsController } from "../lib/tagRecords";
import { useTagRecords } from "../lib/useTagRecords";
import { expectSuccess } from "@workspace/platform";
import type { TagCountsAppLike } from "../types";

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
 * `tagRecords` snapshot: this global chrome loads them on mount (a clean
 * snapshot short-circuits the read) and reloads only after a vault reset,
 * which first clears the snapshot (mounted once at the shell root).
 */
export function TagColorStyles({ app }: TagColorStylesProps = {}) {
  const controller = getTagRecordsController(app);
  const records = useTagRecords(controller);

  useEffect(() => {
    if (!app || !controller) return;
    const reload = () =>
      void controller.load(() =>
        app.endpoints.queries.get_tag_records().then(expectSuccess),
      );
    reload();
    const reset = () => {
      controller.reset();
      reload();
    };
    const offs = [app.events.on("vault:reset", reset)];
    return () => {
      for (const off of offs) off();
    };
  }, [app, controller]);

  const rules = Object.values(records)
    .filter((record) => record.color && SAFE_COLOR.test(record.color))
    .map((record) => {
      // Newlines would end the declaration and let the rest parse as rules.
      const key = record.key
        .replace(/[\r\n]/g, "")
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"');
      const color = record.color;
      return `[data-tag-key="${key}"]{--sat-tag-color:${color};--sat-tag-bg:color-mix(in oklch, ${color} 16%, transparent);--sat-tag-hover-bg:color-mix(in oklch, ${color} 26%, transparent);}`;
    })
    .join("");

  return <style>{rules}</style>;
}
