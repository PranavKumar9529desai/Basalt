import React, { useLayoutEffect, useRef } from "react";

import {
  mountThemePickerModal,
  type ThemePickerModalHandle,
} from "./ThemePickerModal.native";
import { useLiveThemePreviewStore } from "../lib/useLiveThemePreview";
import type { ThemeId } from "@workspace/theme/manifest";
import type { RevealOrigin } from "../lib/theme-transition";

/**
 * ThemePickerModal — Omarchy-inspired 3D Coverflow Theme Switcher Modal (T5).
 *
 * Thin React adapter over `mountThemePickerModal`; the native modal owns the
 * carousel, keyboard navigation, and dialog lifecycle (wrapper cleanup
 * deferred to #647).
 */
export const ThemePickerModal: React.FC = () => {
  const isOpen = useLiveThemePreviewStore((s) => s.isOpen);
  const initialThemeId = useLiveThemePreviewStore((s) => s.initialThemeId);
  const commit = useLiveThemePreviewStore((s) => s.commit);
  const revert = useLiveThemePreviewStore((s) => s.revert);
  const setCandidate = useLiveThemePreviewStore((s) => s.setCandidate);

  const callbacksRef = useRef({ commit, revert, setCandidate });
  callbacksRef.current = { commit, revert, setCandidate };
  const initialThemeIdRef = useRef(initialThemeId);
  initialThemeIdRef.current = initialThemeId;
  const handleRef = useRef<ThemePickerModalHandle | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const handle = mountThemePickerModal({
      isOpen: true,
      initialThemeId: initialThemeIdRef.current,
      onSelectTheme: (id) => callbacksRef.current.setCandidate(id as ThemeId),
      onCommit: (origin) =>
        callbacksRef.current.commit(origin as RevealOrigin | undefined),
      onRevert: () => callbacksRef.current.revert(),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    handleRef.current?.update({ initialThemeId });
  }, [initialThemeId]);

  if (!isOpen) return null;
  return null;
};
