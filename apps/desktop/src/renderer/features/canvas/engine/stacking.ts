// Canvas z-order tiers shared by nodes and overlay surfaces.
export type CanvasOverlayTier = "selection" | "edges" | "snap" | "marquee" | "interaction";

const OVERLAY_OFFSETS = { snap: 1, marquee: 2, interaction: 3 } as const;
const STATIC_OVERLAY_Z = { selection: -1, edges: 0 } as const;

export class CanvasStacking {
  private cardCounter = 0;
  private readonly rootEl: HTMLElement | null;

  constructor(rootEl: HTMLElement | null = null) {
    this.rootEl = rootEl;
    this.apply();
  }

  nextCardZIndex(): number {
    this.cardCounter += 1;
    this.apply();
    return this.cardCounter;
  }

  groupZIndex(width: number, height: number): number {
    return Math.round(-width * height);
  }

  overlayZIndex(tier: CanvasOverlayTier): number {
    if (tier === "selection" || tier === "edges") return STATIC_OVERLAY_Z[tier];
    return this.cardCounter + OVERLAY_OFFSETS[tier];
  }

  apply(rootEl: HTMLElement | null = this.rootEl): void {
    if (!rootEl) return;
    for (const tier of ["selection", "edges", "snap", "marquee", "interaction"] as const) {
      rootEl.style.setProperty(`--canvas-z-${tier}`, String(this.overlayZIndex(tier)));
    }
  }
}
