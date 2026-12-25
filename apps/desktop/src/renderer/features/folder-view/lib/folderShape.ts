export interface FolderPaths {
  width: number;
  height: number;
  pocketHeight: number;
  backPlate: string;
  pocketOutline: string;
  pocketTopRim: string;
  pocketClip: string;
}

const DEFAULT_WIDTH = 200;
const DEFAULT_HEIGHT = 240;

function fmt(value: number): string {
  return Number(value.toFixed(4)).toString();
}

/**
 * Generates pixel-accurate SVG paths for a folder card's backplate, front pocket,
 * and normalized `objectBoundingBox` clip path so corner radii stay circular at any width.
 */
export function buildFolderPaths(
  rawWidth = DEFAULT_WIDTH,
  rawHeight = DEFAULT_HEIGHT,
): FolderPaths {
  const width = Math.max(120, Math.round(rawWidth));
  const height = Math.max(144, Math.round(rawHeight));
  const inset = 1;
  const radius = Math.min(15, Math.max(8, Math.round(width * 0.075)));
  const tabRadius = Math.min(12, Math.max(6, radius - 3));
  const tabTop = inset + 3;
  const tabDrop = Math.min(20, Math.max(14, Math.round(height * 0.075)));
  const shoulderTop = tabTop + tabDrop;
  const tabEnd = Math.round(width * 0.36);
  const shoulderEnd = Math.round(width * 0.49);
  const shoulderMid1 = tabEnd + Math.round((shoulderEnd - tabEnd) * 0.46);
  const shoulderMid2 = tabEnd + Math.round((shoulderEnd - tabEnd) * 0.54);

  const right = width - inset;
  const bottom = height - inset;

  const backPlate = [
    `M ${inset} ${inset + radius}`,
    `Q ${inset} ${tabTop} ${inset + tabRadius} ${tabTop}`,
    `L ${tabEnd} ${tabTop}`,
    `C ${shoulderMid1} ${tabTop} ${shoulderMid2} ${shoulderTop} ${shoulderEnd} ${shoulderTop}`,
    `L ${right - radius} ${shoulderTop}`,
    `Q ${right} ${shoulderTop} ${right} ${shoulderTop + radius}`,
    `L ${right} ${bottom - radius}`,
    `Q ${right} ${bottom} ${right - radius} ${bottom}`,
    `L ${inset + radius} ${bottom}`,
    `Q ${inset} ${bottom} ${inset} ${bottom - radius}`,
    "Z",
  ].join(" ");

  const pocketHeight = Math.max(64, Math.round(height * 0.45));
  const pocketNotch = Math.min(10, Math.max(6, Math.round(pocketHeight * 0.075)));
  const pocketRadius = Math.min(15, Math.max(8, Math.round(pocketHeight * 0.14)));
  const pocketTabEnd = Math.round(width * 0.32);
  const pocketShoulderEnd = Math.round(width * 0.47);
  const pocketMid1 = pocketTabEnd + Math.round((pocketShoulderEnd - pocketTabEnd) * 0.4);
  const pocketMid2 = pocketTabEnd + Math.round((pocketShoulderEnd - pocketTabEnd) * 0.6);
  const pocketShoulderTop = inset + pocketNotch;
  const pocketBottom = pocketHeight - inset;

  const pocketTopRim = [
    `M ${inset} ${inset + pocketRadius}`,
    `Q ${inset} ${inset} ${inset + pocketRadius} ${inset}`,
    `L ${pocketTabEnd} ${inset}`,
    `C ${pocketMid1} ${inset} ${pocketMid2} ${pocketShoulderTop} ${pocketShoulderEnd} ${pocketShoulderTop}`,
    `L ${right - pocketRadius} ${pocketShoulderTop}`,
    `Q ${right} ${pocketShoulderTop} ${right} ${pocketShoulderTop + pocketRadius}`,
  ].join(" ");

  const pocketOutline = [
    pocketTopRim,
    `L ${right} ${pocketBottom - pocketRadius}`,
    `Q ${right} ${pocketBottom} ${right - pocketRadius} ${pocketBottom}`,
    `L ${inset + pocketRadius} ${pocketBottom}`,
    `Q ${inset} ${pocketBottom} ${inset} ${pocketBottom - pocketRadius}`,
    "Z",
  ].join(" ");

  const nx = (x: number) => fmt(x / width);
  const ny = (y: number) => fmt(y / pocketHeight);

  const pocketClip = [
    `M ${nx(inset)} ${ny(inset + pocketRadius)}`,
    `Q ${nx(inset)} ${ny(inset)} ${nx(inset + pocketRadius)} ${ny(inset)}`,
    `L ${nx(pocketTabEnd)} ${ny(inset)}`,
    `C ${nx(pocketMid1)} ${ny(inset)} ${nx(pocketMid2)} ${ny(pocketShoulderTop)} ${nx(pocketShoulderEnd)} ${ny(pocketShoulderTop)}`,
    `L ${nx(right - pocketRadius)} ${ny(pocketShoulderTop)}`,
    `Q ${nx(right)} ${ny(pocketShoulderTop)} ${nx(right)} ${ny(pocketShoulderTop + pocketRadius)}`,
    `L ${nx(right)} ${ny(pocketBottom - pocketRadius)}`,
    `Q ${nx(right)} ${ny(pocketBottom)} ${nx(right - pocketRadius)} ${ny(pocketBottom)}`,
    `L ${nx(inset + pocketRadius)} ${ny(pocketBottom)}`,
    `Q ${nx(inset)} ${ny(pocketBottom)} ${nx(inset)} ${ny(pocketBottom - pocketRadius)}`,
    "Z",
  ].join(" ");

  return {
    width,
    height,
    pocketHeight,
    backPlate,
    pocketOutline,
    pocketTopRim,
    pocketClip,
  };
}

export const POCKET_GLASS_DEFAULT =
  "linear-gradient(180deg, color-mix(in oklch, var(--sat-surface-3) 78%, transparent) 0%, color-mix(in oklch, var(--sat-surface-2) 97%, transparent) 42%, color-mix(in oklch, var(--sat-surface-2) 98%, transparent) 100%)";

export const POCKET_GLASS_DROP =
  "linear-gradient(180deg, color-mix(in oklch, var(--sat-accent-primary) 16%, color-mix(in oklch, var(--sat-surface-3) 80%, transparent)) 0%, color-mix(in oklch, var(--sat-accent-primary) 12%, color-mix(in oklch, var(--sat-surface-2) 97%, transparent)) 42%, color-mix(in oklch, var(--sat-accent-primary) 10%, color-mix(in oklch, var(--sat-surface-2) 98%, transparent)) 100%)";

export const PAPER_REST = [
  "translateY(0px) translateX(0px) rotate(0deg)",
  "translateY(-5px) translateX(-4px) rotate(-2.5deg)",
  "translateY(-9px) translateX(5px) rotate(2.5deg)",
] as const;

export const PAPER_FAN = [
  "translateY(-10px) translateX(-2px) rotate(-1.5deg)",
  "translateY(-18px) translateX(-9px) rotate(-5deg)",
  "translateY(-22px) translateX(9px) rotate(4.5deg)",
] as const;

export const PAPER_DROP_FAN = [
  "translateY(-16px) translateX(-3px) rotate(-2deg)",
  "translateY(-26px) translateX(-12px) rotate(-6.5deg)",
  "translateY(-30px) translateX(12px) rotate(6deg)",
] as const;
