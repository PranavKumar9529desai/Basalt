import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ZoomIndicatorPill } from "../components/ZoomIndicatorPill";
import { AppearanceEffects } from "./appearance-effects";
import { attachEditorWheelZoom } from "./editorWheelZoom";
import { useSettingsStore } from "./settings-data";
import { resetZoomIndicatorForTest, showZoomIndicator } from "../store";
import { installViewServices, type ViewServices } from "@workspace/views";

const FONT_KEYS = [
  "--sat-font-sans",
  "--sat-font-prose",
  "--sat-font-mono",
  "--sat-editor-font-size",
  "--sat-editor-line-height",
];
const originalValues = useSettingsStore.getState().values;

function setFontValues(values: Record<string, string>) {
  useSettingsStore.setState((state) => ({
    values: { ...state.values, ...values },
  }));
}

describe("AppearanceEffects font roles", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: {
        queries: { set_setting: vi.fn(async () => ({ ok: true, value: undefined })) },
      },
    } as unknown as ViewServices);
  });

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
    for (const property of FONT_KEYS) {
      document.documentElement.style.removeProperty(property);
    }
  });

  it("applies and clears each font override independently", () => {
    setFontValues({
      fontFamily: "",
      textFontFamily: "",
      monospaceFontFamily: "",
    });
    const { unmount } = render(<AppearanceEffects />);
    const style = document.documentElement.style;

    act(() => setFontValues({ fontFamily: "Interface Family" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("");

    act(() => setFontValues({ textFontFamily: "Text Family" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("Text Family");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("");

    act(() => setFontValues({ monospaceFontFamily: "Mono Family" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("Text Family");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("Mono Family");

    act(() => setFontValues({ textFontFamily: "" }));
    expect(style.getPropertyValue("--sat-font-sans")).toBe("Interface Family");
    expect(style.getPropertyValue("--sat-font-prose")).toBe("");
    expect(style.getPropertyValue("--sat-font-mono")).toBe("Mono Family");

    unmount();
  });

  it("maps writingVoice presets to prose font/leading and yields to custom textFontFamily", () => {
    setFontValues({
      writingVoice: "modern",
      textFontFamily: "",
    });
    const { unmount } = render(<AppearanceEffects />);
    const style = document.documentElement.style;

    expect(style.getPropertyValue("--sat-font-prose")).toBe("");
    expect(style.getPropertyValue("--sat-editor-line-height")).toBe("");

    act(() => setFontValues({ writingVoice: "editorial" }));
    expect(style.getPropertyValue("--sat-font-prose")).toBe("var(--sat-font-serif)");
    expect(style.getPropertyValue("--sat-editor-line-height")).toBe("1.72");

    act(() => setFontValues({ writingVoice: "drafting" }));
    expect(style.getPropertyValue("--sat-font-prose")).toBe("var(--sat-font-mono)");
    expect(style.getPropertyValue("--sat-editor-line-height")).toBe("1.68");

    act(() => setFontValues({ textFontFamily: "Custom Prose" }));
    expect(style.getPropertyValue("--sat-font-prose")).toBe("Custom Prose");
    expect(style.getPropertyValue("--sat-editor-line-height")).toBe("");

    unmount();
  });
});

describe("AppearanceEffects zoom and editor font size", () => {
  beforeEach(() => {
    resetZoomIndicatorForTest();
  });

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
    for (const property of FONT_KEYS) {
      document.documentElement.style.removeProperty(property);
    }
    delete (window as { basalt?: unknown }).basalt;
    resetZoomIndicatorForTest();
    vi.useRealTimers();
  });

  it("calls window.basalt.setZoomFactor and updates --sat-editor-font-size", () => {
    const setZoomFactor = vi.fn();
    (window as { basalt?: { setZoomFactor: (f: number) => void } }).basalt = {
      setZoomFactor,
    };

    const { unmount } = render(<AppearanceEffects />);
    expect(setZoomFactor).toHaveBeenCalledWith(1);
    expect(
      document.documentElement.style.getPropertyValue("--sat-editor-font-size"),
    ).toBe("16px");

    act(() => {
      useSettingsStore.setState((state) => ({
        values: { ...state.values, zoomLevel: 120, editorFontSize: 20 },
      }));
    });
    expect(setZoomFactor).toHaveBeenLastCalledWith(1.2);
    expect(
      document.documentElement.style.getPropertyValue("--sat-editor-font-size"),
    ).toBe("20px");

    unmount();
  });

  it("adjusts editorFontSize only on Ctrl+Wheel inside .cm-editor", () => {
    const host = document.createElement("div");
    const editor = document.createElement("div");
    editor.className = "cm-editor";
    const outside = document.createElement("div");
    host.append(editor, outside);
    document.body.appendChild(host);

    const detach = attachEditorWheelZoom(window);

    // Outside .cm-editor: ignored, does not preventDefault or change setting
    const outsideEvent = new WheelEvent("wheel", {
      deltaY: -100,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    outside.dispatchEvent(outsideEvent);
    expect(outsideEvent.defaultPrevented).toBe(false);
    expect(useSettingsStore.getState().values.editorFontSize).toBe(16);

    // Inside .cm-editor without Ctrl/Meta: ignored
    const plainWheel = new WheelEvent("wheel", {
      deltaY: -100,
      bubbles: true,
      cancelable: true,
    });
    editor.dispatchEvent(plainWheel);
    expect(plainWheel.defaultPrevented).toBe(false);
    expect(useSettingsStore.getState().values.editorFontSize).toBe(16);

    // Inside .cm-editor with Ctrl + wheel up: zooms in by 1px
    const zoomInEvent = new WheelEvent("wheel", {
      deltaY: -100,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    editor.dispatchEvent(zoomInEvent);
    expect(zoomInEvent.defaultPrevented).toBe(true);
    expect(useSettingsStore.getState().values.editorFontSize).toBe(17);

    // Inside .cm-editor with Ctrl + wheel down: zooms out by 1px
    const zoomOutEvent = new WheelEvent("wheel", {
      deltaY: 100,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    editor.dispatchEvent(zoomOutEvent);
    expect(zoomOutEvent.defaultPrevented).toBe(true);
    expect(useSettingsStore.getState().values.editorFontSize).toBe(16);

    detach();
    host.remove();
  });

  it("shows ZoomIndicatorPill and auto-hides after 1200ms", () => {
    vi.useFakeTimers();
    render(<ZoomIndicatorPill />);
    expect(screen.queryByTestId("zoom-indicator-pill")).toBeNull();

    act(() => showZoomIndicator("120%"));
    expect(screen.getByTestId("zoom-indicator-pill").textContent).toBe("120%");

    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("zoom-indicator-pill")).toBeTruthy();

    // Consecutive step resets timer
    act(() => showZoomIndicator("130%"));
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("zoom-indicator-pill").textContent).toBe("130%");

    act(() => vi.advanceTimersByTime(250));
    expect(screen.queryByTestId("zoom-indicator-pill")).toBeNull();
  });
});
