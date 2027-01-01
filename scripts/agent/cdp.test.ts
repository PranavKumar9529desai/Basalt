import { describe, expect, it } from "vitest";
import { ConsoleRing, parseConsoleEvent } from "./cdp";

describe("agent console/exception ring buffer", () => {
  it("captures exceptions, console.error and Log entries while ignoring console.log", () => {
    const ring = new ConsoleRing(10);
    ring.record("Runtime.exceptionThrown", {
      exceptionDetails: {
        text: "Uncaught",
        exception: { description: "TypeError: boom" },
        url: "app://index.html",
        lineNumber: 4,
      },
    });
    ring.record("Runtime.consoleAPICalled", {
      type: "error",
      args: [{ type: "string", value: "console boom" }],
    });
    ring.record("Runtime.consoleAPICalled", {
      type: "log",
      args: [{ type: "string", value: "not captured" }],
    });
    ring.record("Log.entryAdded", {
      entry: { level: "error", text: "network fail", url: "http://x", lineNumber: 1 },
    });
    ring.record("Log.entryAdded", {
      entry: { level: "warning", text: "warn only" },
    });

    const tail = ring.tail(10);
    expect(tail).toHaveLength(4);
    expect(tail[0]).toMatchObject({
      kind: "exception",
      text: "TypeError: boom",
      url: "app://index.html",
      lineNumber: 4,
    });
    expect(tail[1]).toMatchObject({
      kind: "console-error",
      level: "error",
      text: "console boom",
    });
    expect(tail[2]).toMatchObject({
      kind: "log",
      level: "error",
      text: "network fail",
    });
    expect(tail[3]).toMatchObject({
      kind: "log",
      level: "warning",
      text: "warn only",
    });
    expect(ring.tail(1)).toHaveLength(1);
    expect(ring.tail(0)).toEqual([]);
    ring.clear();
    expect(ring.tail()).toEqual([]);
  });

  it("bounds memory to the ring limit", () => {
    const ring = new ConsoleRing(2);
    for (let i = 0; i < 5; i += 1) {
      ring.record("Runtime.consoleAPICalled", {
        type: "error",
        args: [{ type: "string", value: `error ${i}` }],
      });
    }
    expect(ring.tail(10).map((event) => event.text)).toEqual(["error 3", "error 4"]);
  });

  it("ignores unrelated methods", () => {
    expect(parseConsoleEvent("Runtime.consoleAPICalled", { type: "warning" })).toBeNull();
    expect(parseConsoleEvent("Network.requestWillBeSent", {})).toBeNull();
  });
});
