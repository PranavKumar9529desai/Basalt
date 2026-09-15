import { useCallback, useState } from "react";
import { EMPTY_GUIDELINES } from "../lib/guidelines";
import type { GuidelinesState } from "../lib/guidelines";

export function useCanvasGuidelines() {
  const [guidelines, setGuidelines] = useState<GuidelinesState>(EMPTY_GUIDELINES);

  const clearGuidelines = useCallback(() => {
    setGuidelines(EMPTY_GUIDELINES);
  }, []);

  return { guidelines, setGuidelines, clearGuidelines };
}
