# Shared reflow player

- Status: accepted (extends [ADR-0118](0118-tab-strip-motion.md))

One measured-FLIP player in `packages/ui/src/lib/reflowPlayer.ts` now owns what both the tab strip and keyed lists need: gating on the value of an ordered key sequence, one batched measurement pass normalised into content space, cancel-and-retarget from current visual positions, compositor-friendly keyframes, completion cleanup, motion-token reads and the reduced-motion policy. The tab strip keeps its own richer policy — exit overlay, edge entries, scale-fades, width freeze on rapid close and pointer handlers — and consumes the player internally, so its motion stays pixel-for-pixel and timing-for-timing unchanged and no caller outside the UI package learns motion exists. The player has only in-process dependencies: the DOM, the Web Animations API and the existing motion tokens. The public list-level interface is deliberately not part of this decision; it belongs to a later ticket.

**Invariants:** a beat occurs only when the ordered key sequence changes by value; first mount, selection-only changes, scroll, resize, theme changes, zero survivors and full replacement are instant. In-flight motion is retargeted from current visual positions, never queued. Under reduced motion the change is instant and in-flight motion is cancelled. Only translate and opacity are used for keyed-list rows; the tab strip's width and scale frames stay as they were. Pure geometry remains an internal test seam and carries both a horizontal and a vertical delta in the same move shape.

**Rejected interface designs:**
- A public list-level hook exposed in this change: it would fix an interface before the two list surfaces are wired, so it is deferred to the ticket that integrates them.
- Per-row motion props or callbacks threaded through consumers: it pushes animation intent into features and multiplies the wiring at every call site.
- Store-driven animation flags: motion would become business state, contradicting ADR-0118's no-intent-in-stores rule.
- A configurable motion registry with per-surface entry and exit options: membership policy is fixed (survivors slide, new keys fade in place, removed keys vanish) and a registry would add indirection without a second varying policy.

Also reaffirmed from ADR-0118: no View Transitions (document snapshots, rasterised text and blocked pointer events), no CSS width-collapse for departing pills, no generic `packages/motion` framework, and no animation-intent plumbing in stores or features. The existing tab-motion probe is the acceptance gate: if extraction destabilises the strip, share only pure geometry rather than regress verified tab motion.
