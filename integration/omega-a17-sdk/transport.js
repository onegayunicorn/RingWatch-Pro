/**
 * Small fetch helpers used by Omega A17 clients.
 * All helpers are browser-safe and never throw.
 *
 * @typedef {{ ok: boolean, status?: number, data?: any, error?: string }} TransportResult
 */

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @param {number} [timeoutMs]
 * @returns {Promise<TransportResult>}
 */
export async function safeFetchJson(url, init = {}, timeoutMs = 1500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!response.ok) {
      return { ok: false, status: response.status, data, error: `HTTP ${response.status}` };
    }
    return { ok: true, status: response.status, data };
  } catch (error) {
    return {
      ok: false,
      error: error?.name === 'AbortError' ? 'timeout' : (error?.message || 'network_error'),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {string} baseUrl
 * @param {string} path
 * @returns {string}
 */
export function joinUrl(baseUrl, path) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const suffix = String(path || '').replace(/^\/+/, '');
  return `${base}/${suffix}`;
}

/**
 * @param {any} value
 * @returns {string}
 */
export function shortError(value) {
  if (value?.error) return String(value.error);
  if (value?.message) return String(value.message);
  return 'unavailable';
}
