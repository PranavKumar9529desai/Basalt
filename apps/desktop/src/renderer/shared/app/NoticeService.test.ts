import { afterEach, describe, expect, it, vi } from "vitest";
import { NoticeService } from "./NoticeService";

describe("NoticeService", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("pushes, replaces by id, dismisses, and auto-expires notices", () => {
    vi.useFakeTimers();
    const service = new NoticeService();

    const id1 = service.show({ message: "First" });
    service.show({ id: "fixed", message: "Second", timeoutMs: 1000 });
    expect(service.notices.get().map((n) => n.message)).toEqual([
      "First",
      "Second",
    ]);

    service.show({ id: "fixed", message: "Updated", timeoutMs: 2000 });
    expect(service.notices.get().map((n) => n.message)).toEqual([
      "First",
      "Updated",
    ]);

    vi.advanceTimersByTime(1500);
    expect(service.notices.get().map((n) => n.message)).toEqual([
      "First",
      "Updated",
    ]);

    vi.advanceTimersByTime(500);
    expect(service.notices.get().map((n) => n.id)).toEqual([id1]);

    service.dismiss(id1);
    expect(service.notices.get()).toEqual([]);
    service.dispose();
  });

  it("clears vault-scoped notices and recovery toast on vault switch while keeping host notices", () => {
    vi.useFakeTimers();
    const service = new NoticeService();

    service.show({ id: "host-1", message: "Host notice", scope: "host" });
    service.show({ id: "vault-1", message: "Vault notice", scope: "vault" });
    service.show({ id: "plugin-1", message: "Plugin notice", source: "plugin" });
    service.showRecoveryRestored("notes/restored.md", 6000);

    service.clearForVaultSwitch();
    expect(service.notices.get().map((n) => n.id)).toEqual(["host-1"]);
    expect(service.recoveredPath.get()).toBeNull();

    service.dispose();
    expect(service.notices.get()).toEqual([]);
  });

  it("auto-dismisses recovery toast after timeout and clears timer on manual dismiss", () => {
    vi.useFakeTimers();
    const service = new NoticeService();

    service.showRecoveryRestored("notes/a.md", 6000);
    expect(service.recoveredPath.get()).toBe("notes/a.md");

    vi.advanceTimersByTime(6000);
    expect(service.recoveredPath.get()).toBeNull();

    service.showRecoveryRestored("notes/b.md", 6000);
    service.dismissRecoveryRestored();
    expect(service.recoveredPath.get()).toBeNull();

    vi.advanceTimersByTime(10000);
    expect(service.recoveredPath.get()).toBeNull();
    service.dispose();
  });
});
