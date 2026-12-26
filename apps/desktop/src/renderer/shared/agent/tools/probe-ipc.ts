/**
 * The probe's IPC timeline: count platform transport calls for the
 * measured window via the platform's opt-in timing hook — command name
 * plus wall ms per call. The hook is installed for the window and
 * restored to `null` afterwards, so the app is left un-instrumented.
 */
import { getLiveTransport } from "../../session/liveEndpoints";

/** The timeline is evidence for a slow surface, not a full IPC log. */
const MAX_INVOKES = 40;

interface InvokeCall {
  name: string;
  ms: number;
}

let count = 0;
let calls: InvokeCall[] = [];

export function beginInvokeCount(): void {
  count = 0;
  calls = [];
  getLiveTransport().setIpcTimingListener((timing) => {
    count += 1;
    if (calls.length < MAX_INVOKES) {
      calls.push({ name: timing.cmd, ms: Math.round(timing.roundTripMs) });
    }
  });
}

export function endInvokeCount(): void {
  getLiveTransport().setIpcTimingListener(null);
}

export function invokeTimeline(): { count: number; calls: InvokeCall[] } {
  return { count, calls };
}
