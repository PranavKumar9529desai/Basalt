/**
 * Asset leaf presentation contract (ADR-084): a format is only rendered when
 * the table says its surface is `in-app`, and every path that cannot render —
 * unsupported kind, unresolvable URL, failed media — offers the OS handoff
 * instead of a dead pane. This package has no RTL setup file, so cleanup is
 * explicit.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AssetViewer } from "./AssetViewer";

const URL = "asset://localhost/vault/_attachments/x";

describe("AssetViewer", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders PDFs in an iframe so Chromium's built-in viewer handles them", () => {
    const { container } = render(
      <AssetViewer url={`${URL}.pdf`} kind="pdf" name="paper.pdf" />,
    );
    const frame = container.querySelector("iframe");
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute("src")).toBe(`${URL}.pdf`);
    expect(frame?.getAttribute("title")).toBe("paper.pdf");
    // The viewer is an extension-host page; a sandboxed frame never loads it.
    expect(frame?.hasAttribute("sandbox")).toBe(false);
  });

  it("mounts an html widget in a scripts-only sandbox, never from url", () => {
    const { container } = render(
      <AssetViewer
        url={`${URL}.html`}
        kind="html"
        widgetUrl="widget://opaque-id/index.html"
        name="card.html"
      />,
    );
    const frame = container.querySelector("iframe");
    expect(frame?.getAttribute("src")).toBe("widget://opaque-id/index.html");
    // `allow-same-origin` is deliberately absent: the frame gets an opaque
    // origin, so it cannot reach the host or `asset://`.
    expect(frame?.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame?.getAttribute("title")).toBe("card.html");
    expect(container.innerHTML).not.toContain("asset://");
  });

  it("offers the OS handoff when the host could not mint a widget URL", () => {
    const onOpenSystem = vi.fn();
    const { container } = render(
      <AssetViewer
        url={`${URL}.html`}
        kind="html"
        widgetUrl={null}
        name="card.html"
        onOpenSystem={onOpenSystem}
      />,
    );

    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.queryByText(/no in-app preview/i)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /open in system/i }));
    expect(onOpenSystem).toHaveBeenCalledTimes(1);
  });

  it("renders images, audio and video with their own elements", () => {
    const image = render(
      <AssetViewer url={`${URL}.png`} kind="image" name="p.png" />,
    );
    expect(image.container.querySelector("img")).not.toBeNull();
    image.unmount();

    const audio = render(
      <AssetViewer url={`${URL}.mp3`} kind="audio" name="a.mp3" />,
    );
    expect(audio.container.querySelector("audio")).not.toBeNull();
    audio.unmount();

    const video = render(
      <AssetViewer url={`${URL}.webm`} kind="video" name="v.webm" />,
    );
    expect(video.container.querySelector("video")).not.toBeNull();
  });

  it("offers the OS handoff when the kind has no in-app renderer", () => {
    const onOpenSystem = vi.fn();
    render(
      <AssetViewer
        url={`${URL}.mp4`}
        kind="document"
        name="clip.mp4"
        onOpenSystem={onOpenSystem}
      />,
    );

    expect(screen.queryByText(/no in-app preview/i)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /open in system/i }));
    expect(onOpenSystem).toHaveBeenCalledTimes(1);
  });

  it("offers the OS handoff when an unresolvable URL leaves nothing to render", () => {
    const onOpenSystem = vi.fn();
    const { container } = render(
      <AssetViewer
        url={null}
        kind="image"
        name="missing.png"
        onOpenSystem={onOpenSystem}
      />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByText(/no in-app preview/i)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /open in system/i }));
    expect(onOpenSystem).toHaveBeenCalledTimes(1);
  });

  it("offers the OS handoff when the media element fails to load", () => {
    const onOpenSystem = vi.fn();
    const { container } = render(
      <AssetViewer
        url={`${URL}.png`}
        kind="image"
        name="broken.png"
        onOpenSystem={onOpenSystem}
      />,
    );

    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(screen.queryByText(/could not load/i)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /open in system/i }));
    expect(onOpenSystem).toHaveBeenCalledTimes(1);
  });
});
