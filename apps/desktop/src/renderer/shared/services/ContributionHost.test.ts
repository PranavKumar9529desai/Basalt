import {
  CommandService,
  type CommandDeclaration,
  type CommandDeclarationServices,
  type CommandId,
} from "@workspace/commands/pure";
import { KeybindingService } from "@workspace/keybindings/pure";
import type { ViewDescriptor } from "../app/types";
import { ViewRegistry } from "../app/ViewRegistry";
import { describe, expect, it, vi } from "vitest";
import {
  ContributionCollisionError,
  ContributionHost,
  featureOwner,
  pluginOwner,
} from "./ContributionHost";

function harness() {
  const service = new CommandService();
  const keybindings = new KeybindingService({ commands: service });
  const views = new ViewRegistry();
  const runPluginCommand = vi.fn();
  const commands: CommandDeclarationServices = {
    service,
    keybindings: {
      register(binding) {
        keybindings.register(binding);
        return { dispose: () => keybindings.unregister(binding.key) };
      },
    },
  };
  const host = new ContributionHost({ commands, views, runPluginCommand });
  return { host, service, keybindings, views, runPluginCommand };
}

function declaration(id: string, action: () => void = () => {}): CommandDeclaration {
  return {
    id: id as CommandId,
    name: id,
    icon: "command",
    available: () => true,
    action,
  };
}

function view(type: string): ViewDescriptor {
  return { type, name: type, title: type, navigation: true, component: () => null };
}

describe("ContributionHost", () => {
  it("registers exactly the declared contributions and disposes them symmetrically", () => {
    const { host, service, views } = harness();

    const registration = host.apply(featureOwner("app-shell"), {
      commands: [declaration("host:first")],
      views: [view("host-view")],
    });

    expect(service.hasCommand("host:first")).toBe(true);
    expect(views.get("host-view")?.name).toBe("host-view");

    registration.dispose();
    expect(service.hasCommand("host:first")).toBe(false);
    expect(views.get("host-view")).toBeUndefined();
  });

  it("restores commands, keybindings and views after a StrictMode-style unmount and remount", () => {
    const { host, service, keybindings, views } = harness();
    const owner = featureOwner("app-shell");
    const contributions = {
      commands: [{ ...declaration("host:remount"), defaultKeybinding: "CmdOrCtrl+Shift+K" }],
      views: [view("host-remount-view")],
    };

    const first = host.apply(owner, contributions);
    expect(service.execute("host:remount")).toBe(true);
    expect(keybindings.bindingForCommand("host:remount")?.key).toBe(
      "CmdOrCtrl+Shift+K",
    );
    expect(views.get("host-remount-view")).toBeDefined();

    first.dispose();
    expect(service.hasCommand("host:remount")).toBe(false);
    expect(keybindings.bindingForCommand("host:remount")).toBeUndefined();
    expect(views.get("host-remount-view")).toBeUndefined();

    const second = host.apply(owner, contributions);
    expect(service.execute("host:remount")).toBe(true);
    expect(keybindings.bindingForCommand("host:remount")?.key).toBe(
      "CmdOrCtrl+Shift+K",
    );
    expect(views.get("host-remount-view")).toBeDefined();
    second.dispose();
  });

  it("produces the same registry state for a feature owner and a plugin owner across a disable/enable cycle", () => {
    const { host, service, views } = harness();
    const id = "host:parity";
    const type = "host-parity-view";
    const contributions = { commands: [declaration(id)], views: [view(type)] };

    const feature = host.apply(featureOwner("feature-parity"), contributions);
    expect(service.hasCommand(id)).toBe(true);
    expect(views.get(type)).toBeDefined();
    feature.dispose();
    expect(service.hasCommand(id)).toBe(false);
    expect(views.get(type)).toBeUndefined();

    const plugin = host.apply(pluginOwner("plugin-parity"), contributions);
    expect(service.hasCommand(id)).toBe(true);
    expect(views.get(type)).toBeDefined();
    expect(host.ownerOf("command", id)).toEqual(pluginOwner("plugin-parity"));
    plugin.dispose();
    expect(service.hasCommand(id)).toBe(false);
    expect(views.get(type)).toBeUndefined();
  });

  it("re-applying an owner replaces its registrations and a stale disposable cannot remove them", () => {
    const { host, service, views } = harness();
    const owner = featureOwner("app-shell");
    const firstAction = vi.fn();
    const secondAction = vi.fn();

    const first = host.apply(owner, {
      commands: [declaration("host:twice", firstAction)],
      views: [view("host-twice-old")],
    });
    const second = host.apply(owner, {
      commands: [declaration("host:twice", secondAction)],
      views: [view("host-twice-new")],
    });

    expect(
      service.getAllCommands().filter((command) => command.id === "host:twice"),
    ).toHaveLength(1);
    expect(
      views.getAll().filter((descriptor) => descriptor.type.startsWith("host-twice")),
    ).toHaveLength(1);
    expect(views.get("host-twice-old")).toBeUndefined();
    expect(views.get("host-twice-new")).toBeDefined();

    service.execute("host:twice");
    expect(secondAction).toHaveBeenCalledOnce();
    expect(firstAction).not.toHaveBeenCalled();

    first.dispose();
    expect(service.hasCommand("host:twice")).toBe(true);
    expect(views.get("host-twice-new")).toBeDefined();

    second.dispose();
    second.dispose();
    expect(service.hasCommand("host:twice")).toBe(false);
    expect(views.get("host-twice-new")).toBeUndefined();
  });

  it("reports a named collision and keeps the first owner's declaration as the winner", () => {
    const { host, service, views, runPluginCommand } = harness();
    const winnerAction = vi.fn();
    const loserAction = vi.fn();
    host.apply(featureOwner("one"), {
      commands: [declaration("host:collide", winnerAction)],
      views: [{ ...view("host-collide"), title: "first", name: "first" }],
    });

    let caught: unknown;
    try {
      host.apply(pluginOwner("two"), {
        commands: [
          declaration("host:new"),
          declaration("host:collide", loserAction),
        ],
        views: [{ ...view("host-collide"), title: "second", name: "second" }],
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ContributionCollisionError);
    const diagnostic = caught as ContributionCollisionError;
    expect(diagnostic.id).toBe("host:collide");
    expect(diagnostic.owners).toEqual(["plugin:two", "feature:one"]);
    expect(diagnostic.message).toContain("host:collide");

    expect(service.hasCommand("host:new")).toBe(false);
    expect(host.ownerOf("command", "host:collide")).toEqual(featureOwner("one"));
    expect(views.get("host-collide")?.name).toBe("first");
    service.execute("host:collide");
    expect(winnerAction).toHaveBeenCalledOnce();
    expect(loserAction).not.toHaveBeenCalled();
    expect(runPluginCommand).not.toHaveBeenCalled();
  });

  it("scopes a plugin-owned command to its owning plugin", () => {
    const { host, service, runPluginCommand } = harness();
    const guestAction = vi.fn();
    host.apply(pluginOwner("alpha"), {
      commands: [declaration("plugin:scoped", guestAction)],
    });

    expect(service.execute("plugin:scoped")).toBe(true);
    expect(runPluginCommand).toHaveBeenCalledWith("alpha", "plugin:scoped");
    expect(guestAction).not.toHaveBeenCalled();
    expect(host.ownerOf("command", "plugin:scoped")).toEqual(
      pluginOwner("alpha"),
    );
  });

  it("keeps a mount-declared runtime command working across a remount beside boot contributions", () => {
    const { host, service } = harness();
    const boot = host.apply(featureOwner("app-shell"), {
      commands: [declaration("editor:save")],
    });
    const runtimeAction = vi.fn();
    const mount = () =>
      host.apply(featureOwner("shell"), {
        commands: [
          {
            ...declaration("command-palette:open", runtimeAction),
            defaultKeybinding: "CmdOrCtrl+K",
          },
        ],
      });

    const first = mount();
    expect(service.execute("command-palette:open")).toBe(true);
    expect(runtimeAction).toHaveBeenCalledOnce();

    first.dispose();
    expect(service.hasCommand("command-palette:open")).toBe(false);
    expect(service.hasCommand("editor:save")).toBe(true);

    const second = mount();
    expect(service.execute("command-palette:open")).toBe(true);
    expect(runtimeAction).toHaveBeenCalledTimes(2);
    expect(service.hasCommand("editor:save")).toBe(true);

    second.dispose();
    boot.dispose();
  });

  it("runs a feature-owned command from its own declaration, not through the plugin host", () => {
    const { host, service, runPluginCommand } = harness();
    const localAction = vi.fn();
    host.apply(featureOwner("app-shell"), {
      commands: [declaration("host:local", localAction)],
    });

    expect(service.execute("host:local")).toBe(true);
    expect(localAction).toHaveBeenCalledOnce();
    expect(runPluginCommand).not.toHaveBeenCalled();
  });

  it("registers native BasaltView descriptors and keybindings and unregisters them on dispose", () => {
    const { host, service, keybindings, views } = harness();
    const reg = host.apply(pluginOwner("native-p"), {
      commands: [declaration("native-p:run")],
      views: [
        {
          type: "native-plugin-view",
          name: "Native",
          createView: () => ({
            type: "native-plugin-view",
            mount() {},
            dispose() {},
          }),
        },
      ],
      keybindings: [
        {
          key: "CmdOrCtrl+Alt+P",
          command: "native-p:run" as CommandId,
        },
      ],
    });

    expect(service.hasCommand("native-p:run")).toBe(true);
    expect(views.isNative("native-plugin-view")).toBe(true);
    expect(keybindings.bindingForCommand("native-p:run")?.key).toBe("CmdOrCtrl+Alt+P");

    reg.dispose();
    expect(service.hasCommand("native-p:run")).toBe(false);
    expect(views.has("native-plugin-view")).toBe(false);
    expect(keybindings.bindingForCommand("native-p:run")).toBeUndefined();
  });

  it("rolls back already-registered entries when apply throws partway through", () => {
    const service = new CommandService();
    const views = new ViewRegistry();
    const host = new ContributionHost({
      commands: {
        service,
        keybindings: {
          register() {
            throw new Error("keybinding boom");
          },
        },
      },
      views,
      runPluginCommand: () => {},
    });

    expect(() =>
      host.apply(pluginOwner("broken"), {
        commands: [declaration("broken:cmd")],
        views: [view("broken-view")],
        keybindings: [
          {
            key: "CmdOrCtrl+Alt+B",
            command: "broken:cmd" as CommandId,
          },
        ],
      }),
    ).toThrow("keybinding boom");

    expect(service.hasCommand("broken:cmd")).toBe(false);
    expect(views.has("broken-view")).toBe(false);
    expect(host.ownerOf("command", "broken:cmd")).toBeUndefined();
    expect(host.ownerOf("view", "broken-view")).toBeUndefined();
  });
});
