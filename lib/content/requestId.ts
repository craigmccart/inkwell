/** Content scripts inherit the page's secure-context restrictions. The
 * randomUUID helper is missing on HTTP, but getRandomValues is available. */
export function requestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}
