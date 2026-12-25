import { useLayoutEffect, useRef } from "react";
import { useKeybindingService } from "@workspace/keybindings/react";
import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { switchVaultOrchestrated } from "../shared/session";
import {
  mountVaultProfile,
  type VaultProfileHandle,
} from "./vaultProfileController";

/**
 * Thin React adapter over the native `mountVaultProfile` controller for
 * remaining legacy/test React surfaces.
 */
export function VaultProfile() {
  const commands = useKeybindingService().getCommandService();
  const vaultPath = useViewServices().vaultPath;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<VaultProfileHandle | null>(null);

  const vaultPathRef = useRef(vaultPath);
  vaultPathRef.current = vaultPath;
  const hasVault = Boolean(vaultPath);

  useLayoutEffect(() => {
    const host = hostRef.current;
    const initialPath = vaultPathRef.current;
    if (!host || !hasVault || !initialPath) return;
    const handle = mountVaultProfile({
      vaultPath: initialPath,
      commands,
      endpoints: getViewEndpoints(),
      onSwitchVault: switchVaultOrchestrated,
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [commands, hasVault]);

  useLayoutEffect(() => {
    if (vaultPath) handleRef.current?.update({ vaultPath });
  }, [vaultPath]);

  if (!vaultPath) return null;

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
