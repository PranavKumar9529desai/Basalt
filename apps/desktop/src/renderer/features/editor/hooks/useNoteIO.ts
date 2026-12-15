import { useMemo, useState } from "react";
import {
  bridgeHostAdapter,
  createDirectTransport,
  getPlatform,
  snapshotGeneration,
  type DirectPortLike,
  type DirectTransport,
} from "@workspace/platform";
import {
  DirectFrameKind,
  decodeDirectFrame,
  encodeDirectError,
  isDirectFrame,
} from "@workspace/platform/direct-wire";
import type { PastePolicy } from "@workspace/views";
import type { SaveStatus } from "../types";
import { createLegacyNoteIoTransport, createNoteIO, type NoteIoTransport } from "../lib/noteIO";
import { useLatestRef } from "./useLatestRef";

type PortMessageHandler = ((event: { data: unknown }) => void) | null;

interface ShimRealPort {
  postMessage(data: Uint8Array): void;
  onmessage: PortMessageHandler;
  onclose: ((event: unknown) => void) | null;
  start(): void;
}

/**
 * One `DirectPortLike` over the transferred core port, shared with the
 * legacy bulk handler (`corePort`) that owns `port.onmessage` for v3
 * frames. The shim installs a dispatcher as the port handler and routes by
 * frame version: v4 direct frames go to the direct transport, every other
 * frame goes to the handler corePort installed. CorePort attaches lazily
 * (first bulk call) and can overwrite the dispatcher, so each direct post
 * re-checks the installed handler and recaptures the legacy one first.
 * Frames posted before the port arrives queue and flush on attach; a
 * replacement port settles tracked requests with a coded error frame.
 */
export class CorePortShim implements DirectPortLike {
  private real: ShimRealPort | null = null;
  private directMessage: PortMessageHandler = null;
  private directClose: ((event: unknown) => void) | null = null;
  private legacyMessage: PortMessageHandler = null;
  private legacyClose: ((event: unknown) => void) | null = null;
  private queued: Uint8Array[] = [];
  private pending = new Map<number, number>();
  private transport: DirectTransport | null = null;

  private readonly dispatchMessage = (event: { data: unknown }): void => {
    if (isDirectFrame(event.data)) {
      try {
        const frame = decodeDirectFrame(event.data as ArrayBuffer | ArrayBufferView);
        if (frame.kind !== DirectFrameKind.Request) this.pending.delete(frame.requestId);
      } catch {
        // Undecodable direct frames belong to the direct handler's drop count.
      }
      this.directMessage?.(event);
      return;
    }
    this.legacyMessage?.(event);
  };

  private readonly dispatchClose = (event: unknown): void => {
    this.legacyClose?.(event);
    this.directClose?.(event);
  };

  get attached(): boolean {
    return this.real !== null;
  }

  bindTransport(transport: DirectTransport): void {
    this.transport = transport;
  }

  set onmessage(handler: PortMessageHandler) {
    this.directMessage = handler;
    this.install();
  }

  get onmessage(): PortMessageHandler {
    return this.directMessage;
  }

  set onclose(handler: ((event: unknown) => void) | null) {
    this.directClose = handler;
    this.install();
  }

  get onclose(): ((event: unknown) => void) | null {
    return this.directClose;
  }

  start(): void {
    // The real port starts on attach; queued frames flush then.
  }

  postMessage(data: Uint8Array): void {
    if (!this.real) {
      this.queued.push(data);
      return;
    }
    this.install();
    this.track(data);
    this.real.postMessage(data);
  }

  attachRealPort(port: ShimRealPort): void {
    const replacing = this.real !== null;
    if (replacing) this.settlePending();
    this.real = port;
    this.legacyMessage = null;
    this.legacyClose = null;
    this.install();
    port.start();
    const queued = this.queued;
    this.queued = [];
    for (const frame of queued) {
      this.track(frame);
      port.postMessage(frame);
    }
    if (replacing) this.transport?.attachPort(this);
  }

  private install(): void {
    const port = this.real;
    if (!port) return;
    if (port.onmessage !== this.dispatchMessage) {
      const current = port.onmessage;
      if (current && current !== this.dispatchMessage) this.legacyMessage = current;
      port.onmessage = this.dispatchMessage;
    }
    if (port.onclose !== this.dispatchClose) {
      const current = port.onclose;
      if (current && current !== this.dispatchClose) this.legacyClose = current;
      port.onclose = this.dispatchClose;
    }
  }

  private track(data: Uint8Array): void {
    try {
      const frame = decodeDirectFrame(data);
      if (frame.kind === DirectFrameKind.Request) {
        this.pending.set(frame.requestId, frame.generation);
      }
    } catch {
      // Not a decodable request frame; nothing to track.
    }
  }

  private settlePending(): void {
    const pending = [...this.pending.keys()];
    this.pending.clear();
    if (!this.directMessage) return;
    const generation = snapshotGeneration();
    for (const requestId of pending) {
      this.directMessage({
        data: encodeDirectError(requestId, generation, "core_restarted", "core restarted"),
      });
    }
  }
}

let noteIoTransportSingleton: NoteIoTransport | null = null;

/**
 * The app transport for note IO: the direct port transport once the
 * transferred core port arrives, the legacy query adapter until then (and
 * for the whole session when the one-shot preload transfer already fired
 * before this listener registered). Sends route per call on shim attach
 * state; attachment bytes travel the direct byte route when attached.
 */
function getNoteIoTransport(): NoteIoTransport {
  if (noteIoTransportSingleton) return noteIoTransportSingleton;
  const legacy = createLegacyNoteIoTransport();
  if (getPlatform().runtime !== "electron" || typeof window === "undefined") {
    noteIoTransportSingleton = legacy;
    return noteIoTransportSingleton;
  }
  const shim = new CorePortShim();
  const transport = createDirectTransport({
    port: shim,
    host: bridgeHostAdapter((cmd, args) => getPlatform().invoke(cmd, args)),
  });
  shim.bindTransport(transport);
  const onPortMessage = (event: MessageEvent): void => {
    if (event.source === window && event.data === "basalt:core-port") {
      const port = event.ports?.[0];
      if (port) shim.attachRealPort(port as unknown as ShimRealPort);
    }
    // One-shot listener, re-armed per message so the replacement port after
    // a core restart lands on the same handler.
    window.addEventListener("message", onPortMessage, { once: true });
  };
  window.addEventListener("message", onPortMessage, { once: true });
  window.postMessage("basalt:core-ready", "*");
  noteIoTransportSingleton = {
    send: (command, args, options) =>
      shim.attached ? transport.send(command, args, options) : legacy.send(command, args),
    sendBytes: (command, args, bytes, options) =>
      shim.attached
        ? transport.sendBytes(command, args, bytes, options)
        : legacy.sendBytes(command, args, bytes),
  };
  return noteIoTransportSingleton;
}

/**
 * useNoteIO — the React state half of note file I/O; the typed transport
 * wrappers and single-flight dedup live in the stateless `createNoteIO`
 * service (`lib/noteIO.ts`), injected with these two UI setters. The direct
 * transport singleton is built here because acquiring the transferred core
 * port is a renderer-lifetime concern of the hook's owner. Owns NO document
 * state: the document lives in CodeMirror (per-tab EditorStates owned by
 * EditorView). This hook only owns the status line + save-status state the
 * editor surface renders and mirrors backlinks into the active-note store.
 */
export function useNoteIO(
  getPastePolicy?: () => Pick<PastePolicy, "pasteMediaFetch">,
  refreshTree?: () => Promise<void>,
  getActiveNote?: () => { path: string; name: string } | null,
) {
  const [status, setStatus] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  // The controller keeps the first `io` for the pane's whole life, so the
  // policy must be read through a ref: the shell hands in a fresh closure and
  // each paste must see the current setting.
  const policyRef = useLatestRef(getPastePolicy);

  const io = useMemo(
    () =>
      createNoteIO({
        transport: getNoteIoTransport(),
        setStatus,
        setSaveStatus,
        getPastePolicy: () => policyRef.current?.(),
        refreshTree,
        getActiveNote,
      }),
    [getActiveNote, policyRef, refreshTree],
  );

  return { ...io, status, saveStatus };
}
