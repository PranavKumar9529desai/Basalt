import { isObjectRecord } from "./guards";

/**
 * Structural coded-error predicates over the transport error shapes that
 * cross the seam: a thrown coded error (`code`), its carried failure
 * (`failure.code`, e.g. `TransportCallError`), and a transport outcome
 * (`error.code`). Message text carries no contract: the `code` fields
 * are read, the strings are not.
 */

/** True when any coded shape on `err` carries exactly `code`. */
export function hasErrorCode(err: unknown, code: string): boolean {
  if (!isObjectRecord(err)) return false;
  if (err.code === code) return true;
  if (isObjectRecord(err.failure) && err.failure.code === code) return true;
  if (isObjectRecord(err.error) && err.error.code === code) return true;
  return false;
}

/** True for the coded `conflict` failure (ADR-0140 decision 10). */
export function isConflict(err: unknown): boolean {
  return hasErrorCode(err, "conflict");
}

/**
 * True for the core `superseded` code only (ticket-based search
 * cancellation, ADR-0140 decision 40) — not the transport-local
 * `aborted`, and not the `stale_generation` frame fence.
 */
export function isSuperseded(err: unknown): boolean {
  return hasErrorCode(err, "superseded");
}
