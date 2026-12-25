import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandService, type CommandService } from "@workspace/commands/pure";
import { clearAppRuntime, setAppRuntime } from "../actions/appRuntimeRef";
import { GestureService } from "./GestureService";

describe("GestureService", () => {
  let service: GestureService;
  let commands: CommandService;
  let executed: string[];

  beforeEach(() => {
    commands = createCommandService();
    executed = [];
    vi.spyOn(commands, "execute").mockImplementation((cmd) => {
      executed.push(cmd);
      return true;
    });
    setAppRuntime({
      app: { commands } as never,
      workspace: {} as never,
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    });
    service = new GestureService();
  });

  afterEach(() => {
    service.stop();
    clearAppRuntime();
    commands.dispose();
  });

  it("registers default recognizers and handlers", () => {
    service.start();

    const backDown = new MouseEvent("mousedown", { button: 3, cancelable: true });
    window.dispatchEvent(backDown);
    expect(backDown.defaultPrevented).toBe(true);

    const backUp = new MouseEvent("mouseup", { button: 3, cancelable: true });
    window.dispatchEvent(backUp);
    expect(backUp.defaultPrevented).toBe(true);

    const backClick = new MouseEvent("auxclick", { button: 3, cancelable: true });
    window.dispatchEvent(backClick);
    expect(backClick.defaultPrevented).toBe(true);
    expect(executed).toEqual(["tabs:navigate-back"]);

    const fwdClick = new MouseEvent("auxclick", { button: 4, cancelable: true });
    window.dispatchEvent(fwdClick);
    expect(fwdClick.defaultPrevented).toBe(true);
    expect(executed).toEqual(["tabs:navigate-back", "tabs:navigate-forward"]);
  });

  it("fires a side-button gesture once per physical click", () => {
    service.start();

    for (const type of ["mousedown", "mouseup", "auxclick"]) {
      window.dispatchEvent(new MouseEvent(type, { button: 3, cancelable: true }));
    }

    expect(executed).toEqual(["tabs:navigate-back"]);
  });

  it("handles 2-finger horizontal trackpad swipe navigation", () => {
    service.start();

    window.dispatchEvent(new WheelEvent("wheel", { deltaX: -60, deltaY: 0 }));
    expect(executed).toContain("tabs:navigate-back");

    executed.length = 0;
    vi.setSystemTime(Date.now() + 1000);

    window.dispatchEvent(new WheelEvent("wheel", { deltaX: 60, deltaY: 0 }));
    expect(executed).toContain("tabs:navigate-forward");
  });

  it("allows registering custom gesture recognizers and handlers", () => {
    const customEvents: string[] = [];
    service.on("custom-gesture", () => {
      customEvents.push("triggered");
    });

    service.registerRecognizer({
      name: "custom-recognizer",
      attach: (dispatch) => {
        dispatch({
          type: "custom-gesture",
          originalEvent: new MouseEvent("click"),
          timestamp: Date.now(),
        });
        return () => {};
      },
    });

    service.start();
    expect(customEvents).toEqual(["triggered"]);
  });
});
