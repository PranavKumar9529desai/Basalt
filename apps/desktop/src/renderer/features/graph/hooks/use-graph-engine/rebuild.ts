//! Rebuild delegation: re-opens the core-process graph session with the
//! current filters, local scope, color-group queries, and forces. Rust keeps
//! matching node positions warm across refreshes.

import type { EngineContext } from "./context";

export function initRebuild(ctx: EngineContext): void {
  ctx.rebuildRef.current = () => {
    void ctx.openSessionRef.current({ refitNarrow: true });
  };
  ctx.markLayoutDirtyRef.current = () => {};
  ctx.onSettledRef.current = null;
}
