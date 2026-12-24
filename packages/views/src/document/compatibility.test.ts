import { describe, expect, it } from "vitest";
import {
  DocumentAuthority as ApiDocumentAuthority,
  DocumentConflictError as ApiDocumentConflictError,
  DocumentPath as ApiDocumentPath,
  EventBus as ApiEventBus,
  ViewStateRegistry as ApiViewStateRegistry,
  WorkingCopyRegistry as ApiWorkingCopyRegistry,
  isDocumentConflictError as apiIsDocumentConflictError,
  normalizePasteMediaFetch as apiNormalizePasteMediaFetch,
  stableDocumentFingerprint as apiStableFingerprint,
} from "@workspace/app-api";
import { DocumentAuthority } from "./authority";
import { stableDocumentFingerprint } from "./fingerprint";
import { DocumentPath } from "./documentPath";
import { DocumentConflictError, isDocumentConflictError } from "./types";
import { ViewStateRegistry } from "../registry/viewStateRegistry";
import { WorkingCopyRegistry } from "../registry/workingCopyRegistry";
import { normalizePasteMediaFetch } from "../types/services";
import { EventBus } from "../../../../apps/desktop/src/renderer/shared/app/EventBus";

describe("app-api compatibility re-exports", () => {
  it("re-exports the canonical document and registry classes by identity", () => {
    expect(DocumentAuthority).toBe(ApiDocumentAuthority);
    expect(DocumentPath).toBe(ApiDocumentPath);
    expect(DocumentConflictError).toBe(ApiDocumentConflictError);
    expect(isDocumentConflictError).toBe(apiIsDocumentConflictError);
    expect(normalizePasteMediaFetch).toBe(apiNormalizePasteMediaFetch);
    expect(ViewStateRegistry).toBe(ApiViewStateRegistry);
    expect(WorkingCopyRegistry).toBe(ApiWorkingCopyRegistry);
    expect(stableDocumentFingerprint).toBe(apiStableFingerprint);
    expect(EventBus).toBe(ApiEventBus);
  });

  it("keeps the compatibility document surface usable", async () => {
    const authority = new DocumentAuthority();
    const adapter = {
      serialize: () => ({ text: "v1" }),
      load: async () => ({ doc: { text: "v1" }, rev: "r1" }),
      persist: async () => "r2",
      fingerprint: (doc: { text: string }) => JSON.stringify(doc),
      apply: () => undefined,
    };
    const lease = await authority.open("note.md", "leaf-1", adapter);
    expect(lease.path).toBe("note.md");
    expect(lease.state()).toBe("clean");
    expect(DocumentConflictError).toBeTypeOf("function");
    expect(isDocumentConflictError(new DocumentConflictError())).toBe(true);
    expect(typeof DocumentPath).toBe("function");
    lease.release();

    const states = new ViewStateRegistry();
    const off = states.register("tab-1", {
      getViewState: () => ({ scroll: 12 }),
    });
    expect(states.harvest("tab-1")).toEqual({ scroll: 12 });
    off.dispose();
    expect(states.size).toBe(0);

    const copies = new WorkingCopyRegistry();
    let dirty = true;
    copies.register({
      id: "tab-1",
      path: "note.md",
      isDirty: () => dirty,
      flush: async () => undefined,
      discard: () => {
        dirty = false;
      },
    });
    expect(copies.isDirty("note.md")).toBe(true);
    expect(copies.discardPath("note.md")).toBe(1);
    expect(copies.isDirty()).toBe(false);
  });
});
