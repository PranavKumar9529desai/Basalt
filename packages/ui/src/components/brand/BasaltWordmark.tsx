// Pure non-React compatibility surface. Legacy React component removed (Stage 4).
export type WordmarkSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl";
export type WordmarkVariant = "default" | "white" | "dark" | "monochrome";
export interface BasaltWordmarkProps { size?: WordmarkSize; variant?: WordmarkVariant; glow?: boolean; className?: string; [key: string]: unknown; }
export function BasaltWordmark(_props: BasaltWordmarkProps): null { return null; }
