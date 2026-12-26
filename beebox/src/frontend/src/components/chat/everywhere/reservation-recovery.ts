import { isRecord } from "@shared/is-record";
import type { ReservationReceipt, ReservationReceipts } from "./reservation-receipts";

type Reserve = (receipt: ReservationReceipt) => Promise<{ kind: "reserved" | "taken" | "unsupported" }>;

/** The engine no longer reserves ids (for example, the box default changed), so this reservation is gone for good. */
export class ReservationRecoveryUnsupportedError extends Error {
  constructor(options?: ErrorOptions) {
    super("This conversation's reservation could not be restored.", options);
    this.name = "ReservationRecoveryUnsupportedError";
  }
}

/** The box answered that it will not take this receipt (its engine or model is no longer enabled); a retry gets the same answer. */
function isRefusal(error: unknown): boolean {
  return isRecord(error) && isRecord(error["data"]) && error["data"]["code"] === "BAD_REQUEST";
}

/** History consumers must restore the engine's pre-send authority before refreshing. */
export function createReservationRecovery(receipts: ReservationReceipts | null, reserve: Reserve) {
  const pending = new Map<string, Promise<ReservationReceipt | null>>();
  return function ensureReservation(sessionId: string): Promise<ReservationReceipt | null> {
    const receipt = receipts?.get(sessionId);
    if (!receipt) return Promise.resolve(null);
    const existing = pending.get(sessionId);
    if (existing) return existing;
    const recovery = Promise.resolve().then(async () => {
      // Sending/deleting may have retired this receipt before the queued work starts.
      if (!receipts?.get(sessionId)) return null;
      const result = await reserve(receipt).catch((error: unknown) => {
        if (isRefusal(error)) throw new ReservationRecoveryUnsupportedError({ cause: error });
        throw error;
      });
      if (result.kind === "unsupported") throw new ReservationRecoveryUnsupportedError();
      return receipt;
    }).finally(() => { pending.delete(sessionId); });
    pending.set(sessionId, recovery);
    return recovery;
  };
}
