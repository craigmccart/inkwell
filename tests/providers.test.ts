import { describe, it, expect, vi, afterEach } from 'vitest';
import { discardResponse, fetchWithTimeout, ProviderError } from '../lib/providers/types';
describe('provider request compatibility', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('does not require AbortSignal.timeout or AbortSignal.any', async () => {
    const anySpy = vi.spyOn(AbortSignal, 'any').mockImplementation(() => {
      throw new Error('AbortSignal.any is unavailable');
    });
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      throw new Error('AbortSignal.timeout is unavailable');
    });
    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    await expect(fetchWithTimeout('https://example.test', {})).resolves.toMatchObject({
      status: 200,
    });
    expect(anySpy).not.toHaveBeenCalled();
    expect(timeoutSpy).not.toHaveBeenCalled();
  });

  it('preserves caller cancellation with the compatibility signal', async () => {
    const caller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        return await new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener(
            'abort',
            () => reject(new DOMException('The operation was aborted.', 'AbortError')),
            { once: true },
          );
          caller.abort();
        });
      }),
    );

    await expect(fetchWithTimeout('https://example.test', {}, caller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('preserves an earlier caller abort when fetch rejects after the deadline', async () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    let rejectFetch!: (reason: unknown) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => await new Promise<Response>((_resolve, reject) => {
        rejectFetch = reject;
      })),
    );

    const result = fetchWithTimeout('https://example.test', {}, caller.signal)
      .catch((error: unknown) => error);
    caller.abort();
    await vi.advanceTimersByTimeAsync(60_001);
    rejectFetch(new DOMException('The operation was aborted.', 'AbortError'));

    await expect(result).resolves.toSatisfy(
      (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
    );
  });

  it('keeps caller cancellation wired after headers arrive while the body is being read', async () => {
    const caller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener(
              'abort',
              () => controller.error(new DOMException('The operation was aborted.', 'AbortError')),
              { once: true },
            );
          },
        });
        return new Response(body, { status: 200 });
      }),
    );

    const response = await fetchWithTimeout('https://example.test', {}, caller.signal);
    const bodyRead = response.text().then(
      () => 'completed',
      (error: unknown) => error instanceof DOMException && error.name === 'AbortError' ? 'aborted' : 'failed',
    );
    caller.abort();

    await expect(Promise.race([
      bodyRead,
      new Promise<string>((resolve) => setTimeout(() => resolve('hung'), 50)),
    ])).resolves.toBe('aborted');
  });

  it('keeps the request timeout active after response headers arrive', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener(
              'abort',
              () => controller.error(new DOMException('The operation was aborted.', 'AbortError')),
              { once: true },
            );
          },
        });
        return new Response(body, { status: 200 });
      }),
    );

    const response = await fetchWithTimeout('https://example.test', {});
    const bodyResult = response.text().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(60_001);

    await expect(bodyResult).resolves.toSatisfy(
      (error: unknown) => error instanceof ProviderError
        && error.code === 'network'
        && error.message.includes('timed out'),
    );
  });

  it('times out while cancellation of a rejected response body is stalled', async () => {
    vi.useFakeTimers();
    const cancelStarted = vi.fn();
    const body = new ReadableStream({
      cancel() {
        cancelStarted();
        return new Promise<void>(() => undefined);
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 503 })));

    const result = fetchWithTimeout('https://example.test', {}).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(60_001);

    expect(cancelStarted).toHaveBeenCalledOnce();
    await expect(result).resolves.toSatisfy(
      (error: unknown) => error instanceof ProviderError
        && error.code === 'network'
        && error.message.includes('timed out'),
    );
  });

  it('aborts a successful transport when discarding its unread body fails', async () => {
    let requestSignal: AbortSignal | undefined;
    const cancelStarted = vi.fn();
    const body = new ReadableStream({
      cancel() {
        cancelStarted();
        return Promise.reject(new Error('transport refused cancellation'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        requestSignal = init?.signal ?? undefined;
        return new Response(body, { status: 200 });
      }),
    );

    const response = await fetchWithTimeout('https://example.test', {});
    await discardResponse(response);

    expect(cancelStarted).toHaveBeenCalledOnce();
    expect(requestSignal?.aborted).toBe(true);
  });

  it('times out while discarding a successful response body whose cancellation stalls', async () => {
    vi.useFakeTimers();
    const cancelStarted = vi.fn();
    const body = new ReadableStream({
      cancel() {
        cancelStarted();
        return new Promise<void>(() => undefined);
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })));

    const response = await fetchWithTimeout('https://example.test', {});
    let outcome: unknown = 'pending';
    void discardResponse(response).then(
      () => { outcome = 'resolved'; },
      (error: unknown) => { outcome = error; },
    );
    await vi.advanceTimersByTimeAsync(60_001);

    expect(cancelStarted).toHaveBeenCalledOnce();
    expect(outcome).toSatisfy(
      (error: unknown) => error instanceof ProviderError
        && error.code === 'network'
        && error.message.includes('timed out'),
    );
  });
});
