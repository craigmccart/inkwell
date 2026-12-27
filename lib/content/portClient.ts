import type { WritingGoals } from '../settings/schema';
import { CHECK_PORT, type PortRequest, type PortResponse } from '../messaging/protocol';

const PING_INTERVAL_MS = 20_000;
const RECONNECT_DELAY_MS = 250;
const MAX_RECONNECTS = 3;

interface Outstanding {
  chunkHash: string;
  text: string;
  goals?: WritingGoals;
  handler: (r: PortResponse) => void;
}

/**
 * Long-lived port to the background with automatic reconnect. The MV3 service
 * worker can die at any time; onDisconnect triggers reconnection and re-sends
 * outstanding requests (idempotent — the background answers repeats from cache).
 */
export class PortClient {
  private port: chrome.runtime.Port | null = null;
  private outstanding = new Map<string, Outstanding>();
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnects = 0;
  dead = false;

  check(
    requestId: string,
    chunkHash: string,
    text: string,
    handler: (r: PortResponse) => void,
    goals?: WritingGoals,
  ): void {
    this.outstanding.set(requestId, { chunkHash, text, handler, goals });
    if (this.dead) {
      this.failRequest(requestId);
      return;
    }
    // The reconnect will replay the current map, including any new edits.
    if (this.reconnectTimer !== undefined) return;
    this.post({ t: 'check', requestId, chunkHash, text, ...(goals ? { goals } : {}) });
    this.updatePing();
  }

  cancel(requestIds: string[]): void {
    const live = requestIds.filter((id) => this.outstanding.delete(id));
    if (live.length > 0 && this.port) this.post({ t: 'cancel', requestIds: live });
    this.updatePing();
  }

  destroy(): void {
    this.dead = true;
    this.outstanding.clear();
    this.updatePing();
    try {
      this.port?.disconnect();
    } catch {
      // already gone
    }
    this.port = null;
  }

  private failRequest(requestId: string): void {
    // Callers finish setting their checking state before receiving an error.
    // A cancelled request has already left the map when this callback runs.
    queueMicrotask(() => this.onMessage({
      t: 'error', requestId, code: 'network',
      hint: 'Inkwell lost its connection. Save your draft, then reload this tab to resume checking.',
    }));
  }

  private invalidate(): void {
    this.dead = true;
    this.updatePing();
    for (const id of this.outstanding.keys()) this.failRequest(id);
  }

  private disconnected(port: chrome.runtime.Port): void {
    if (this.port !== port) return;
    this.port = null;
    // An extension update invalidates this page's content script. A sleeping
    // worker can recover, but a missing receiver must not retry forever.
    if (!globalThis.chrome?.runtime?.id || this.reconnects >= MAX_RECONNECTS) {
      this.invalidate();
      return;
    }
    this.updatePing();
    if (this.outstanding.size > 0) {
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = undefined;
        this.reconnects++;
        this.resend();
      }, RECONNECT_DELAY_MS);
    }
  }

  private ensureConnected(): chrome.runtime.Port | null {
    if (this.port) return this.port;
    try {
      const port = chrome.runtime.connect({ name: CHECK_PORT });
      port.onMessage.addListener((msg: PortResponse) => {
        if (this.port === port) this.onMessage(msg);
      });
      port.onDisconnect.addListener(() => this.disconnected(port));
      this.port = port;
      return port;
    } catch {
      this.invalidate();
      return null;
    }
  }

  private post(msg: PortRequest): void {
    const port = this.ensureConnected();
    if (!port) return;
    try {
      port.postMessage(msg);
    } catch {
      this.disconnected(port);
    }
  }

  private resend(): void {
    if (this.dead) return;
    for (const [requestId, o] of this.outstanding) {
      this.post({ t: 'check', requestId, chunkHash: o.chunkHash, text: o.text, ...(o.goals ? { goals: o.goals } : {}) });
      if (!this.port) break;
    }
    this.updatePing();
  }

  private onMessage(msg: PortResponse): void {
    const o = this.outstanding.get(msg.requestId);
    if (!o) return;
    this.reconnects = 0;
    if (msg.t !== 'result' || !msg.provisional) this.outstanding.delete(msg.requestId);
    this.updatePing();
    o.handler(msg);
  }

  private updatePing(): void {
    if (this.dead || this.outstanding.size === 0) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
      this.reconnects = 0;
    }
    const shouldPing = !this.dead && this.port !== null && this.outstanding.size > 0;
    if (shouldPing && this.pingTimer === undefined) {
      this.pingTimer = setInterval(() => this.post({ t: 'ping' }), PING_INTERVAL_MS);
    } else if (!shouldPing && this.pingTimer !== undefined) {
      clearInterval(this.pingTimer);
      this.pingTimer = undefined;
    }
  }
}
