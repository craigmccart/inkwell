export class ProviderEndpointError extends Error {}

/** Accept a literal loopback origin only, never a path, credential or alias. */
export function validateProviderEndpoint(kind: string, address: string) {
  const raw = address.trim();
  if (kind !== 'ollama' || !/^http:\/\/(localhost|127\.0\.0\.1)(?::[1-9]\d{0,4})?\/?$/i.test(raw)) {
    throw new ProviderEndpointError('Use an Ollama address on this computer, such as http://127.0.0.1:11434.');
  }
  try {
    return { baseUrl: new URL(raw).origin };
  } catch {
    throw new ProviderEndpointError('Check the Ollama port number.');
  }
}
