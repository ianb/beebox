/**
 * The ICE servers this tab's call uses. TURN credentials expire while a long
 * call goes on, and a relay refuses a new connection made with expired ones,
 * so a frame that may open a connection waits here for fresh credentials.
 */

import { trpcClient } from "../trpc/client";
import { errorText } from "./membership";

export interface IceServerReply {
  iceServers: RTCIceServer[];
  relay: boolean;
  serverNowMs: number;
  /** How long the TURN credentials last; null with no relay. */
  ttlMs: number | null;
}

/** Fetch again this long before expiry, so a connection opened just before has time to allocate. */
const REFRESH_MARGIN_MS = 5 * 60_000;
/** After a failed fetch, use the old list this long before asking again. */
const RETRY_MS = 60_000;

export class IceServers {
  servers: RTCIceServer[] = [];
  private refreshAtMs: number | null = null;
  private refreshing: Promise<void> | null = null;

  constructor(private readonly deps: {
    fetch: () => Promise<IceServerReply>;
    nowMs: () => number;
    /** New credentials arrived during the call. */
    onRefreshed: (servers: RTCIceServer[]) => void;
  }) {}

  /** The first fetch, at join; rejects when the box cannot answer. */
  async load(): Promise<IceServerReply> {
    const reply = await this.deps.fetch();
    this.keep(reply);
    return reply;
  }

  /** Run `handle` now, or after a refresh when the credentials are near expiry. Calls keep their order. */
  whenFresh(handle: () => void): void {
    if (this.refreshing === null) {
      if (this.refreshAtMs === null || this.deps.nowMs() < this.refreshAtMs) {
        handle();
        return;
      }
      this.refreshing = this.refresh().finally(() => {
        this.refreshing = null;
      });
    }
    void this.refreshing.then(handle);
  }

  private keep(reply: IceServerReply): void {
    this.servers = reply.iceServers;
    this.refreshAtMs = reply.ttlMs === null ? null : this.deps.nowMs() + reply.ttlMs - REFRESH_MARGIN_MS;
  }

  /** Never rejects: the old list can still connect directly. */
  private async refresh(): Promise<void> {
    try {
      const reply = await this.deps.fetch();
      if (reply.relay) {
        this.keep(reply);
        this.deps.onRefreshed(this.servers);
        return;
      }
      console.warn("[call] no relay credentials came back; keeping the old ones");
    } catch (e) {
      console.warn(`[call] relay credentials not refreshed: ${errorText(e)}`);
    }
    this.refreshAtMs = this.deps.nowMs() + RETRY_MS;
  }
}

/** The box's servers, on the real clock. */
export function boxIceServers(onRefreshed: (servers: RTCIceServer[]) => void): IceServers {
  return new IceServers({ fetch: () => trpcClient.chatCall.iceServers.query(), nowMs: () => Date.now(), onRefreshed });
}
