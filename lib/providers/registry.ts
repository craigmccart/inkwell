import { ollamaProvider } from './ollama';
import type { Provider } from './types';

export function getProvider(kind: 'ollama'): Provider {
  if (kind !== 'ollama') throw new Error('Only local Ollama models are supported.');
  return ollamaProvider;
}
