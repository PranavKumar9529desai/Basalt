// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountAssetView } from "./AssetView.native";

vi.mock("@workspace/platform", () => ({
  mintWidget: vi.fn(async () => null),
  createBrowserTransport: () => ({}),
  createEndpointTables: () => ({}),
}));

describe("native AssetView", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders image lightbox, pdf frame, audio/video, and fallbacks", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const lightboxOpens: unknown[] = [];
    const openedInSystem: string[] = [];
    const handle = mountAssetView(container, {
      path: "pics/photo.png",
      resolveAssetUrl: (path) => `asset://localhost/vault/${path}`,
      openInSystem: (path) => openedInSystem.push(path),
      openLightbox: (items, index) => lightboxOpens.push([items, index]),
    });

    const imageButton = container.querySelector<HTMLButtonElement>(
      "button[aria-label='Open image in fullscreen']",
    );
    expect(imageButton?.querySelector("img")?.getAttribute("src")).toBe(
      "asset://localhost/vault/pics/photo.png",
    );
    imageButton!.click();
    expect(lightboxOpens).toEqual([
      [
        [
          {
            url: "asset://localhost/vault/pics/photo.png",
            target: "pics/photo.png",
            title: "photo.png",
          },
        ],
        0,
      ],
    ]);

    handle.update({ path: "docs/paper.pdf" });
    const frame = container.querySelector("iframe");
    expect(frame?.getAttribute("src")).toBe("asset://localhost/vault/docs/paper.pdf");
    expect(frame?.hasAttribute("sandbox")).toBe(false);

    handle.update({ path: "audio/clip.mp3" });
    expect(container.querySelector("audio")?.getAttribute("src")).toContain(
      "audio/clip.mp3",
    );
    handle.update({ path: "video/clip.webm" });
    expect(container.querySelector("video")?.getAttribute("src")).toContain(
      "video/clip.webm",
    );

    handle.update({ path: "docs/unknown.bin" });
    expect(container.textContent).toContain("No in-app preview for unknown.bin");
    const openButton = Array.from(
      container.querySelectorAll<HTMLButtonElement>("button"),
    ).find((button) => button.textContent?.includes("Open in system app"));
    openButton!.click();
    expect(openedInSystem).toEqual(["docs/unknown.bin"]);

    handle.update({ path: "pics/broken.png" });
    container
      .querySelector("img")!
      .dispatchEvent(new Event("error"));
    expect(container.textContent).toContain("Could not load broken.png");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("does not resolve an asset URL for html and delegates to the widget host", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let resolved = 0;
    const handle = mountAssetView(container, {
      path: "widgets/card.html",
      resolveAssetUrl: () => {
        resolved += 1;
        return "asset://should-not-run";
      },
    });
    expect(resolved).toBe(0);
    expect(container.innerHTML).not.toContain("asset://should-not-run");
    handle.destroy();
  });

  it("pauses active video and audio elements on onHide", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountAssetView(container, {
      path: "clips/demo.mp4",
      resolveAssetUrl: () => "asset://localhost/clips/demo.mp4",
    });
    const video = container.querySelector("video")!;
    expect(video).toBeTruthy();
    const pauseSpy = vi.spyOn(video, "pause").mockImplementation(() => {});
    Object.defineProperty(video, "paused", { get: () => false, configurable: true });
    handle.onHide();
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    pauseSpy.mockRestore();
    handle.destroy();
  });
});
