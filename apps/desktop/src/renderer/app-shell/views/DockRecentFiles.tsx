import { useEffect, useRef } from "react";
import {
  mountDockRecentFiles,
  type DockRecentFilesHandle,
} from "./DockRecentFiles.native";

interface DockRecentFilesProps {
  paths: readonly string[];
  onOpenNote: (path: string) => void;
  onClear: () => void;
  onRemove: (path: string) => void;
  activePath?: string | null;
}

/**
 * Thin React host bridge mounting the native imperative recent-files dock
 * list until shared registration wiring switches the dock leaf to the native
 * controller.
 */
export function DockRecentFiles({
  paths,
  onOpenNote,
  onClear,
  onRemove,
  activePath,
}: DockRecentFilesProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<DockRecentFilesHandle | null>(null);
  const callbacksRef = useRef({ onOpenNote, onClear, onRemove });
  callbacksRef.current = { onOpenNote, onClear, onRemove };
  const initialRef = useRef({ paths, activePath });
  initialRef.current = { paths, activePath };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountDockRecentFiles(host, {
      paths: initialRef.current.paths,
      activePath: initialRef.current.activePath,
      onOpenNote: (path) => callbacksRef.current.onOpenNote(path),
      onClear: () => callbacksRef.current.onClear(),
      onRemove: (path) => callbacksRef.current.onRemove(path),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update({
      paths,
      activePath: activePath ?? null,
    });
  }, [paths, activePath]);

  return <div ref={hostRef} className="h-full min-h-0" />;
}
