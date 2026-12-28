import { EventBus } from "@workspace/app-api";
import {
  createEndpointTables,
  type AppUpdateSnapshot,
  type EndpointTables,
} from "@workspace/platform";
import { describe, expect, it, vi } from "vitest";
import { SettingsClient } from "../shared/app/SettingsClient";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { SETTINGS_DEFAULTS } from "../../../../../packages/platform/src/generated/settings-schema.generated";
import { UpdateController } from "./updateController";

function makeSnapshot(
  overrides: Partial<AppUpdateSnapshot> = {},
): AppUpdateSnapshot {
  return {
    status: "idle",
    currentVersion: "1.0.0",
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    releaseUrl: null,
    progress: null,
    error: null,
    autoCheckUpdates: true,
    canAutoInstall: true,
    supported: true,
    ...overrides,
  };
}

interface Harness {
  transport: FakeTransport;
  endpoints: EndpointTables;
  settings: SettingsClient;
  controller: UpdateController;
}

function makeHarness(
  options: {
    settings?: Record<string, unknown>;
    initial?: AppUpdateSnapshot;
  } = {},
): Harness {
  const transport = createFakeTransport();
  const endpoints = createEndpointTables(transport);
  const events = new EventBus();
  const initial = options.initial ?? makeSnapshot();
  const settings = new SettingsClient(
    transport,
    events,
    options.settings ?? {},
    SETTINGS_DEFAULTS as Record<string, unknown>,
  );
  transport.setResult("host_update_get_state", initial);
  transport.setResult(
    "host_update_set_auto_check",
    (args: Record<string, unknown> | undefined) =>
      makeSnapshot({
        ...initial,
        autoCheckUpdates: args?.enabled !== false,
      }),
  );
  transport.setResult("set_setting", undefined);
  const controller = new UpdateController({
    endpoints,
    settings,
    listen: transport.listen,
  });
  return { transport, endpoints, settings, controller };
}

describe("UpdateController", () => {
  it("hydrates host state, follows app://update-state pushes, and unsubscribes on dispose", async () => {
    const available = makeSnapshot({
      status: "available",
      availableVersion: "2.0.0",
      releaseUrl: "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
    });
    const harness = makeHarness({ initial: available });
    const { controller, transport } = harness;
    try {
      await controller.start();
      expect(controller.state.get().status).toBe("available");
      expect(controller.getState().availableVersion).toBe("2.0.0");
      expect(transport.listenerCount("app://update-state")).toBe(1);

      const seen: string[] = [];
      const unsubscribe = controller.state.subscribe((snapshot) => {
        seen.push(snapshot.status);
      });
      transport.emit(
        "app://update-state",
        makeSnapshot({
          status: "downloading",
          availableVersion: "2.0.0",
          progress: 42,
        }),
      );
      expect(controller.getState().status).toBe("downloading");
      expect(controller.getState().progress).toBe(42);
      expect(seen).toEqual(["downloading"]);
      unsubscribe();

      controller.dispose();
      expect(transport.listenerCount("app://update-state")).toBe(0);
      transport.emit("app://update-state", makeSnapshot({ status: "downloaded" }));
      expect(controller.getState().status).toBe("downloading");
    } finally {
      controller.dispose();
    }
  });

  it("syncs autoCheckUpdates to Main on boot and whenever the setting changes", async () => {
    const harness = makeHarness({ settings: { autoCheckUpdates: false } });
    const { controller, settings, transport } = harness;
    try {
      await controller.start();
      expect(transport.callsTo("host_update_set_auto_check").at(-1)?.args).toEqual({
        enabled: false,
      });
      expect(controller.getState().autoCheckUpdates).toBe(false);

      await settings.set("autoCheckUpdates", true);
      await vi.waitFor(() => {
        expect(controller.getState().autoCheckUpdates).toBe(true);
      });
      expect(transport.callsTo("host_update_set_auto_check").at(-1)?.args).toEqual({
        enabled: true,
      });

      await controller.setAutoCheckUpdates(false);
      expect(settings.get("autoCheckUpdates")).toBe(false);
      expect(controller.getState().autoCheckUpdates).toBe(false);
      expect(transport.callsTo("host_update_set_auto_check").at(-1)?.args).toEqual({
        enabled: false,
      });
    } finally {
      controller.dispose();
    }
  });

  it("runs manual check, download, and install through the host RPC endpoints", async () => {
    const harness = makeHarness();
    const { controller, transport } = harness;
    try {
      await controller.start();
      transport.setResult(
        "host_update_check",
        makeSnapshot({ status: "available", availableVersion: "2.1.0" }),
      );
      await expect(controller.checkNow()).resolves.toMatchObject({
        status: "available",
        availableVersion: "2.1.0",
      });

      transport.setResult(
        "host_update_download",
        makeSnapshot({
          status: "downloading",
          availableVersion: "2.1.0",
          progress: 25,
        }),
      );
      await expect(controller.download()).resolves.toMatchObject({
        status: "downloading",
        progress: 25,
      });

      transport.setResult(
        "host_update_install",
        makeSnapshot({
          status: "downloaded",
          availableVersion: "2.1.0",
          progress: 100,
        }),
      );
      await expect(controller.installOrOpenRelease()).resolves.toMatchObject({
        status: "downloaded",
      });
      expect(transport.callsTo("host_update_check")).toHaveLength(1);
      expect(transport.callsTo("host_update_download")).toHaveLength(1);
      expect(transport.callsTo("host_update_install")).toHaveLength(1);
    } finally {
      controller.dispose();
    }
  });

  it("surfaces explicit errors for manual actions without throwing", async () => {
    const harness = makeHarness();
    const { controller, transport } = harness;
    try {
      await controller.start();
      transport.setError("host_update_check", "internal", "network unavailable");
      const checked = await controller.checkNow();
      expect(checked.status).toBe("error");
      expect(checked.error).toContain("network unavailable");
      expect(controller.getState().error).toContain("network unavailable");

      transport.setResult("host_update_download", makeSnapshot({ availableVersion: "2.1.0" }));
      transport.setError("host_update_download", "internal", "disk full");
      const downloaded = await controller.download();
      expect(downloaded.status).toBe("error");
      expect(downloaded.error).toContain("disk full");
    } finally {
      controller.dispose();
    }
  });

  it("ignores invalid host payloads and keeps the current snapshot", async () => {
    const harness = makeHarness();
    const { controller, transport } = harness;
    try {
      await controller.start();
      transport.setResult("host_update_check", { status: "available" });
      const result = await controller.checkNow();
      expect(result.status).toBe("idle");
      expect(result.availableVersion).toBeNull();
    } finally {
      controller.dispose();
    }
  });
});
