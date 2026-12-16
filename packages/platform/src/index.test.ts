import { describe, expect, it } from "vitest";

import { createDirectTransport } from "./directTransport";
import { createEndpointTables } from "./generated/host-commands";
import { convertFileSrc, trashPaths } from "./index";

describe("convertFileSrc", () => {
  it("puts the path after the localhost authority sentinel", () => {
    expect(convertFileSrc("/home/user/vault/note.png")).toBe(
      "asset://localhost//home/user/vault/note.png",
    );
  });

  it("encodes spaces, hashes and question marks per segment", () => {
    expect(convertFileSrc("/vault/IBM MainFrame/a#b?.png")).toBe(
      "asset://localhost//vault/IBM%20MainFrame/a%23b%3F.png",
    );
  });

  it("keeps Windows drive colons readable", () => {
    expect(convertFileSrc("C:/Users/alice/vault/a b.png")).toBe(
      "asset://localhost/C:/Users/alice/vault/a%20b.png",
    );
  });
});

describe("trashPaths", () => {
  it("dispatches host_trash_paths and unwraps success", async () => {
    const calls: Array<[string, unknown]> = [];
    const transport = createDirectTransport({
      host: {
        request: async (endpoint, args) => {
          calls.push([endpoint, args]);
          return { success: true };
        },
      },
    });
    const endpoints = createEndpointTables(transport);

    await expect(trashPaths(endpoints, ["a.md", "folder"])).resolves.toEqual({
      success: true,
    });
    expect(calls).toEqual([
      ["host_trash_paths", { paths: ["a.md", "folder"] }],
    ]);
  });
});
