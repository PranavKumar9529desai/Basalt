import { useEffect, useRef } from "react";
import type { ViewServices } from "../types/index";
import { useViewServices } from "../services/useViewServices";
import { DocumentAuthority } from "../document/authority";

/** Read the view services without requiring a provider (isolated tests). */
export function readViewServices(): ViewServices | null {
  try {
    return useViewServices();
  } catch {
    return null;
  }
}

/** Hub-owned authority when services provide one; a per-hook one otherwise. */
export function useDocumentAuthority(
  services: ViewServices | null,
): DocumentAuthority {
  const holder = useRef<{ authority: DocumentAuthority; owned: boolean } | null>(
    null,
  );
  if (!holder.current) {
    holder.current = services?.documentAuthority
      ? { authority: services.documentAuthority, owned: false }
      : { authority: new DocumentAuthority(), owned: true };
  }
  const owned = holder.current.owned;
  const authority = holder.current.authority;
  useEffect(() => {
    if (!owned) return;
    return () => authority.dispose();
  }, [authority, owned]);
  return authority;
}

/**
 * Attach the shell's external-change source to the authority. The authority
 * keeps ONE subscription no matter how many leaves call this.
 */
export function useExternalSource(
  authority: DocumentAuthority,
  services: ViewServices | null,
): void {
  useEffect(() => {
    const subscribe = services?.onFileChanged;
    if (!subscribe) return;
    const handle = authority.attachExternalSource(subscribe);
    return () => handle.dispose();
  }, [authority, services]);
}
