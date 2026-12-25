/**
 * The config fragment every editor surface (live preview, reading mode, hover
 * preview) must carry for link and embed behaviour. One place, so a new
 * resolver can never be wired into one surface and forgotten in the others —
 * which is exactly how folder links lost their classification in reading mode
 * the first time.
 */
import type { LinkTargetKind } from "@workspace/editor";
import type { EditorViewServices } from "../../types";
import type { LeafMode } from "@workspace/utils";
import { getEditorControllerRegistry } from "../registry";
import { resolveSubpathSync } from "../wikilink-wasm";
import { openLinkedNote } from "./linkFetch";

interface LinkOpenOptions {
  mode?: LeafMode;
  subpath?: string;
}

export function linkSurfaceConfig(
  services: EditorViewServices,
  /** The note this surface is editing — a remote-image save must file the
   *  asset under THIS note, never whichever tab happens to be active. */
  notePath: () => string | null,
) {
  const saveRemoteImage = services.materializeRemoteImage;
  const openFrom = (
    target: string,
    sourcePath: string | undefined,
    options?: LinkOpenOptions,
  ): void => {
    openLinkedNote(
      target,
      services,
      (status) => {
        if (status) services.showNotice?.(status);
      },
      sourcePath,
      options,
    );
  };
  return {
    // The editing note scopes relative (`./`, `../`) and vault-root (`/`)
    // media/drawing targets, exactly like link clicks; an embedded surface
    // overrides it with the embedded note's path.
    resolveAsset: services.resolveAsset
      ? (target: string, sourcePath?: string) =>
          services.resolveAsset!(target, sourcePath ?? notePath() ?? undefined)
      : undefined,
    // Absent service = no fetch seam; the chip reports "Unavailable" rather
    // than pretending a host was refused.
    materializeRemoteImage: saveRemoteImage
      ? (url: string, alt: string) => saveRemoteImage(url, alt, notePath())
      : undefined,
    /** Note vs folder, from the vault's link-identity table — never inferred
     *  from the spelled target. */
    resolveLinkTargetKind: (target: string, sourcePath?: string): LinkTargetKind =>
      services.findLinkTarget(target, sourcePath ?? notePath() ?? undefined)
        ?.type ?? "unresolved",
    /** The same lookup with the resolved path, for note embeds. */
    findLinkTarget: (target: string, sourcePath?: string) =>
      services.findLinkTarget(target, sourcePath ?? notePath() ?? undefined),
    /** The editing note: relative embed/link targets resolve against it. */
    sourcePath: notePath,
    getDrawingSvg: services.getDrawingSvg
      ? (path: string, sourcePath?: string) =>
          services.getDrawingSvg!(path, sourcePath ?? notePath() ?? undefined)
      : undefined,
    /** Canonical note text for embeds: live editor buffers first, then the
     *  existing preview read. No store and no subscription. */
    readNoteText: async (path: string): Promise<string | null> => {
      // Only an open note can hold unsaved edits. A closed note's registry
      // entry can be a stale cache left by tab repointing, so disk is the
      // canonical source there.
      if (services.getOpenTabPaths?.().has(path)) {
        const live = getEditorControllerRegistry()?.getLatestDocText(path);
        if (live !== undefined) return live;
      }
      try {
        return (await services.readPreviewText?.(path)) ?? null;
      } catch {
        return null;
      }
    },
    /** Canonical subpath recognizer (ADR-0145) for embed section slicing. */
    resolveSubpath: resolveSubpathSync,
    /** Links inside an embedded note resolve and create against that note. */
    openLinkFrom: openFrom,
    /** Embed open action: the note at its subpath, in edit mode. */
    openLinkToEdit: (target: string, options?: LinkOpenOptions): void => {
      const sourcePath = notePath() ?? undefined;
      const resolved = services.findLinkTarget(target, sourcePath);
      if (resolved?.type === "note") {
        void services.openNote(resolved.path, {
          mode: options?.mode,
          subpath: options?.subpath,
          viewMode: "edit",
        });
        return;
      }
      openFrom(target, sourcePath, options);
    },
  };
}
