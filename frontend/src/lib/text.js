// Text helpers shared by chat rendering, speech synthesis and history views.

/** Convert a markdown-lite assistant answer into natural text for TTS. */
export function toSpeakable(markdown) {
  let text = String(markdown || '');
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // URLs are hard to speak naturally; helpline numbers are kept.
  text = text.replace(/https?:\/\/\S+/g, ' ').replace(/\bwww\.\S+/g, ' ');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/[*_`#>]+/g, ' ');
  text = text.replace(/^\s*[-•]\s+/gm, '');
  text = text.replace(/^\s*(\d+)[.)]\s+/gm, '$1. ');
  // Strip emoji / pictographs (keeps Indic letters, digits and punctuation).
  text = text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

/** Split text into speakable chunks (some browsers cut off long utterances). */
export function splitForSpeech(text, maxLength = 170) {
  const source = String(text || '').trim();
  if (!source) return [];
  const pieces = source.match(/[^.!?।॥\n]+[.!?।॥]*\s*/g) || [source];
  const chunks = [];
  let current = '';

  const flushLong = (piece) => {
    let rest = piece.trim();
    while (rest.length > maxLength) {
      let cut = rest.lastIndexOf(' ', maxLength);
      if (cut < maxLength * 0.5) cut = maxLength;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    return rest;
  };

  for (const raw of pieces) {
    const piece = raw.replace(/\s+/g, ' ').trim();
    if (!piece) continue;
    const candidate = current ? `${current} ${piece}` : piece;
    if (candidate.length <= maxLength) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = piece.length > maxLength ? flushLong(piece) : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

/** Locale-aware clock time such as "6:42 pm" for message timestamps. */
export function formatClock(iso, locale = 'en-IN') {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

/** Format an integer count for labels like "4 messages". */
export function formatCount(value, locale = 'en-IN') {
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return String(value);
  }
}

/** Build a friendly display domain from a URL (e.g. "uidai.gov.in"). */
export function prettyHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return String(url || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  }
}
