import { useLayoutEffect, useRef } from "react";
import type { RenameResult } from "@workspace/views/contracts";
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import {
  mountLeafHeader,
  type LeafHeaderHandle,
} from "./leafHeaderController";

export interface LeafHeaderProps {
  leaf: WorkspaceLeaf;
  workspace: Workspace;
  headerKey?: string;
  viewName?: string;
  canRename: boolean;
  canToggleMode?: boolean;
  renameNote?: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  onRevealFolder?: (relPath: string) => void;
}

/**
 * Thin React adapter over the native `mountLeafHeader` controller for
 * remaining legacy/test React surfaces.
 */
export function LeafHeader(props: LeafHeaderProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<LeafHeaderHandle | null>(null);

  const initialPropsRef = useRef(props);
  initialPropsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const initial = initialPropsRef.current;
    const handle = mountLeafHeader({
      leaf: props.leaf,
      workspace: props.workspace,
      headerKey: initial.headerKey,
      viewName: initial.viewName,
      canRename: initial.canRename,
      canToggleMode: initial.canToggleMode,
      renameNote: initial.renameNote,
      onRevealFolder: initial.onRevealFolder,
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [props.leaf, props.workspace]);

  useLayoutEffect(() => {
    handleRef.current?.update({
      headerKey: props.headerKey,
      viewName: props.viewName,
      canRename: props.canRename,
      canToggleMode: props.canToggleMode,
      renameNote: props.renameNote,
      onRevealFolder: props.onRevealFolder,
    });
  }, [
    props.headerKey,
    props.viewName,
    props.canRename,
    props.canToggleMode,
    props.renameNote,
    props.onRevealFolder,
  ]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
