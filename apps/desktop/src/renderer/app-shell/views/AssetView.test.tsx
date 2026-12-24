/**
 * `.html` asset leaf contract (ADR-104): a widget is mounted only from an
 * app-shell leaf, only through a host-minted `widget://` URL, and only inside a
 * `sandbox="allow-scripts"` frame. `asset://` is a privileged origin and must
 * never carry pasted markup — nothing on this path may produce one.
 *
 * App-shell tests have no RTL setup file, so cleanup is explicit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AssetView } from "./AssetView";
import { HtmlWidgetView } from "./HtmlWidgetView";

const mocks = vi.hoisted(() => ({
  resolveAsset: vi.fn((path: string) => `asset://localhost/vault/${path}`),
  openInSystem: vi.fn(),
  mintWidget: vi.fn(),
  prefetchNote: vi.fn(),
  openLightbox: vi.fn(),
}));

vi.mock("@workspace/views/react", () => ({
  useViewServices: () => ({
    resolveAsset: mocks.resolveAsset,
    openInSystem: mocks.openInSystem,
  }),
}));

vi.mock("@workspace/platform", () => ({
  mintWidget: mocks.mintWidget,
  createBrowserTransport: () => ({}),
  createEndpointTables: () => ({}),
}));

vi.mock("../../features/editor", () => ({
  useLightboxStore: (
    selector: (state: { openLightbox: typeof mocks.openLightbox }) => unknown,
  ) => selector({ openLightbox: mocks.openLightbox }),
  prefetchNote: mocks.prefetchNote,
}));

const TAB = { id: "tab-1", path: "widgets/card.html", title: "card" };

describe("AssetView routing", () => {
  beforeEach(() => {
    mocks.mintWidget.mockReset();
    mocks.resolveAsset.mockClear();
    mocks.prefetchNote.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("mounts an html tab as a sandboxed widget frame and never asks for asset://", async () => {
    mocks.mintWidget.mockResolvedValue("widget://opaque-id/index.html");
    const { container } = render(<AssetView tab={TAB} leafId="leaf-1" />);

    const frame = await waitFor(() => {
      const el = container.querySelector("iframe");
      expect(el).not.toBeNull();
      return el as HTMLIFrameElement;
    });

    expect(frame.getAttribute("src")).toBe("widget://opaque-id/index.html");
    expect(frame.getAttribute("src")?.startsWith("widget://")).toBe(true);
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    // The negative: resolveAsset can only mint asset:// URLs, so it must not run.
    expect(mocks.resolveAsset).not.toHaveBeenCalled();
    expect(container.innerHTML).not.toContain("asset://");
  });

  it("keeps every other kind on the asset:// path", () => {
    const { container } = render(
      <AssetView
        tab={{ id: "tab-2", path: "pics/photo.png", title: "photo" }}
        leafId="leaf-1"
      />,
    );

    const image = container.querySelector("img");
    expect(image?.getAttribute("src")).toBe("asset://localhost/vault/pics/photo.png");
    expect(container.querySelector("iframe")).toBeNull();
    expect(mocks.mintWidget).not.toHaveBeenCalled();
  });
});

describe("HtmlWidgetView chrome", () => {
  beforeEach(() => {
    mocks.mintWidget.mockReset();
    mocks.prefetchNote.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("does not mount a frame while the mint is still loading", async () => {
    mocks.mintWidget.mockReturnValue(new Promise(() => {}));
    const { container } = render(<HtmlWidgetView path="widgets/card.html" />);

    await screen.findByText("Loading widget…");
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("shows the unsupported presentation when the host refuses to mint", async () => {
    mocks.mintWidget.mockResolvedValue(null);
    const { container } = render(
      <HtmlWidgetView path="widgets/card.html" onOpenSystem={mocks.openInSystem} />,
    );

    await screen.findByText(/no in-app preview/i);
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.innerHTML).not.toContain("asset://");
    fireEvent.click(screen.getByRole("button", { name: /open in system/i }));
    expect(mocks.openInSystem).toHaveBeenCalledTimes(1);
  });

  it("marks the frame as sandboxed with no network", async () => {
    mocks.mintWidget.mockResolvedValue("widget://opaque-id/index.html");
    render(<HtmlWidgetView path="widgets/card.html" />);

    await screen.findByText("Sandboxed");
    expect(screen.getByText("No network")).not.toBeNull();
    expect(screen.getByText("HTML")).not.toBeNull();
  });

  it("renders the raw file as text, never as HTML", async () => {
    mocks.mintWidget.mockResolvedValue("widget://opaque-id/index.html");
    const raw = `<img src=x onerror="alert(1)"><script>alert(2)</script>`;
    mocks.prefetchNote.mockResolvedValue(raw);
    const { container } = render(<HtmlWidgetView path="widgets/card.html" />);

    fireEvent.click(await screen.findByRole("button", { name: "Source" }));

    const pre = await waitFor(() => {
      const el = container.querySelector("pre");
      expect(el).not.toBeNull();
      return el as HTMLPreElement;
    });
    expect(pre.textContent).toBe(raw);
    expect(pre.querySelector("img")).toBeNull();
    expect(pre.querySelector("script")).toBeNull();
    expect(mocks.prefetchNote).toHaveBeenCalledWith(
      "widgets/card.html",
      expect.anything(),
    );
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("reloads by remounting the frame under a new key", async () => {
    mocks.mintWidget.mockResolvedValue("widget://opaque-id/index.html");
    const { container } = render(<HtmlWidgetView path="widgets/card.html" />);

    const first = await waitFor(() => {
      const el = container.querySelector("iframe");
      expect(el).not.toBeNull();
      return el as HTMLIFrameElement;
    });

    fireEvent.click(screen.getByRole("button", { name: "Reload" }));

    const second = await waitFor(() => {
      const el = container.querySelector("iframe");
      expect(el).not.toBe(first);
      return el as HTMLIFrameElement;
    });
    expect(second.getAttribute("src")).toBe("widget://opaque-id/index.html");
  });

  it("never traps focus in the frame: Escape returns it to the chrome", async () => {
    mocks.mintWidget.mockResolvedValue("widget://opaque-id/index.html");
    const { container } = render(<HtmlWidgetView path="widgets/card.html" />);

    const frame = await waitFor(() => {
      const el = container.querySelector("iframe");
      expect(el).not.toBeNull();
      return el as HTMLIFrameElement;
    });

    frame.focus();
    expect(document.activeElement).toBe(frame);
    // Not a focus trap: Tab still walks out (no negative tabindex, no handler).
    expect(frame.getAttribute("tabindex")).toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Source" }),
    );
  });
});
