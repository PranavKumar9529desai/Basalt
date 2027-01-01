import { describe, expect, it } from "vitest";
import { hyprlandSilentEvalArgs, sanitizeElectronEnv, shouldUseHyprlandSilent } from "./dev";

describe("agent dev launch hygiene", () => {
  it("sanitizes ELECTRON_RUN_AS_NODE without mutating the source env", () => {
    const source = { ELECTRON_RUN_AS_NODE: "1", PATH: "/bin", KEEP: "yes" };
    const env = sanitizeElectronEnv(source);
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(env.PATH).toBe("/bin");
    expect(env.KEEP).toBe("yes");
    expect(source.ELECTRON_RUN_AS_NODE).toBe("1");
  });

  it("builds a silent off-focus Hyprland eval command, never dispatch workspace/focus", () => {
    const args = hyprlandSilentEvalArgs("node script.js", "2 silent");
    expect(args[0]).toBe("eval");
    expect(args[1]).toContain("hl.exec_cmd");
    expect(args[1]).toContain('workspace = "2 silent"');
    expect(args[1]).not.toContain("dispatch workspace");
    expect(args[1]).not.toContain("focuswindow");
  });

  it("only enables the Hyprland path on Linux with a Hyprland signature", () => {
    const signature = process.env.HYPRLAND_INSTANCE_SIGNATURE;
    try {
      process.env.HYPRLAND_INSTANCE_SIGNATURE = "sig";
      expect(shouldUseHyprlandSilent({ HYPRLAND_INSTANCE_SIGNATURE: "sig" })).toBe(
        process.platform === "linux",
      );
      expect(shouldUseHyprlandSilent({})).toBe(false);
    } finally {
      if (signature === undefined) delete process.env.HYPRLAND_INSTANCE_SIGNATURE;
      else process.env.HYPRLAND_INSTANCE_SIGNATURE = signature;
    }
  });
});
