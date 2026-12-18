const KEYS = {
  language: 'janvaani.language',
  clientId: 'janvaani.clientId',
  activeSession: 'janvaani.activeSession',
};

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* storage unavailable — ignore */
  }
}

function fallbackUuid() {
  // RFC 4122 v4 shape using crypto.getRandomValues when randomUUID is missing.
  const bytes = new Uint8Array(16);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex
    .slice(8, 10)
    .join('')}-${hex.slice(10, 16).join('')}`;
}

/** Stable anonymous per-browser identifier (sent as X-Client-ID). */
export function getClientId() {
  const existing = read(KEYS.clientId);
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
  const id = window.crypto?.randomUUID ? window.crypto.randomUUID() : fallbackUuid();
  write(KEYS.clientId, id);
  return id;
}

export const storage = {
  getLanguage: () => read(KEYS.language),
  setLanguage: (code) => write(KEYS.language, code),
  getActiveSession: () => read(KEYS.activeSession),
  setActiveSession: (id) => (id ? write(KEYS.activeSession, id) : remove(KEYS.activeSession)),
};
