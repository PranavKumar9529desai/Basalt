// Pure non-React compatibility surface. Legacy React component removed (Stage 4).
export { resolveIconName } from "@workspace/icons";
export type { IconName } from "@workspace/icons";

import { resolveIconTarget } from "@workspace/icons";

export interface IconProps {
  name?: string;
  size?: number;
  stroke?: number;
  className?: string;
  [key: string]: unknown;
}

export function resolveIcon(
  name: string | undefined,
): ((props: Record<string, unknown>) => null) | undefined {
  const target = resolveIconTarget(name);
  if (!target) return undefined;
  return function ResolvedIcon(_props: Record<string, unknown>): null {
    return null;
  };
}

export function Icon(_props: IconProps): null {
  return null;
}
