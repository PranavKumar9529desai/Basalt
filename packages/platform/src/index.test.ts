import { describe, expect, it } from "vitest";

import { convertFileSrc } from "./index";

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
