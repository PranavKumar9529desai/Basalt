import type {
  FileChangeBatch,
  ViewMountContext,
  ViewTabInfo,
} from "@workspace/app-api";
import type { VendorViewContext } from "../shared/components/VendorViewProps";

export interface VendorContextHostServices {
  readonly openNote?: VendorViewContext["openNote"];
  readonly findLinkTarget?: VendorViewContext["findLinkTarget"];
  readonly revealFolder?: VendorViewContext["revealFolder"];
  readonly resolveAsset?: VendorViewContext["resolveAsset"];
  readonly getDrawingSvg?: VendorViewContext["getDrawingSvg"];
  readonly readPreviewText?: VendorViewContext["readPreviewText"];
  readonly isMermaidTrusted?: VendorViewContext["isMermaidTrusted"];
  readonly trustMermaidVault?: VendorViewContext["trustMermaidVault"];
  readonly showNotice?: VendorViewContext["showNotice"];
  readonly searchNotes?: VendorViewContext["searchNotes"];
  readonly listAssets?: VendorViewContext["listAssets"];
  readonly readPasteImage?: VendorViewContext["readPasteImage"];
}

/**
 * Project a live `WorkspaceLeafHandle` onto the minimal `ViewTabInfo` shape
 * consumed by quarantined vendor islands without depending on legacy
 * `ViewServices`.
 */
export function tabInfoFromLeafHandle(
  leaf: ViewMountContext["leaf"],
  overrideState?: unknown,
): ViewTabInfo {
  const state =
    overrideState && typeof overrideState === "object"
      ? (overrideState as Record<string, unknown>)
      : leaf.state;
  const path = typeof state.path === "string" ? state.path : "";
  const title = typeof state.title === "string" ? state.title : path;
  const docEpoch =
    typeof state.docEpoch === "number"
      ? state.docEpoch
      : leaf.navigationVersion;
  const line = typeof state.line === "number" ? state.line : undefined;
  return {
    id: leaf.id,
    path,
    title,
    viewType: leaf.viewType,
    viewState: state.viewState,
    docEpoch,
    line,
  };
}

/**
 * Build an injected `VendorViewContext` from native `ViewMountContext`
 * (`AppHub` + `WorkspaceLeafHandle` + `DisposableStore`) and optional host
 * service callbacks. Never reads global `ViewServices` or `PickerServices`.
 */
export function createVendorViewContext(
  ctx: ViewMountContext,
  services: VendorContextHostServices = {},
): VendorViewContext {
  const onFileChanged = (handler: (batch: FileChangeBatch) => void) => {
    const off = ctx.app.events.on("vault:external-changed", (batch) => {
      handler({
        paths: batch.paths,
        changes: batch.changes.map((change) => ({
          path: change.path,
          oldPath: change.oldPath ?? undefined,
          kind:
            change.kind === "removed"
              ? "deleted"
              : change.kind === "metadata"
                ? "modified"
                : change.kind,
          needsTreeRefresh:
            change.structural || batch.needsTreeRefresh || batch.truncated,
        })),
        needsTreeRefresh: batch.needsTreeRefresh || batch.truncated,
        truncated: batch.truncated,
      });
    });
    const dispose = ctx.disposables.add(off);
    return () => dispose();
  };

  return {
    endpoints: ctx.app.endpoints,
    documentAuthority: ctx.app.documentAuthority,
    viewStates: ctx.app.viewStates,
    onFileChanged,
    openNote: services.openNote,
    findLinkTarget: services.findLinkTarget,
    revealFolder: services.revealFolder,
    resolveAsset: services.resolveAsset,
    getDrawingSvg: services.getDrawingSvg,
    readPreviewText: services.readPreviewText,
    isMermaidTrusted: services.isMermaidTrusted,
    trustMermaidVault: services.trustMermaidVault,
    showNotice: services.showNotice,
    searchNotes: services.searchNotes,
    listAssets: services.listAssets,
    readPasteImage: services.readPasteImage,
  };
}
