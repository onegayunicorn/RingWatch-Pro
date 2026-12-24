import { joinUrl, safeFetchJson, shortError } from './transport.js';

const DEFAULT_LOCAL_URL = 'http://127.0.0.1:8080';
const HEALTH_TIMEOUT = 1200;
const CHAT_TIMEOUT = 8000;

/**
 * @typedef {{ role: 'system'|'user'|'assistant', content: string }} ChatMessage
 */

function fallbackReply(payload) {
  const messages = Array.isArray(payload?.messages) ? payload.messages : [];
  const lastUser = [...messages].reverse().find((message) => message?.role === 'user');
  const text = String(lastUser?.content || '').trim();
  const summary = text ? text.slice(0, 160) : 'No user message received.';
  return {
    status: 'fallback',
    source: 'offline',
    label: 'deterministic-offline',
    data: {
      choices: [{
        message: {
          role: 'assistant',
          content: `Offline response. I received: ${summary}`,
        },
      }],
    },
  };
}

async function normalizeChatResult(result, source) {
  if (!result.ok) {
    return { status: 'fallback', source: 'fallback', label: source, error: shortError(result), data: null };
  }
  return { status: 'live', source, label: source, data: result.data };
}

/**
 * Unified chat/inference adapter: remote first, local second, deterministic fallback last.
 *
 * @param {{ remoteUrl?: string, localUrl?: string, fetchImpl?: typeof fetch }} [options]
 */
export function createInferenceClient(options = {}) {
  const localUrl = options.localUrl || DEFAULT_LOCAL_URL;
  const remoteUrl = options.remoteUrl || '';

  async function health() {
    const result = await safeFetchJson(joinUrl(localUrl, '/health'), { method: 'GET' }, HEALTH_TIMEOUT);
    return result.ok
      ? { status: 'live', source: 'local', label: 'llama-health', data: result.data }
      : { status: 'unavailable', source: 'fallback', label: 'llama-health', error: shortError(result), data: null };
  }

  async function chat(payload) {
    if (remoteUrl) {
      const result = await safeFetchJson(
        remoteUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        },
        CHAT_TIMEOUT,
      );
      if (result.ok) return normalizeChatResult(result, 'remote');
    }

    const localHealth = await health();
    if (localHealth.status === 'live') {
      const result = await safeFetchJson(
        joinUrl(localUrl, '/v1/chat/completions'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        },
        CHAT_TIMEOUT,
      );
      if (result.ok) return normalizeChatResult(result, 'local');
    }

    return fallbackReply(payload);
  }

  return { localUrl, remoteUrl, health, chat };
}
