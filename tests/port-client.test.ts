import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortClient } from '../lib/content/portClient';
import type { PortResponse } from '../lib/messaging/protocol';

function fakePort() {
  let message: (response: PortResponse) => void;
  let disconnect: () => void;
  return {
    postMessage: vi.fn(),
    onMessage: { addListener: (fn: typeof message) => { message = fn; } },
    onDisconnect: { addListener: (fn: typeof disconnect) => { disconnect = fn; } },
    disconnect: () => disconnect(),
    respond: (requestId: string) => message({ t: 'result', requestId, chunkHash: 'hash', issues: [] }),
  };
}

describe('checker port recovery', () => {
  let client: PortClient;
  const connect = vi.fn<() => ReturnType<typeof fakePort>>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('chrome', { runtime: { id: 'inkwell', connect } });
    client = new PortClient();
  });

  afterEach(() => {
    client.destroy();
    connect.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reports a failed connection after the caller sets checking, including subsequent checks', async () => {
    connect.mockImplementation(() => { throw new Error('Extension context invalidated'); });
    const handler = vi.fn();
    client.check('one', 'hash', 'text', handler);
    client.check('two', 'hash', 'more', handler);
    expect(handler).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(client.dead).toBe(true);
    expect(handler).toHaveBeenCalledTimes(2);
    for (const requestId of ['one', 'two']) {
      expect(handler).toHaveBeenCalledWith({
        t: 'error', code: 'network', requestId, hint: expect.stringMatching(/reload this tab/i),
      });
    }
    expect(connect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails live requests when the extension disappears and respects cancellation before delivery', async () => {
    const port = fakePort();
    connect.mockReturnValue(port);
    const handler = vi.fn();
    client.check('keep', 'hash', 'text', handler);
    client.check('cancel', 'hash', 'more', handler);
    vi.stubGlobal('chrome', {});
    port.disconnect();
    client.cancel(['cancel']);
    expect(handler).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ t: 'error', requestId: 'keep' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('replays only live checks once after a worker restart, including edits during the delay', () => {
    const first = fakePort(), second = fakePort();
    connect.mockReturnValueOnce(first).mockReturnValue(second);
    const handler = vi.fn();
    client.check('one', 'hash', 'text', handler);
    client.check('two', 'hash', 'more', handler);
    first.disconnect();
    client.cancel(['two']);
    client.check('three', 'hash', 'new', handler);
    expect(connect).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(250);
    expect(second.postMessage.mock.calls.map(([msg]) => msg.requestId)).toEqual(['one', 'three']);
    first.respond('one');
    first.disconnect();
    expect(handler).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20_000);
    expect(second.postMessage).toHaveBeenLastCalledWith({ t: 'ping' });
    second.respond('one');
    second.respond('three');
    expect(handler).toHaveBeenCalledTimes(2);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('recovers if postMessage fails before the disconnect event', () => {
    const first = fakePort(), second = fakePort();
    first.postMessage.mockImplementation(() => { throw new Error('Disconnected'); });
    connect.mockReturnValueOnce(first).mockReturnValue(second);
    const handler = vi.fn();
    client.check('one', 'hash', 'text', handler);
    first.disconnect();
    vi.advanceTimersByTime(500);
    expect(second.postMessage).toHaveBeenCalledOnce();
    second.respond('one');
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ t: 'result' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops retrying an unreachable receiver and never leaves the caller checking', async () => {
    connect.mockImplementation(() => {
      const port = fakePort();
      port.postMessage.mockImplementation(() => { throw new Error('Disconnected'); });
      return port;
    });
    const handler = vi.fn();
    client.check('one', 'hash', 'text', handler);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(connect).toHaveBeenCalledTimes(4);
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ t: 'error', requestId: 'one' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['cancel', 'destroy'])('stops reconnecting on %s', action => {
    const port = fakePort();
    connect.mockReturnValue(port);
    const handler = vi.fn();
    client.check('one', 'hash', 'text', handler);
    port.disconnect();
    if (action === 'cancel') client.cancel(['one']);
    else client.destroy();
    vi.advanceTimersByTime(30_000);
    expect(connect).toHaveBeenCalledOnce();
    expect(handler).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
