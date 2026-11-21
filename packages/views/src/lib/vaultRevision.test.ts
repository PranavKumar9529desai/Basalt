import { describe, expect, it, vi } from "vitest";
import {
  bumpVaultRevision,
  getVaultRevision,
  subscribeVaultRevision,
} from "./vaultRevision";

describe("vault revision", () => {
  it("increments and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeVaultRevision(listener);
    const before = getVaultRevision();
    bumpVaultRevision();
    expect(getVaultRevision()).toBe(before + 1);
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    bumpVaultRevision();
    expect(listener).toHaveBeenCalledOnce();
  });
});
