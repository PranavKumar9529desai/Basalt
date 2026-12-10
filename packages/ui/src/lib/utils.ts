import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge, validators } from "tailwind-merge";

// `sat-type-*` roles form one conflict group, so a caller-supplied role
// replaces the adapter base role instead of sitting beside it.
const twMerge = extendTailwindMerge<"sat-type">({
  extend: {
    classGroups: {
      "sat-type": [{ "sat-type": [validators.isAnyNonArbitrary] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
