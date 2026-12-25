import { useLayoutEffect, useRef } from "react";
import type { LeafMode } from "@workspace/utils";

import { mountSearchModal, type SearchModalHandle } from "./SearchModal.native";
import type { PreviewDeps, SearchAppLike } from "../types";

interface SearchModalProps {
  /** Called with the matched file path and target (1-based line, split intent). */
  onOpen: (path: string, target?: { line?: number; mode?: LeafMode }) => void;
  /** Reading-mode deps for the preview pane. */
  previewDeps: PreviewDeps;
  /** App hub slice; when supplied, typed batches refresh results/preview. */
  app?: SearchAppLike | null;
}

/**
 * Compatibility host for the unowned Overlays lazy import; the native modal
 * surface lives in SearchModal.native.ts (wrapper cleanup deferred to #647).
 */
export function SearchModal(props: SearchModalProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleRef = useRef<SearchModalHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountSearchModal({
      app: propsRef.current.app,
      previewDeps: propsRef.current.previewDeps,
      onOpen: (path, target) => propsRef.current.onOpen(path, target),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [props.app]);

  useLayoutEffect(() => {
    handleRef.current?.update({ previewDeps: props.previewDeps });
  }, [props.previewDeps]);

  return null;
}
