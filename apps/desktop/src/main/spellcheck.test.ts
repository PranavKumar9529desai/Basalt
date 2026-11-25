import { describe, expect, it, vi } from "vitest";
import {
  applySessionSpellcheckLanguages,
  resolveSpellcheckLanguages,
  type SpellcheckSessionLike,
} from "./spellcheck";

describe("resolveSpellcheckLanguages", () => {
  const available = ["en-US", "en-GB", "de-DE", "fr-FR"];

  it("filters requested languages against available languages", () => {
    expect(
      resolveSpellcheckLanguages(["en-gb", "xx-YY", "fr-FR"], available, "en-US"),
    ).toEqual(["en-GB", "fr-FR"]);
  });

  it("falls back to OS locale (exact or base-language prefix) when requested is empty", () => {
    expect(resolveSpellcheckLanguages([], available, "de-DE")).toEqual([
      "de-DE",
    ]);
    expect(resolveSpellcheckLanguages([], available, "fr")).toEqual(["fr-FR"]);
  });

  it("falls back to en-US or first available when locale is unavailable", () => {
    expect(resolveSpellcheckLanguages([], available, "ja-JP")).toEqual([
      "en-US",
    ]);
    expect(resolveSpellcheckLanguages([], ["es-ES", "it-IT"], "ja-JP")).toEqual(
      ["es-ES"],
    );
  });
});

describe("applySessionSpellcheckLanguages", () => {
  function makeSession(initial: string[] = []): SpellcheckSessionLike {
    let active = initial;
    return {
      availableSpellCheckerLanguages: ["en-US", "en-GB", "de-DE"],
      getSpellCheckerLanguages: () => active,
      setSpellCheckerLanguages: vi.fn((langs: string[]) => {
        active = langs;
      }),
      addWordToSpellCheckerDictionary: vi.fn(() => true),
    };
  }

  it("applies resolved languages on Linux and Windows", () => {
    const linuxSession = makeSession();
    expect(
      applySessionSpellcheckLanguages(linuxSession, "linux", ["de-DE"], "en-US"),
    ).toEqual(["de-DE"]);
    expect(linuxSession.setSpellCheckerLanguages).toHaveBeenCalledWith([
      "de-DE",
    ]);

    const winSession = makeSession();
    expect(
      applySessionSpellcheckLanguages(winSession, "win32", [], "en-GB"),
    ).toEqual(["en-GB"]);
    expect(winSession.setSpellCheckerLanguages).toHaveBeenCalledWith(["en-GB"]);
  });

  it("skips setSpellCheckerLanguages on macOS (darwin)", () => {
    const macSession = makeSession(["en-US"]);
    expect(
      applySessionSpellcheckLanguages(macSession, "darwin", ["de-DE"], "en-US"),
    ).toEqual(["en-US"]);
    expect(macSession.setSpellCheckerLanguages).not.toHaveBeenCalled();
  });
});
