import { t } from './i18n.js';

function safeEndpoint(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new Error('invalid-endpoint');
  const url = new URL(value);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
  if (url.username || url.password) throw new Error('credentials');
  if (url.protocol === 'http:' && window.isSecureContext && !['localhost', '127.0.0.1', '::1'].includes(url.hostname)) throw new Error('mixed-content');
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  url.search = '';
  url.hash = '';
  return url;
}

export async function probeHostPilot(rawEndpoint, signal) {
  const url = safeEndpoint(rawEndpoint);
  const endpoint = new URL(url.href);
  if (signal?.aborted) throw new Error('timeout');
  let response;
  try {
    response = await fetch(endpoint.href, { method: 'GET', headers: { Accept: 'application/json' }, signal, cache: 'no-store', redirect: 'error' });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('timeout');
    throw new Error('network');
  }
  if (!response.ok) throw new Error(`http-${response.status}`);
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) throw new Error('invalid-response');
  const length = Number(response.headers.get('content-length') || 0);
  if (length > 16384) throw new Error('invalid-response');
  let body;
  try {
    const text = await response.text();
    if (text.length > 16384) throw new Error('invalid-response');
    body = JSON.parse(text);
  } catch { throw new Error('invalid-response'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid-response');
  return {
    reachable: true,
    secure: endpoint.protocol === 'https:',
    localScope: ['localhost', '127.0.0.1', '::1'].includes(endpoint.hostname),
    endpoint: endpoint.origin + endpoint.pathname,
    baseEndpoint: url.origin + url.pathname,
    service: typeof body.service === 'string' ? body.service.slice(0, 80) : t('integrations.unknownService'),
  };
}

export function integrationDetails(key) {
  const details = {
    mind: {
      title: t('integrations.mindTitle'),
      body: t('integrations.mindDetails'),
      steps: [t('integrations.mindStep1'), t('integrations.mindStep2'), t('integrations.mindStep3')],
    },
    brain: {
      title: t('integrations.brainTitle'),
      body: t('integrations.brainDetails'),
      steps: [t('integrations.brainStep1'), t('integrations.brainStep2'), t('integrations.brainStep3')],
    },
  };
  return details[key] || null;
}
