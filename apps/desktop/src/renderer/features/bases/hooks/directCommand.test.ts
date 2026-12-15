import { describe, expect, it } from "vitest";
import type { DirectPortLike } from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import {
  attachDirectPort,
  DirectCommandError,
  sendDirectCommand,
} from "./directCommand";

class FakeSurface implements DirectCoreSurface {
  readonly coded: Array<[string, Record<string, unknown>]> = [];

  async invokeCoded(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    this.coded.push([command, args]);
    if (command === "save_note") {
      return {
        ok: false,
        error: { code: "conflict", message: "note changed on disk" },
      };
    }
    if (command === "open_note") {
      return { ok: true, value: "# Hello\n" };
    }
    return { ok: true, value: { command, args } };
  }

  async invokeBinary(): Promise<Uint8Array> {
    return new Uint8Array();
  }

  async invokeBytesCoded(): Promise<unknown> {
    return { ok: true, value: null };
  }
}

class LoopbackPort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(private readonly surface: FakeSurface) {}

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, this.surface).then((reply) =>
      this.onmessage?.({ data: reply }),
    );
  }

  start(): void {}
}

describe("bases directCommand", () => {
  it("resolves a typed query result over the direct port", async () => {
    const surface = new FakeSurface();
    attachDirectPort(new LoopbackPort(surface));

    const content = await sendDirectCommand<string>("open_note", {
      path: "notes/a.md",
    });

    expect(content).toBe("# Hello\n");
    expect(surface.coded).toEqual([["open_note", { path: "notes/a.md" }]]);
  });

  it("surfaces a coded core failure as DirectCommandError", async () => {
    const surface = new FakeSurface();
    attachDirectPort(new LoopbackPort(surface));

    const failure = await sendDirectCommand("save_note", {
      path: "notes/a.md",
      content: "draft",
    }).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(DirectCommandError);
    const coded = failure as DirectCommandError;
    expect(coded.code).toBe("conflict");
    expect(coded.endpoint).toBe("save_note");
    expect(coded.message).toBe("conflict (save_note): note changed on disk");
    expect(surface.coded).toEqual([
      ["save_note", { path: "notes/a.md", content: "draft" }],
    ]);
  });

  it("rejects an unknown command by code without reaching the port", async () => {
    const surface = new FakeSurface();
    attachDirectPort(new LoopbackPort(surface));

    const failure = await sendDirectCommand("not_a_real_command", {}).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(DirectCommandError);
    expect((failure as DirectCommandError).code).toBe("unknown_command");
    expect(surface.coded).toEqual([]);
  });
});
