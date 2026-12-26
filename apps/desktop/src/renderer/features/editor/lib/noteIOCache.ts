import {
  expectSuccess,
  type DirectTransport,
  type EndpointTables,
} from "@workspace/platform";
import { SingleFlight } from "@workspace/utils/pure";
import type { QueryResult, TaskQuery } from "@workspace/editor";
import { GenerationFlight } from "./generationFlight";
import type { NoteReadResult } from "./controller/types";

/** Transport slice note IO rides (the hub direct transport). */
export type NoteIoTransport = Pick<DirectTransport, "send" | "sendBytes">;

function sendCmd<T>(
  transport: NoteIoTransport,
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return transport.send<T>(command, args).then(expectSuccess);
}

/**
 * Vault-lifetime note I/O single-flight caches. One instance is owned by the
 * vault presentation and injected into every note controller/IO; there is no
 * module-level mutable cache.
 */
export class NoteIOCache {
  private taskQueryFlight: SingleFlight<QueryResult> | null = null;
  private readFlight: GenerationFlight<string> | null = null;
  private readRevFlight: GenerationFlight<NoteReadResult> | null = null;
  private lastLanded: { text: string } | null = null;

  private tasksFlight(): SingleFlight<QueryResult> {
    return (this.taskQueryFlight ??= new SingleFlight<QueryResult>());
  }

  runTasksQueryOnce(
    query: TaskQuery,
    transport: NoteIoTransport,
  ): Promise<QueryResult> {
    return this.tasksFlight().do(JSON.stringify(query), () =>
      sendCmd<QueryResult>(transport, "get_tasks"),
    );
  }

  prefetchNote(path: string, transport: NoteIoTransport): Promise<string> {
    if (!path || path.startsWith("view://")) return Promise.resolve("");
    return (this.readFlight ??= new GenerationFlight<string>()).do(path, () =>
      sendCmd<string>(transport, "open_note", { path }),
    );
  }

  readNoteWithRev(
    path: string,
    endpoints: Pick<EndpointTables, "binaryBody">,
  ): Promise<NoteReadResult> {
    if (!path || path.startsWith("view://")) {
      return Promise.resolve({ content: "", rev: "" });
    }
    return (this.readRevFlight ??= new GenerationFlight<NoteReadResult>()).do(
      path,
      async () => {
        const bundle = await endpoints.binaryBody
          .open_note_bundle({ path })
          .then(expectSuccess);
        const content = new TextDecoder("utf-8", { fatal: true }).decode(
          bundle.body,
        );
        const { rev, viewState, fingerprint } = bundle.metadata;
        const result: NoteReadResult = { content, rev };
        if (typeof fingerprint === "string" && fingerprint.length > 0) {
          result.fingerprint = fingerprint;
        }
        if (viewState) {
          try {
            result.viewState = JSON.parse(viewState);
          } catch {
            // Malformed view state falls back to a clean open.
          }
        }
        return result;
      },
    );
  }

  invalidateNoteCache(path?: string): void {
    this.readFlight?.invalidate(path);
    this.readRevFlight?.invalidate(path);
  }

  /** Text the last rich paste actually landed, when it carried image markup. */
  setLastLanded(text: string | null): void {
    this.lastLanded = text === null ? null : { text };
  }

  clearLastLanded(): void {
    this.lastLanded = null;
  }

  landedScope(doc: string): { from: number; to: number } | undefined {
    if (!this.lastLanded) return undefined;
    const at = doc.indexOf(this.lastLanded.text);
    if (at === -1) return undefined;
    return { from: at, to: at + this.lastLanded.text.length };
  }

  reset(): void {
    this.invalidateNoteCache();
    this.lastLanded = null;
    this.taskQueryFlight?.clear();
  }
}

export function createNoteIOCache(): NoteIOCache {
  return new NoteIOCache();
}
