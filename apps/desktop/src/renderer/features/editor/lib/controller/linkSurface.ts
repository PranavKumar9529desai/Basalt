/**
 * The config fragment every editor surface (live preview, reading mode, hover
 * preview) must carry for link and embed behaviour. One place, so a new
 * resolver can never be wired into one surface and forgotten in the others —
 * which is exactly how folder links lost their classification in reading mode
 * the first time.
 */
import type { LinkTargetKind } from "@workspace/editor";
import type { ViewServices } from "@workspace/views";

export function linkSurfaceConfig(
  services: ViewServices,
  /** The note this surface is editing — a remote-image save must file the
   *  asset under THIS note, never whichever tab happens to be active. */
  notePath: () => string | null,
) {
  const saveRemoteImage = services.materializeRemoteImage;
  return {
    resolveAsset: services.resolveAsset,
    // Absent service = no fetch seam; the chip reports "Unavailable" rather
    // than pretending a host was refused.
    materializeRemoteImage: saveRemoteImage
      ? (url: string, alt: string) => saveRemoteImage(url, alt, notePath())
      : undefined,
    /** Note vs folder, from the vault's link-identity table — never inferred
     *  from the spelled target. */
    resolveLinkTargetKind: (target: string): LinkTargetKind =>
      services.findLinkTarget(target)?.type ?? "unresolved",
    getDrawingSvg: services.getDrawingSvg,
  };
}
