import type { ParseFrontmatterFn } from "@workspace/editor/types";
import { parseFrontmatterSync } from "./frontmatter-wasm";

/** Lightweight shell seam used by search previews and boot composition. */
export const parseFrontmatter: ParseFrontmatterFn = (text) =>
  parseFrontmatterSync(text);
