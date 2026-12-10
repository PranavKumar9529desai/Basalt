/** Sash token invariants: line thickness, state contrast and geometry attributes. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Sash, sashBorder } from "../components/sash";
import { SASH_HIT_TARGET_PX } from "../lib/sashInteraction";

const here = path.dirname(fileURLToPath(import.meta.url));
const globals = readFileSync(path.join(here, "globals.css"), "utf8");
const component = JSON.parse(
  readFileSync(path.join(here, "../../../theme/tokens/component.json"), "utf8"),
) as { sash: Record<string, string>; chrome: Record<string, string> };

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

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("sash thickness tokens", () => {
  it("keeps the painted line and the grab area as separate tokens inside the hit target", () => {
    expect(component.sash.lineWidth).toBe("1px");
    expect(component.sash.grabWidth).toBe("3px");
    expect(SASH_HIT_TARGET_PX).toBeGreaterThan(3);
  });
});

describe("sash state contrast", () => {
  it("resolves idle, hover and active from distinct roles, with a lighter light-theme hover", () => {
    expect(component.sash).toMatchObject({
      idle: "{layout.sashDivider}",
      hover: "{accent.primary}",
      active: "{accent.strong}",
    });
    const light = themeBlock("light");
    const hover = /--sat-accent-primary: (#[0-9a-f]{6})/i.exec(light)?.[1];
    const active = /--sat-accent-strong: (#[0-9a-f]{6})/i.exec(light)?.[1];
    expect(hover).toBeTruthy();
    expect(active).toBeTruthy();
    expect(luminance(hover ?? "")).toBeGreaterThan(luminance(active ?? ""));
  });

  it("keeps the idle line subtle against the dock in the reproduced theme", () => {
    const theme = themeBlock("wallhaven-gwmg23");
    const idle = /--sat-layout-sash-divider: (#[0-9a-f]{6})/i.exec(theme)?.[1];
    const chrome = /--sat-surface-2: (#[0-9a-f]{6})/i.exec(theme)?.[1];
    if (!idle || !chrome) throw new Error("wallhaven sash tokens missing");
    const ratio = contrast(idle, chrome);
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(2.2);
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
  });
});

describe("sash geometry and chrome ownership", () => {
  it("exposes orientation, edge and active state as data attributes", () => {
    const { container, rerender } = render(
      <Sash orientation="vertical" edge="end" />,
    );
    const sash = container.querySelector<HTMLElement>(".sat-sash");
    expect(sash?.getAttribute("data-sash-orientation")).toBe("vertical");
    expect(sash?.getAttribute("data-sash-edge")).toBe("end");
    rerender(<Sash orientation="vertical" edge="start" active />);
    expect(sash?.getAttribute("data-sash-edge")).toBe("start");
    expect(sash?.getAttribute("data-sash-active")).toBe("true");
  });

  it("provides static sash border classes", () => {
    expect(sashBorder("bottom")).toBe("sat-sash-border-bottom");
    expect(sashBorder("top", "start")).toBe("sat-sash-border-top sat-sash-border-start");
  });

  it("sizes ribbon and header band from the chrome tokens", () => {
    expect(component.chrome).toMatchObject({
      headerHeight: "40px",
      ribbonWidth: "48px",
      statusBarHeight: "18px",
    });
  });
});
