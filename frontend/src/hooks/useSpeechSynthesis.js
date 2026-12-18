import { useCallback, useEffect, useRef, useState } from 'react';
import { getLanguage } from '../i18n/languages.js';
import { splitForSpeech, toSpeakable } from '../lib/text.js';

function normalizeTag(tag) {
  return String(tag || '').replace('_', '-').toLowerCase();
}

/** Choose the best installed voice for a locale, or null to use the engine default. */
export function pickVoice(bcp47, code) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const target = normalizeTag(bcp47);
  const exact = voices.find((voice) => normalizeTag(voice.lang) === target);
  if (exact) return exact;
  const base = normalizeTag(code || String(bcp47).split('-')[0]);
  const same = voices.filter((voice) => normalizeTag(voice.lang).split('-')[0] === base);
  if (!same.length) return null;
  if (base === 'en') {
    for (const preferred of ['en-in', 'en-gb', 'en-us', 'en-au']) {
      const hit = same.find((voice) => normalizeTag(voice.lang) === preferred);
      if (hit) return hit;
    }
  }
  return same.find((voice) => voice.localService) || same[0];
}

/**
 * Speech Synthesis wrapper with sentence chunking, voice selection, safe
 * cancellation and start/end callbacks for the 3D stage state machine.
 */
export function useSpeechSynthesis({ onStart, onEnd } = {}) {
  const supported =
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  const [speaking, setSpeaking] = useState(false);
  const tokenRef = useRef(0);
  const speakingRef = useRef(false);
  const timersRef = useRef(new Set());
  const cbRef = useRef({});
  cbRef.current = { onStart, onEnd };

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current.clear();
  }, []);

  const schedule = useCallback((fn, ms) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  const cancel = useCallback(() => {
    tokenRef.current += 1;
    clearTimers();
    const wasSpeaking = speakingRef.current;
    speakingRef.current = false;
    if (wasSpeaking) {
      setSpeaking(false);
      cbRef.current.onEnd?.();
    }
    if (supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }, [clearTimers, supported]);

  const speak = useCallback(
    (content, languageCode) => {
      if (!supported) return false;
      const chunks = splitForSpeech(toSpeakable(content));
      if (!chunks.length) return false;

      // Stop any current utterance without emitting a redundant end event.
      tokenRef.current += 1;
      clearTimers();
      speakingRef.current = false;
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }

      const token = tokenRef.current;
      const { bcp47 } = getLanguage(languageCode);
      let index = 0;
      let startedAny = false;

      // Enter the speaking state as soon as the reply is queued so the 3D
      // stage reacts instantly; `complete` always resets it, even when the
      // browser refuses to start audio.
      speakingRef.current = true;
      setSpeaking(true);
      cbRef.current.onStart?.();

      const complete = () => {
        if (token !== tokenRef.current) return;
        tokenRef.current += 1;
        clearTimers();
        if (speakingRef.current) {
          speakingRef.current = false;
          setSpeaking(false);
          cbRef.current.onEnd?.();
        }
      };

      const next = () => {
        if (token !== tokenRef.current) return;
        if (index >= chunks.length) {
          complete();
          return;
        }
        const chunk = chunks[index];
        index += 1;
        const utterance = new window.SpeechSynthesisUtterance(chunk);
        utterance.lang = bcp47;
        utterance.rate = 0.95;
        utterance.pitch = 1.02;
        utterance.volume = 1;
        const voice = pickVoice(bcp47, languageCode);
        if (voice) utterance.voice = voice;

        let advanced = false;
        let chunkStarted = false;

        const advance = (failed = false) => {
          if (advanced || token !== tokenRef.current) return;
          advanced = true;
          if (failed) complete();
          else schedule(next, 70);
        };

        utterance.onstart = () => {
          if (token !== tokenRef.current) return;
          chunkStarted = true;
          startedAny = true;
          // Guard against engines that never fire `end`.
          schedule(() => {
            if (!advanced && token === tokenRef.current) advance(true);
          }, Math.max(7000, chunk.length * 170 + 4000));
        };

        utterance.onend = () => advance(false);

        utterance.onerror = (event) => {
          const code = event?.error;
          if (code === 'interrupted' || code === 'canceled') return;
          if (
            code === 'not-allowed' ||
            code === 'synthesis-unavailable' ||
            code === 'voice-unavailable' ||
            code === 'language-unavailable' ||
            code === 'audio-busy' ||
            code === 'audio-hardware'
          ) {
            advance(true);
            return;
          }
          advance(false); // skip the chunk and continue
        };

        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          advance(true);
          return;
        }

        // If speech never starts (for example no voice is installed for the
        // language), don't leave the assistant stuck in "speaking".
        if (!startedAny) {
          schedule(() => {
            if (advanced || token !== tokenRef.current || chunkStarted) return;
            try {
              window.speechSynthesis.cancel();
            } catch {
              /* ignore */
            }
            advance(true);
          }, 3400);
        }
      };

      next();
      return true;
    },
    [clearTimers, schedule, supported],
  );

  useEffect(
    () => () => {
      tokenRef.current += 1;
      clearTimers();
      if (supported) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* ignore */
        }
      }
    },
    [clearTimers, supported],
  );

  return { supported, speaking, speak, cancel };
}
