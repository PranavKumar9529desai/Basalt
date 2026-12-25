import { useLayoutEffect, useRef } from "react";
import type { RenameResult, ViewTabInfo } from "@workspace/views/contracts";
import {
  mountLeafHeaderTitle,
  type LeafHeaderBreadcrumb,
  type LeafHeaderTitleHandle,
} from "./leafHeaderTitleController";

export type { LeafHeaderBreadcrumb };

export interface LeafHeaderTitleProps {
  tab: ViewTabInfo;
  breadcrumbs?: LeafHeaderBreadcrumb[];
  nameStem: string;
  displayTitle: string;
  canEdit: boolean;
  renameNote?: (
    info: { id: string; path: string },
    next: string,
  ) => Promise<RenameResult>;
  onRevealFolder?: (relPath: string) => void;
  onConsumeRenameOnOpen?: (tabId: string) => void;
}

/**
 * Thin React adapter over the native `mountLeafHeaderTitle` controller for
 * remaining legacy/test React surfaces.
 */
export function LeafHeaderTitle(props: LeafHeaderTitleProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<LeafHeaderTitleHandle | null>(null);
  const callbacksRef = useRef({
    renameNote: props.renameNote,
    onRevealFolder: props.onRevealFolder,
    onConsumeRenameOnOpen: props.onConsumeRenameOnOpen,
  });
  callbacksRef.current = {
    renameNote: props.renameNote,
    onRevealFolder: props.onRevealFolder,
    onConsumeRenameOnOpen: props.onConsumeRenameOnOpen,
  };

  const initialPropsRef = useRef(props);
  initialPropsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const initial = initialPropsRef.current;
    const handle = mountLeafHeaderTitle({
      tab: initial.tab,
      breadcrumbs: initial.breadcrumbs,
      nameStem: initial.nameStem,
      displayTitle: initial.displayTitle,
      canEdit: initial.canEdit,
      renameNote: (info, next) =>
        callbacksRef.current.renameNote
          ? callbacksRef.current.renameNote(info, next)
          : Promise.resolve({ ok: false, error: "Rename unavailable" }),
      onRevealFolder: (relPath) => callbacksRef.current.onRevealFolder?.(relPath),
      onConsumeRenameOnOpen: (tabId) =>
        callbacksRef.current.onConsumeRenameOnOpen?.(tabId),
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      tab: props.tab,
      breadcrumbs: props.breadcrumbs,
      nameStem: props.nameStem,
      displayTitle: props.displayTitle,
      canEdit: props.canEdit,
    });
  }, [props.tab, props.breadcrumbs, props.nameStem, props.displayTitle, props.canEdit]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
