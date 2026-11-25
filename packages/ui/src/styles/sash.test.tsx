/** Sash styling contract: line thickness, state contrast and RTL geometry. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResizeHandle } from "../components/dock/ResizeHandle";
import { SASH_HIT_TARGET_PX } from "../lib/sashInteraction";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(here, "sash.css"), "utf8");
const globals = readFileSync(path.join(here, "globals.css"), "utf8");
const component = JSON.parse(
  readFileSync(path.join(here, "../../../theme/tokens/component.json"), "utf8"),
) as { sash: Record<string, string>; chrome: Record<string, string> };

const rootBlock = globals.split("}", 1)[0];

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  const [r, g, b] = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return (r ?? 0) * 0.2126 + (g ?? 0) * 0.7152 + (b ?? 0) * 0.0722;
}

function themeBlock(name: string): string {
  return globals.split(`[data-theme="${name}"]`, 2)[1]?.split("}", 1)[0] ?? "";
}

describe("sash thickness tokens", () => {
  it("keeps the painted line and the grab area as separate tokens inside the hit target", () => {
    expect(rootBlock).toContain("--sat-sash-line-width: 1px;");
    expect(rootBlock).toContain("--sat-sash-grab-width: 3px;");
    expect(component.sash.lineWidth).toBe("1px");
    expect(component.sash.grabWidth).toBe("3px");
    expect(SASH_HIT_TARGET_PX).toBeGreaterThan(3);
    expect(css).toContain("--sash-line-size: var(--sat-sash-line-width)");
    expect(css).toContain("--sash-line-size: var(--sat-sash-grab-width)");
  });
});

describe("sash state contrast", () => {
  it("resolves idle, hover and active from distinct roles, with a lighter light-theme hover", () => {
    expect(component.sash).toMatchObject({
      idle: "{layout.divider}",
      hover: "{accent.primary}",
      active: "{accent.strong}",
    });
    expect(rootBlock).toContain("--sat-sash-idle: var(--sat-layout-divider);");
    expect(rootBlock).toContain("--sat-sash-hover: var(--sat-accent-primary);");
    expect(rootBlock).toContain("--sat-sash-active: var(--sat-accent-strong);");

    const light = themeBlock("light");
    const hover = /--sat-accent-primary: (#[0-9a-f]{6})/i.exec(light)?.[1];
    const active = /--sat-accent-strong: (#[0-9a-f]{6})/i.exec(light)?.[1];
    expect(hover).toBeTruthy();
    expect(active).toBeTruthy();
    expect(luminance(hover ?? "")).toBeGreaterThan(luminance(active ?? ""));
    expect(css).toContain("--sash-line-color: var(--sat-sash-hover)");
    expect(css).toContain("--sash-line-color: var(--sat-sash-active)");
  });

  it("resolves dark hover and active to the base accent, not the inverted ladder", () => {
    const dark = themeBlock("dark");
    const primary = /--sat-accent-primary: (#[0-9a-f]{6})/i.exec(dark)?.[1];
    const strong = /--sat-accent-strong: (#[0-9a-f]{6})/i.exec(dark)?.[1];
    const fill = /--sat-accent-fill: (#[0-9a-f]{6})/i.exec(dark)?.[1];
    expect(primary).toBeTruthy();
    expect(strong).toBeTruthy();
    expect(fill).toBeTruthy();

    expect(luminance(strong ?? "")).toBeGreaterThan(luminance(primary ?? ""));
    expect(luminance(fill ?? "")).toBeLessThan(luminance(primary ?? ""));
    expect(css).toContain('[data-theme-mode="dark"] .sat-sash');
    expect(css).toContain("--sat-sash-hover: var(--sat-accent-fill)");
    expect(css).toContain("--sat-sash-active: var(--sat-accent-fill)");
  });
});

describe("sash geometry and chrome ownership", () => {
  it("uses logical insets for both dock edges and split directions", () => {
    expect(css).toContain("inset-inline-end: 0");
    expect(css).toContain("inset-inline-start: 0");
    expect(css).toContain("inset-block-end: 0");
    expect(css).not.toMatch(/\b(?:left|right):\s*0\b/);

    const { container, rerender } = render(<ResizeHandle side="left" />);
    const sash = container.querySelector<HTMLElement>(".sat-sash");
    expect(sash?.getAttribute("data-sash-orientation")).toBe("vertical");
    expect(sash?.getAttribute("data-sash-edge")).toBe("end");
    rerender(<ResizeHandle side="right" active />);
    expect(sash?.getAttribute("data-sash-edge")).toBe("start");
    expect(sash?.getAttribute("data-sash-active")).toBe("true");
  });

  it("leaves ribbon and header band seams to the chrome tokens", () => {
    expect(css).not.toMatch(/ribbon|header/i);
    expect(component.chrome).toMatchObject({
      headerHeight: "40px",
      ribbonWidth: "48px",
      statusBarHeight: "18px",
    });
  });
});

describe("sash environment overrides", () => {
  it("dims the idle line in translucent windows and halves it on dense displays", () => {
    expect(rootBlock).toContain(
      "--sat-sash-translucent-idle: color-mix(in srgb, #000000 15%, transparent);",
    );
    expect(css).toContain(".is-translucent .sat-sash");
    expect(css).toContain(
      "--sash-line-color: var(--sat-sash-translucent-idle)",
    );
    expect(css).toContain("@media (hover: hover)");
    expect(css).toContain(
      "@media (max-width: 600px) and (min-resolution: 2dppx)",
    );
    expect(css).toContain("--sash-line-size: 0.5px");
  });
});
