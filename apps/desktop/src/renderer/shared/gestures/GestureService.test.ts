import { beforeEach, describe, expect, it, vi } from "vitest";
import { commandService } from "@workspace/commands/pure";
import { GestureService } from "./GestureService";

describe("GestureService", () => {
  let service: GestureService;

  beforeEach(() => {
    service = new GestureService();
  });

  it("registers default recognizers and handlers", () => {
    const executed: string[] = [];
    vi.spyOn(commandService, "execute").mockImplementation((cmd) => {
      executed.push(cmd);
      return true;
    });

    service.start();

    // Test mouse button 3 (Back)
    const backDown = new MouseEvent("mousedown", {
      button: 3,
      cancelable: true,
    });
    window.dispatchEvent(backDown);
    expect(backDown.defaultPrevented).toBe(true);

    const backUp = new MouseEvent("mouseup", { button: 3, cancelable: true });
    window.dispatchEvent(backUp);
    expect(backUp.defaultPrevented).toBe(true);

    const backClick = new MouseEvent("auxclick", { button: 3, cancelable: true });
    window.dispatchEvent(backClick);
    expect(backClick.defaultPrevented).toBe(true);
    expect(executed).toEqual(["tabs:navigate-back"]);

    // Test mouse button 4 (Forward)
    const fwdClick = new MouseEvent("auxclick", { button: 4, cancelable: true });
    window.dispatchEvent(fwdClick);
    expect(fwdClick.defaultPrevented).toBe(true);
    expect(executed).toEqual(["tabs:navigate-back", "tabs:navigate-forward"]);

    service.stop();
  });

  it("fires a side-button gesture once per physical click", () => {
    const executed: string[] = [];
    vi.spyOn(commandService, "execute").mockImplementation((cmd) => {
      executed.push(cmd);
      return true;
    });

    service.start();

    // One press reaches the DOM as mousedown → mouseup → auxclick. Dispatch
    // on more than one of them and a single click navigates two entries.
    for (const type of ["mousedown", "mouseup", "auxclick"]) {
      window.dispatchEvent(
        new MouseEvent(type, { button: 3, cancelable: true }),
      );
    }

    expect(executed).toEqual(["tabs:navigate-back"]);
    service.stop();
  });

  it("handles 2-finger horizontal trackpad swipe navigation", () => {
    const executed: string[] = [];
    vi.spyOn(commandService, "execute").mockImplementation((cmd) => {
      executed.push(cmd);
      return true;
    });

    service.start();

    // Swipe right (negative deltaX) -> Back
    const swipeRight = new WheelEvent("wheel", { deltaX: -60, deltaY: 0 });
    window.dispatchEvent(swipeRight);
    expect(executed).toContain("tabs:navigate-back");

    // Clear and test swipe left (positive deltaX) after cooldown
    executed.length = 0;
    vi.setSystemTime(Date.now() + 1000);

    const swipeLeft = new WheelEvent("wheel", { deltaX: 60, deltaY: 0 });
    window.dispatchEvent(swipeLeft);
    expect(executed).toContain("tabs:navigate-forward");

    service.stop();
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
    service.stop();
  });
});
