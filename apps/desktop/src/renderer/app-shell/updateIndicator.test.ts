// @vitest-environment jsdom
import { EventBus } from "@workspace/app-api";
import {
  createEndpointTables,
  type AppUpdateSnapshot,
  type EndpointTables,
} from "@workspace/platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_DEFAULTS } from "../../../../../packages/platform/src/generated/settings-schema.generated";
import { SettingsClient } from "../shared/app/SettingsClient";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { UpdateController } from "./updateController";
import {
  formatRelativeReleaseDate,
  formatVersion,
  isPlaceholderReleaseNotes,
  mountUpdateIndicator,
  normalizeReleaseNotesText,
  type UpdateIndicatorHandle,
} from "./updateIndicator";

const FIXED_NOW = Date.parse("2026-12-28T00:00:00.000Z");
const HOVER_OPEN_MS = 130;

function makeSnapshot(
  overrides: Partial<AppUpdateSnapshot> = {},
): AppUpdateSnapshot {
  return {
    status: "idle",
    currentVersion: "1.0.0",
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    releaseUrl: null,
    progress: null,
    error: null,
    autoCheckUpdates: true,
    canAutoInstall: true,
    supported: true,
    ...overrides,
  };
}

interface IndicatorHarness {
  transport: FakeTransport;
  endpoints: EndpointTables;
  controller: UpdateController;
  indicator: UpdateIndicatorHandle;
  emit(snapshot: AppUpdateSnapshot): void;
  cleanup(): void;
}

const cleanups: Array<() => void> = [];

async function mountIndicator(
  initial: AppUpdateSnapshot,
  options: { now?: () => number } = {},
): Promise<IndicatorHarness> {
  const transport = createFakeTransport();
  const endpoints = createEndpointTables(transport);
  const events = new EventBus();
  const settings = new SettingsClient(
    transport,
    events,
    {},
    SETTINGS_DEFAULTS as Record<string, unknown>,
  );
  transport.setResult("host_update_get_state", initial);
  transport.setResult("host_update_set_auto_check", initial);
  transport.setResult("host_update_check", initial);
  const controller = new UpdateController({
    endpoints,
    settings,
    listen: transport.listen,
  });
  await controller.start();
  const indicator = mountUpdateIndicator({
    controller,
    endpoints,
    now: options.now ?? (() => FIXED_NOW),
  });
  document.body.appendChild(indicator.element);
  const cleanup = () => {
    indicator.destroy();
    controller.dispose();
    document.body.innerHTML = "";
  };
  cleanups.push(cleanup);
  return {
    transport,
    endpoints,
    controller,
    indicator,
    emit(snapshot) {
      transport.emit("app://update-state", snapshot);
    },
    cleanup,
  };
}

function cardElement(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>("[data-basalt-update-card]");
}

function primaryButton(): HTMLButtonElement | null {
  return document.body.querySelector<HTMLButtonElement>(
    "[data-basalt-update-primary]",
  );
}

async function openCardViaClick(button: HTMLElement): Promise<HTMLElement> {
  button.click();
  await Promise.resolve();
  const card = cardElement();
  expect(card).not.toBeNull();
  return card!;
}

describe("UpdateIndicator", () => {
  beforeEach(() => {
    vi.useRealTimers();
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {};
    }
  });

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    vi.useRealTimers();
  });

  it("stays hidden while idle and renders available, downloading, and downloaded ribbon states", async () => {
    const harness = await mountIndicator(makeSnapshot());
    const button = harness.indicator.element;
    const ring = button.querySelector<HTMLElement>(
      "[data-basalt-update-ring]",
    )!;
    const dot = button.querySelector<HTMLElement>("[data-basalt-update-dot]")!;

    expect(button.hidden).toBe(true);
    expect(button.dataset.updateState).toBe("idle");

    harness.emit(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        releaseUrl:
          "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
      }),
    );
    expect(button.hidden).toBe(false);
    expect(button.dataset.updateState).toBe("available");
    expect(button.getAttribute("aria-label")).toContain("2.0.0");
    expect(dot.style.display).toBe("");
    expect(ring.style.display).toBe("none");
    const icon = button.querySelector("[data-basalt-update-glyph]");
    expect(icon).not.toBeNull();

    const fullOffset = Number(
      ring
        .querySelector("[data-basalt-update-ring-progress]")
        ?.getAttribute("stroke-dashoffset"),
    );
    harness.emit(
      makeSnapshot({
        status: "downloading",
        availableVersion: "2.0.0",
        progress: 37,
      }),
    );
    expect(button.dataset.updateState).toBe("downloading");
    expect(ring.style.display).toBe("");
    expect(dot.style.display).toBe("none");
    expect(button.getAttribute("aria-label")).toContain("37%");
    const progressOffset = Number(
      ring
        .querySelector("[data-basalt-update-ring-progress]")
        ?.getAttribute("stroke-dashoffset"),
    );
    expect(progressOffset).toBeLessThan(fullOffset);

    harness.emit(
      makeSnapshot({
        status: "downloaded",
        availableVersion: "2.0.0",
        progress: 100,
      }),
    );
    expect(button.dataset.updateState).toBe("downloaded");
    expect(button.classList.contains("is-ready")).toBe(true);
    expect(ring.style.display).toBe("none");

    const card = await openCardViaClick(button);
    expect(card).not.toBeNull();
    harness.emit(makeSnapshot({ status: "checking" }));
    await Promise.resolve();
    expect(button.hidden).toBe(true);
    expect(cardElement()).toBeNull();
  });

  it("opens on hover intent with a pointer bridge, pins on click, toggles, and closes on Escape", async () => {
    const harness = await mountIndicator(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        releaseUrl:
          "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
      }),
    );
    const button = harness.indicator.element;
    vi.useFakeTimers();

    button.dispatchEvent(new Event("pointerenter"));
    expect(cardElement()).toBeNull();
    vi.advanceTimersByTime(100);
    expect(cardElement()).toBeNull();
    vi.advanceTimersByTime(30);
    expect(cardElement()).not.toBeNull();
    const bridge = document.body.querySelector<HTMLElement>(
      "[data-basalt-update-bridge]",
    );
    expect(bridge).not.toBeNull();

    button.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(120);
    expect(cardElement()).not.toBeNull();
    bridge!.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(500);
    expect(cardElement()).not.toBeNull();

    bridge!.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(240);
    expect(cardElement()).toBeNull();
    expect(
      document.body.querySelector("[data-basalt-update-bridge]"),
    ).toBeNull();

    button.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(HOVER_OPEN_MS);
    expect(cardElement()).not.toBeNull();
    button.click();
    await Promise.resolve();
    button.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(500);
    expect(cardElement()).not.toBeNull();

    button.click();
    await Promise.resolve();
    expect(cardElement()).toBeNull();

    button.click();
    await Promise.resolve();
    expect(cardElement()).not.toBeNull();
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await Promise.resolve();
    expect(cardElement()).toBeNull();
  });

  it("renders sanitized release notes as literal text and collapses placeholder notes", async () => {
    const releaseUrl =
      "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0";
    const notes = [
      "## Highlights",
      "- Added <img src=x onerror=alert(1)> support",
      "- Fixed **bold** issue",
      "<script>globalThis.__xss = 1</script>",
    ].join("\n");
    const harness = await mountIndicator(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        releaseDate: "2026-12-25T00:00:00.000Z",
        releaseNotes: notes,
        releaseUrl,
      }),
    );
    const card = await openCardViaClick(harness.indicator.element);

    expect(
      card.querySelector("[data-basalt-update-version]")?.textContent,
    ).toContain("v2.0.0");
    expect(card.querySelector("[data-basalt-update-date]")?.textContent).toBe(
      "3 days ago",
    );
    const notesSection = card.querySelector<HTMLElement>(
      "[data-basalt-update-notes]",
    );
    expect(notesSection).not.toBeNull();
    expect(notesSection!.querySelector("img")).toBeNull();
    expect(notesSection!.querySelector("script")).toBeNull();
    expect(notesSection!.textContent).toContain("Added support");
    expect(notesSection!.textContent).toContain("Fixed **bold** issue");
    expect(notesSection!.textContent).not.toContain("<img");
    expect(notesSection!.textContent).not.toContain("<script");
    expect(notesSection!.textContent).not.toContain("__xss");
    expect((globalThis as { __xss?: unknown }).__xss).toBeUndefined();
    const notesBody = notesSection!.querySelector<HTMLElement>(
      "[data-basalt-update-notes-body]",
    );
    expect(notesBody?.querySelector("h4")?.textContent).toBe("Highlights");
    expect(notesBody!.querySelectorAll("li").length).toBeGreaterThanOrEqual(
      2,
    );

    const link = card.querySelector<HTMLAnchorElement>(
      "[data-basalt-update-github-link]",
    );
    expect(link).not.toBeNull();
    expect(link!.textContent).toBe("View on GitHub");
    expect(link!.href).toBe(releaseUrl);
    link!.click();
    expect(
      harness.transport.callsTo("host_open_url").at(-1)?.args,
    ).toEqual({ url: releaseUrl });

    harness.emit(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        releaseDate: "2026-12-25T00:00:00.000Z",
        releaseNotes: "No release notes",
        releaseUrl,
      }),
    );
    await Promise.resolve();
    expect(
      document.body.querySelector("[data-basalt-update-notes]"),
    ).toBeNull();
    expect(
      document.body.querySelector("[data-basalt-update-github-link]"),
    ).not.toBeNull();
    expect(primaryButton()?.textContent).toBe("Download update");
  });

  it("runs the explicit primary CTA across available, downloading, and downloaded states", async () => {
    const harness = await mountIndicator(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        releaseUrl:
          "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
      }),
    );
    const button = harness.indicator.element;
    await openCardViaClick(button);
    expect(primaryButton()?.textContent).toBe("Download update");

    harness.transport.setResult(
      "host_update_download",
      makeSnapshot({
        status: "downloading",
        availableVersion: "2.0.0",
        progress: 30,
      }),
    );
    primaryButton()!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(harness.controller.getState().status).toBe("downloading");
    expect(
      document.body.querySelector('[role="progressbar"]'),
    ).not.toBeNull();
    expect(
      document.body.querySelector("[data-basalt-update-percent]")?.textContent,
    ).toBe("30%");
    expect(primaryButton()?.hidden).toBe(true);

    harness.emit(
      makeSnapshot({
        status: "downloaded",
        availableVersion: "2.0.0",
        progress: 100,
      }),
    );
    await Promise.resolve();
    expect(primaryButton()?.hidden).toBe(false);
    expect(primaryButton()?.textContent).toBe("Restart to update");

    harness.transport.setResult("host_update_install", makeSnapshot({ status: "downloaded" }));
    primaryButton()!.click();
    await Promise.resolve();
    expect(harness.transport.callsTo("host_update_download")).toHaveLength(1);
    expect(harness.transport.callsTo("host_update_install")).toHaveLength(1);
  });

  it("shows Download release on unsigned macOS and opens the release via the host", async () => {
    const harness = await mountIndicator(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        canAutoInstall: false,
        releaseUrl:
          "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
      }),
    );
    await openCardViaClick(harness.indicator.element);
    const primary = primaryButton()!;
    expect(primary.textContent).toBe("Download release");
    harness.transport.setResult(
      "host_update_install",
      makeSnapshot({ status: "available", availableVersion: "2.0.0", canAutoInstall: false }),
    );
    primary.click();
    await Promise.resolve();
    expect(harness.transport.callsTo("host_update_install")).toHaveLength(1);
    expect(harness.transport.callsTo("host_update_download")).toHaveLength(0);
  });

  it("exposes pure formatting helpers for versions, dates, and placeholder notes", () => {
    expect(formatVersion("2.0.0")).toBe("v2.0.0");
    expect(formatVersion("v2.0.0")).toBe("v2.0.0");
    expect(formatRelativeReleaseDate("2026-12-25T00:00:00.000Z", FIXED_NOW)).toBe(
      "3 days ago",
    );
    expect(formatRelativeReleaseDate("not-a-date", FIXED_NOW)).toBeNull();
    expect(isPlaceholderReleaseNotes("")).toBe(true);
    expect(isPlaceholderReleaseNotes("  TBD ")).toBe(true);
    expect(isPlaceholderReleaseNotes("<p>No release notes</p>")).toBe(true);
    expect(isPlaceholderReleaseNotes("## Notes\n- Added a feature")).toBe(false);
  });

  it("strips GitHub HTML release bodies into readable text without raw tags", async () => {
    const html = [
      "<h2>What's Changed</h2>",
      "<ul>",
      '<li>Added <a href="https://example.com">faster sync</a></li>',
      "<li>Fixed <strong>crash &amp; hang</strong><br>on startup</li>",
      "</ul>",
      "<p>Thanks&nbsp;for updating!</p>",
      "<script>globalThis.__xss = 1</script>",
    ].join("\n");
    const normalized = normalizeReleaseNotesText(html);
    expect(normalized).toContain("## What's Changed");
    expect(normalized).toContain("- Added faster sync");
    expect(normalized).toContain("- Fixed crash & hang");
    expect(normalized).toContain("on startup");
    expect(normalized).toContain("Thanks for updating!");
    expect(normalized).not.toContain("<");
    expect(normalized).not.toContain("__xss");

    const harness = await mountIndicator(
      makeSnapshot({
        status: "available",
        availableVersion: "2.0.0",
        releaseNotes: html,
        releaseUrl:
          "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
      }),
    );
    const card = await openCardViaClick(harness.indicator.element);
    const notesSection = card.querySelector<HTMLElement>(
      "[data-basalt-update-notes]",
    )!;
    expect(notesSection.textContent).toContain("What's Changed");
    expect(notesSection.textContent).toContain("Added faster sync");
    expect(notesSection.textContent).not.toContain("<a ");
    expect(notesSection.textContent).not.toContain("<script");
    expect(notesSection.querySelectorAll("li")).toHaveLength(2);
    expect(notesSection.querySelector("a")).toBeNull();
  });

  it("disposes DOM event listeners on destroy", async () => {
    const removeSpy = vi.spyOn(EventTarget.prototype, "removeEventListener");
    try {
      const harness = await mountIndicator(
        makeSnapshot({
          status: "available",
          availableVersion: "2.0.0",
          releaseUrl:
            "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.0.0",
        }),
      );
      await openCardViaClick(harness.indicator.element);
      removeSpy.mockClear();
      harness.indicator.destroy();
      const removedTypes = removeSpy.mock.calls.map((call) => call[0]);
      expect(removedTypes).toEqual(
        expect.arrayContaining([
          "pointerenter",
          "pointerleave",
          "keydown",
          "click",
        ]),
      );
    } finally {
      removeSpy.mockRestore();
    }
  });
});
