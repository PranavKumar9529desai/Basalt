/**
 * Canonical value guards for data that crosses a boundary without a type:
 * persisted JSON, decoded frames, third-party callbacks.
 *
 * One definition so every boundary check narrows the same way. Feature code
 * imports this instead of re-declaring a local object guard — a second copy
 * silently drifts from the first.
 */

/** Narrows `unknown` to a plain object. Fields stay `unknown`; check the ones
 *  you read. Arrays and `null` are rejected. */
export function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
