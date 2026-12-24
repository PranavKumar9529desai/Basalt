/**
 * Ref-counted shared loads. The flight map guarantees one `load` per key; the
 * subscriber set decides when the shared signal may fire. A controller that
 * unmounts removes only its own subscription, so closing one pane can never
 * reject a load another pane is still displaying.
 */
import { CancellationTokenSource } from "@workspace/utils/pure";

export interface Subscription {
  /** False once the controller unsubscribes; deliveries skip it. */
  active: boolean;
  receive(value: unknown): void;
  fail(error: unknown): void;
}

/** One in-flight shared load, ref-counted by subscriber.
 *
 *  The key is still the dedupe identity, but its lifetime belongs to the
 *  subscribers: a controller that unmounts removes only its own subscription,
 *  and the underlying signal aborts only when the last one leaves. Without
 *  this, closing one tab rejected the shared promise and flipped a widget in
 *  another pane to `error`. */
export interface Flight {
  readonly key: string;
  readonly cts: CancellationTokenSource;
  readonly subscribers: Set<Subscription>;
  settled: boolean;
}

const flights = new Map<string, Flight>();

export function subscribeFlight(
  key: string,
  load: (signal: AbortSignal) => Promise<unknown>,
  subscription: Subscription,
): Flight {
  let flight = flights.get(key);
  if (!flight) {
    const cts = new CancellationTokenSource();
    const created: Flight = {
      key,
      cts,
      subscribers: new Set(),
      settled: false,
    };
    flights.set(key, created);
    // The map above is the dedupe guard: a second subscriber for the same
    // key joins this flight instead of starting another load.
    let pending: Promise<unknown>;
    try {
      pending = load(cts.token.signal);
    } catch (error) {
      // A contributor's `load` may throw synchronously; surface it as the
      // flight rejection rather than escaping the subscribe call.
      pending = Promise.reject(error);
    }
    pending.then(
      (value) => {
        finishFlight(created);
        for (const subscriber of created.subscribers) {
          if (subscriber.active) subscriber.receive(value);
        }
      },
      (error) => {
        finishFlight(created);
        for (const subscriber of created.subscribers) {
          if (subscriber.active) subscriber.fail(error);
        }
      },
    );
    flight = created;
  }
  flight.subscribers.add(subscription);
  return flight;
}

function finishFlight(flight: Flight): void {
  flight.settled = true;
  // A new flight for the same key may already have superseded this one after
  // an abort; never evict the replacement.
  if (flights.get(flight.key) === flight) flights.delete(flight.key);
}

export function unsubscribeFlight(flight: Flight | null, subscription: Subscription | null): void {
  if (!flight || !subscription?.active) return;
  subscription.active = false;
  flight.subscribers.delete(subscription);
  if (flight.subscribers.size > 0 || flight.settled) return;
  // Last consumer gone: cancel the shared load and evict it so the next
  // subscriber starts fresh instead of joining an aborted promise.
  flight.cts.cancel();
  if (flights.get(flight.key) === flight) flights.delete(flight.key);
}
