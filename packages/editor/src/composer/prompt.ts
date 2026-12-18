/**
 * Generic prompt resolvers (ADR-0141). A prompt session's step and anchors
 * are serializable editor state; the continuation that receives the answer
 * is a closure held here for the session's lifetime, keyed by session id —
 * never in the session itself.
 */
export type PromptResolver = (value: string | null) => void;

const resolvers = new Map<number, PromptResolver>();

export function registerPromptResolver(
  sessionId: number,
  resolver: PromptResolver,
): void {
  resolvers.set(sessionId, resolver);
}

export function takePromptResolver(sessionId: number): PromptResolver | null {
  const resolver = resolvers.get(sessionId) ?? null;
  resolvers.delete(sessionId);
  return resolver;
}

export function dropPromptResolver(sessionId: number): void {
  resolvers.delete(sessionId);
}
