// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { FlatTreeNode } from "../../features/vault";
import { createFileDragService } from "./fileDragService";

const NOTE: FlatTreeNode = {
  name: "note.md",
  path: "note.md",
  kind: "file",
  depth: 0,
  childCount: 0,
};

function pointerEvent(type: string, x: number, y: number, button = 0) {
  return new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true });
}

describe("FileDragService", () => {
  it("isolates drag state across separate host instances", () => {
    const targetA = new EventTarget();
    const targetB = new EventTarget();
    const serviceA = createFileDragService({ target: targetA, onDrop: vi.fn() });
    const serviceB = createFileDragService({ target: targetB, onDrop: vi.fn() });

    serviceA.startPointerSession(NOTE, 0, 0);
    targetA.dispatchEvent(pointerEvent("pointermove", 20, 20));

    expect(serviceA.isDragging()).toBe(true);
    expect(serviceA.getDraggedFile()).toEqual({ path: "note.md", name: "note.md" });
    expect(serviceB.isDragging()).toBe(false);
    expect(serviceB.getDraggedFile()).toBeNull();

    serviceA.dispose();
    serviceB.dispose();
  });

  it("cancels and detaches listeners on reset (vault switch) and dispose (quit)", () => {
    const target = new EventTarget();
    const onDrop = vi.fn();
    const service = createFileDragService({ target, onDrop });
    const seen: boolean[] = [];
    service.subscribe(() => seen.push(service.isDragging()));

    service.startPointerSession(NOTE, 0, 0);
    target.dispatchEvent(pointerEvent("pointermove", 10, 10));
    expect(service.isDragging()).toBe(true);

    service.reset();
    expect(service.isDragging()).toBe(false);
    expect(service.getCursor()).toBeNull();
    target.dispatchEvent(pointerEvent("pointerup", 10, 10));
    expect(onDrop).not.toHaveBeenCalled();

    service.startPointerSession(NOTE, 0, 0);
    target.dispatchEvent(pointerEvent("pointermove", 15, 15));
    expect(service.isDragging()).toBe(true);

    service.dispose();
    expect(service.isDragging()).toBe(false);
    target.dispatchEvent(pointerEvent("pointerup", 15, 15));
    expect(onDrop).not.toHaveBeenCalled();

    service.startPointerSession(NOTE, 0, 0);
    target.dispatchEvent(pointerEvent("pointermove", 30, 30));
    expect(service.isDragging()).toBe(false);
    expect(seen).toEqual([true, false, true]);
  });

  it("dispatches drop on pointerup past threshold and clears state", () => {
    const target = new EventTarget();
    const onDrop = vi.fn();
    const service = createFileDragService({ target, onDrop });

    service.startPointerSession(NOTE, 10, 10);
    target.dispatchEvent(pointerEvent("pointermove", 12, 12));
    expect(service.isDragging()).toBe(false);

    target.dispatchEvent(pointerEvent("pointermove", 25, 25));
    expect(service.isDragging()).toBe(true);

    target.dispatchEvent(pointerEvent("pointerup", 40, 50));
    expect(onDrop).toHaveBeenCalledWith(
      { path: "note.md", name: "note.md" },
      40,
      50,
    );
    expect(service.isDragging()).toBe(false);
    service.dispose();
  });
});
