// Tiny fetch wrapper for the Flask REST API.
// In dev, Vite proxies /api → http://127.0.0.1:5000. In production Flask serves
// both the SPA and the API, so the default base URL is the current origin.
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'request_failed', aborted = false } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.aborted = aborted;
  }
}

async function request(path, { method = 'GET', body, clientId, signal, timeout = 15000 } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (clientId) headers['X-Client-ID'] = clientId;

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const err = payload?.error;
      throw new ApiError(err?.message || `Request failed (${response.status})`, {
        status: response.status,
        code: err?.code || 'request_failed',
      });
    }
    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.name === 'AbortError') {
      if (timedOut) {
        throw new ApiError('The request timed out. Please try again.', { code: 'timeout' });
      }
      throw new ApiError('Request cancelled.', { code: 'aborted', aborted: true });
    }
    throw new ApiError('Could not reach the assistant service. Check your connection and try again.', {
      code: 'network_error',
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export const api = {
  health: () => request('/api/health', { timeout: 8000 }),

  services: (lang, opts = {}) =>
    request(`/api/services?lang=${encodeURIComponent(lang)}`, { timeout: 12000, ...opts }),

  service: (lang, serviceId, opts = {}) =>
    request(`/api/services/${encodeURIComponent(serviceId)}?lang=${encodeURIComponent(lang)}`, {
      timeout: 12000,
      ...opts,
    }),

  chat: ({ message, language, sessionId, clientId, signal }) =>
    request('/api/chat', {
      method: 'POST',
      clientId,
      signal,
      timeout: 45000,
      body: { message, language, session_id: sessionId || undefined },
    }),

  // Upload a short recorded voice question (base64 WAV) for server-side
  // transcription. Resolves to { transcript, language, provider, ... }.
  transcribe: ({ audio, language, signal }) =>
    request('/api/speech/transcribe', {
      method: 'POST',
      signal,
      timeout: 60000,
      body: { audio, language },
    }),

  sessions: ({ clientId, limit = 10 }) =>
    request(`/api/sessions?limit=${encodeURIComponent(limit)}`, { clientId, timeout: 12000 }),

  session: ({ sessionId, clientId }) =>
    request(`/api/sessions/${encodeURIComponent(sessionId)}`, { clientId, timeout: 12000 }),

  deleteSession: ({ sessionId, clientId }) =>
    request(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      clientId,
      timeout: 12000,
    }),

  clearSessions: ({ clientId }) =>
    request('/api/sessions', { method: 'DELETE', clientId, timeout: 12000 }),
};
