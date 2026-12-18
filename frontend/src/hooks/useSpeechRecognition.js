import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

// Voice input is captured in the browser with getUserMedia + Web Audio
// (16 kHz mono 16-bit PCM WAV) and transcribed by the app's own server
// (POST /api/speech/transcribe). Unlike the browser's built-in
// SpeechRecognition engine — which silently hangs in some browsers/embedded
// webviews and depends on a vendor service — this works anywhere the
// microphone works and gives precise, localized errors when it does not.

const TARGET_RATE = 16000;
const SPEECH_RMS_THRESHOLD = 0.012;
const SILENCE_STOP_MS = 1500;
const NO_SPEECH_TIMEOUT_MS = 8000;
const MAX_RECORD_MS = 15000;
const MIN_RECORD_SECONDS = 0.3;
const WORKLET_NAME = 'janvaani-pcm-capture';

// Inline AudioWorklet processor: batches mono float samples (~43 ms at 48 kHz)
// and posts them to the main thread. Kept as a string so no extra network
// request is needed; ScriptProcessorNode is used as a fallback.
const WORKLET_SOURCE = `
class JanvaaniPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batch = new Float32Array(2048);
    this.length = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const take = Math.min(channel.length - offset, this.batch.length - this.length);
      this.batch.set(channel.subarray(offset, offset + take), this.length);
      this.length += take;
      offset += take;
      if (this.length === this.batch.length) {
        this.port.postMessage(this.batch.slice());
        this.length = 0;
      }
    }
    return true;
  }
}
registerProcessor('${WORKLET_NAME}', JanvaaniPcmCapture);
`;

function isInsecureContext() {
  return typeof window !== 'undefined' && window.isSecureContext === false;
}

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function stopStream(stream) {
  try {
    stream?.getTracks?.().forEach((track) => track.stop());
  } catch {
    /* ignore */
  }
}

function mapMediaError(error) {
  const name = (error && error.name) || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'permission';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError' ||
    name === 'ConstraintNotSatisfiedError'
  ) {
    return 'nomicrophone';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'micbusy';
  }
  if (name === 'TypeError' || name === 'NotSupportedError') return 'unsupported';
  return 'generic';
}

function mapApiError(error) {
  if (!error || error.aborted) return null;
  const code = error.code || '';
  const status = Number(error.status) || 0;
  if (code === 'speech_not_recognized' || code === 'audio_too_short' || code === 'nospeech') {
    return 'nospeech';
  }
  if (code === 'network_error') return 'network';
  if (code === 'timeout') return 'timeout';
  if (code === 'speech_unavailable' || code === 'request_failed' || status >= 500) {
    return 'service';
  }
  if (status === 408) return 'timeout';
  if (status === 0) return 'network';
  if (status === 413) return 'service';
  return 'generic';
}

function downsampleTo16k(chunks, inputRate) {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  if (total === 0) return new Float32Array(0);

  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  if (!inputRate || inputRate === TARGET_RATE) return merged;

  const rate = Math.max(8000, Math.floor(inputRate));
  if (rate > TARGET_RATE) {
    // Averaging a window acts as a simple low-pass filter before decimation.
    const ratio = rate / TARGET_RATE;
    const windowSize = Math.max(1, Math.round(ratio));
    const outLength = Math.max(1, Math.floor(total / ratio));
    const out = new Float32Array(outLength);
    for (let i = 0; i < outLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(total, start + windowSize);
      let sum = 0;
      for (let j = start; j < end; j += 1) sum += merged[j];
      out[i] = end > start ? sum / (end - start) : 0;
    }
    return out;
  }

  // Upsampling (rare: 8 kHz microphones) with linear interpolation.
  const ratio = TARGET_RATE / rate;
  const outLength = Math.max(1, Math.floor(total * ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const position = i / ratio;
    const index = Math.floor(position);
    const next = Math.min(total - 1, index + 1);
    const frac = position - index;
    out[i] = merged[index] * (1 - frac) + merged[next] * frac;
  }
  return out;
}

function encodeWav(samples) {
  const bytesPerSample = 2;
  const buffer = new ArrayBuffer(44 + samples.length * bytesPerSample);
  const view = new DataView(buffer);
  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * bytesPerSample, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, samples.length * bytesPerSample, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }
  return buffer;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Voice input hook: records a short voice question and returns its transcript.
 *
 * Returned state:
 * - `supported`    : this browser can capture audio in the current context.
 * - `listening`    : microphone is being recorded (tap the mic to finish).
 * - `transcribing` : recording is being transcribed on the server.
 * - `start()` / `stop()` / `abort()`.
 *
 * Recording finishes automatically after ~1.5 s of trailing silence, after
 * 15 s maximum, or when `stop()` is called. Errors map to translation keys in
 * `t.speech`: permission, nomicrophone, micbusy, nospeech, network, timeout,
 * service, insecure, unsupported, generic.
 */
export function useSpeechRecognition({ lang, onFinal, onInterim, onError, onListeningChange }) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const cbRef = useRef({});
  cbRef.current = { onFinal, onInterim, onError, onListeningChange };
  const langRef = useRef(lang);
  langRef.current = lang;

  const sessionRef = useRef(null);
  const uploadRef = useRef(null);
  const transcribingRef = useRef(false);
  const listeningRef = useRef(false);

  const setActive = useCallback((value) => {
    if (listeningRef.current === value) return;
    listeningRef.current = value;
    setListening(value);
    cbRef.current.onListeningChange?.(value);
  }, []);

  const setBusy = useCallback((value) => {
    if (transcribingRef.current === value) return;
    transcribingRef.current = value;
    setTranscribing(value);
  }, []);

  const cleanupSession = useCallback((session) => {
    if (!session || session.cleaned) return;
    session.cleaned = true;
    if (session.noSpeechTimer) {
      window.clearTimeout(session.noSpeechTimer);
      session.noSpeechTimer = null;
    }
    if (session.monitorTimer) {
      window.clearInterval(session.monitorTimer);
      session.monitorTimer = null;
    }
    if (session.workletNode) {
      try {
        session.workletNode.port.onmessage = null;
        session.workletNode.port.close();
      } catch {
        /* ignore */
      }
      try {
        session.workletNode.disconnect();
      } catch {
        /* ignore */
      }
      session.workletNode = null;
    }
    if (session.processor) {
      try {
        session.processor.onaudioprocess = null;
        session.processor.disconnect();
      } catch {
        /* ignore */
      }
      session.processor = null;
    }
    try {
      session.source?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      session.sink?.disconnect();
    } catch {
      /* ignore */
    }
    session.source = null;
    session.sink = null;
    stopStream(session.stream);
    session.stream = null;
    const ctx = session.audioContext;
    session.audioContext = null;
    if (ctx && ctx.state !== 'closed') {
      try {
        const closing = ctx.close();
        if (closing && typeof closing.catch === 'function') closing.catch(() => {});
      } catch {
        /* ignore */
      }
    }
  }, []);

  const runTranscription = useCallback(
    async (session, wavBuffer) => {
      const controller = new AbortController();
      uploadRef.current = controller;
      setBusy(true);
      cbRef.current.onInterim?.('');
      try {
        const audio = arrayBufferToBase64(wavBuffer);
        const data = await api.transcribe({
          audio,
          language: session.lang,
          signal: controller.signal,
        });
        if (controller.signal.aborted || uploadRef.current !== controller) return;
        uploadRef.current = null;
        setBusy(false);
        const text = String(data?.transcript || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!text) {
          cbRef.current.onError?.('nospeech');
          return;
        }
        cbRef.current.onFinal?.(text);
      } catch (error) {
        if (controller.signal.aborted || uploadRef.current !== controller) return;
        uploadRef.current = null;
        setBusy(false);
        const code = mapApiError(error);
        if (code) cbRef.current.onError?.(code);
      }
    },
    [setBusy],
  );

  const finishSession = useCallback(
    (session, reason) => {
      if (!session || session.finished) return;
      session.finished = true;
      cleanupSession(session);
      if (sessionRef.current === session) sessionRef.current = null;
      setActive(false);

      if (reason === 'abort') return;

      if (reason === 'nospeech') {
        cbRef.current.onInterim?.('');
        cbRef.current.onError?.('nospeech');
        return;
      }

      let sampleCount = 0;
      for (const chunk of session.chunks) sampleCount += chunk.length;
      const inputRate = session.sampleRate || 48000;

      if (sampleCount === 0) {
        cbRef.current.onError?.('nospeech');
        return;
      }

      const pcm = downsampleTo16k(session.chunks, inputRate);
      session.chunks = [];
      const enoughAudio =
        sampleCount / inputRate >= MIN_RECORD_SECONDS &&
        pcm.length >= Math.floor(TARGET_RATE * MIN_RECORD_SECONDS);
      if (!enoughAudio) {
        cbRef.current.onError?.('nospeech');
        return;
      }

      runTranscription(session, encodeWav(pcm));
    },
    [cleanupSession, runTranscription, setActive],
  );

  const failSession = useCallback(
    (session, code) => {
      if (session) {
        if (session.finished) return;
        session.finished = true;
        cleanupSession(session);
        if (sessionRef.current === session) sessionRef.current = null;
      }
      setActive(false);
      cbRef.current.onInterim?.('');
      cbRef.current.onError?.(code);
    },
    [cleanupSession, setActive],
  );

  const beginCapture = useCallback(
    async (session, AudioCtor) => {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (error) {
        if (session.finished || sessionRef.current !== session) return;
        failSession(session, mapMediaError(error));
        return;
      }

      if (session.finished || sessionRef.current !== session) {
        stopStream(stream);
        return;
      }
      session.stream = stream;

      let audioContext;
      try {
        audioContext = new AudioCtor();
      } catch {
        failSession(session, 'unsupported');
        return;
      }
      session.audioContext = audioContext;

      try {
        if (audioContext.state === 'suspended') await audioContext.resume();
        if (session.finished) return;

        const source = audioContext.createMediaStreamSource(stream);
        session.source = source;
        session.sampleRate = audioContext.sampleRate || 48000;

        // Zero-gain sink keeps the audio graph pulling without echoing the mic.
        const sink = audioContext.createGain();
        sink.gain.value = 0;
        sink.connect(audioContext.destination);
        session.sink = sink;

        const onChunk = (chunk) => {
          if (session.finished) return;
          session.chunks.push(chunk);
          let sum = 0;
          for (let i = 0; i < chunk.length; i += 2) {
            const value = chunk[i];
            sum += value * value;
          }
          const rms = Math.sqrt(sum / Math.max(1, chunk.length / 2));
          if (rms >= SPEECH_RMS_THRESHOLD) {
            if (!session.heardSpeech) {
              session.heardSpeech = true;
              if (session.noSpeechTimer) {
                window.clearTimeout(session.noSpeechTimer);
                session.noSpeechTimer = null;
              }
            }
            session.lastVoiceAt = performance.now();
          }
        };

        let workletReady = false;
        if (typeof AudioWorkletNode !== 'undefined' && audioContext.audioWorklet) {
          let url = null;
          try {
            url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
            await audioContext.audioWorklet.addModule(url);
            if (session.finished) return;
            const node = new AudioWorkletNode(audioContext, WORKLET_NAME, {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              channelCount: 1,
              channelCountMode: 'explicit',
            });
            node.port.onmessage = (event) => {
              const data = event.data;
              if (data && typeof data !== 'string' && typeof data.length === 'number') {
                onChunk(data instanceof Float32Array ? data : new Float32Array(data));
              }
            };
            source.connect(node);
            node.connect(sink);
            session.workletNode = node;
            workletReady = true;
          } catch {
            workletReady = false;
          } finally {
            if (url) {
              try {
                URL.revokeObjectURL(url);
              } catch {
                /* ignore */
              }
            }
          }
        }

        if (!workletReady) {
          if (session.finished) return;
          if (typeof audioContext.createScriptProcessor !== 'function') {
            failSession(session, 'unsupported');
            return;
          }
          const processor = audioContext.createScriptProcessor(4096, 1, 1);
          processor.onaudioprocess = (event) => {
            const data = event.inputBuffer.getChannelData(0);
            onChunk(new Float32Array(data));
          };
          source.connect(processor);
          processor.connect(sink);
          session.processor = processor;
        }

        if (session.finished) return;
        session.startedAt = performance.now();
        session.lastVoiceAt = session.startedAt;

        session.noSpeechTimer = window.setTimeout(() => {
          if (session.finished) return;
          finishSession(session, 'nospeech');
        }, NO_SPEECH_TIMEOUT_MS);

        session.monitorTimer = window.setInterval(() => {
          if (session.finished) return;
          const now = performance.now();
          if (now - session.startedAt >= MAX_RECORD_MS) {
            finishSession(session, 'max');
            return;
          }
          if (session.heardSpeech && now - session.lastVoiceAt >= SILENCE_STOP_MS) {
            finishSession(session, 'silence');
          }
        }, 100);
      } catch {
        if (!session.finished) failSession(session, 'unsupported');
      }
    },
    [failSession, finishSession],
  );

  const start = useCallback(() => {
    if (sessionRef.current || uploadRef.current || transcribingRef.current) return false;
    if (isInsecureContext()) {
      cbRef.current.onError?.('insecure');
      return false;
    }
    const AudioCtor = getAudioContextCtor();
    if (!AudioCtor || !navigator.mediaDevices?.getUserMedia) {
      cbRef.current.onError?.('unsupported');
      return false;
    }

    const session = {
      lang: langRef.current,
      chunks: [],
      sampleRate: 48000,
      startedAt: 0,
      lastVoiceAt: 0,
      heardSpeech: false,
      finished: false,
      cleaned: false,
      stream: null,
      audioContext: null,
      source: null,
      sink: null,
      workletNode: null,
      processor: null,
      noSpeechTimer: null,
      monitorTimer: null,
    };
    sessionRef.current = session;
    setActive(true);
    beginCapture(session, AudioCtor);
    return true;
  }, [beginCapture, setActive]);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    // If the mic has not started yet (permission prompt still open), cancel
    // quietly; otherwise transcribe what has been captured.
    finishSession(session, session.startedAt > 0 ? 'manual' : 'abort');
  }, [finishSession]);

  const abort = useCallback(() => {
    const controller = uploadRef.current;
    uploadRef.current = null;
    if (controller) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }
    setBusy(false);
    const session = sessionRef.current;
    if (session) finishSession(session, 'abort');
    setActive(false);
    cbRef.current.onInterim?.('');
  }, [finishSession, setActive, setBusy]);

  // If the language changes mid-recording, cancel the old session.
  const firstLangRef = useRef(lang);
  useEffect(() => {
    if (firstLangRef.current === lang) return;
    firstLangRef.current = lang;
    if (sessionRef.current || uploadRef.current) abort();
  }, [lang, abort]);

  useEffect(
    () => () => {
      const controller = uploadRef.current;
      uploadRef.current = null;
      if (controller) {
        try {
          controller.abort();
        } catch {
          /* ignore */
        }
      }
      const session = sessionRef.current;
      sessionRef.current = null;
      if (session && !session.finished) {
        session.finished = true;
        cleanupSession(session);
      }
    },
    [cleanupSession],
  );

  const supported =
    Boolean(getAudioContextCtor()) &&
    typeof navigator !== 'undefined' &&
    (isInsecureContext() || Boolean(navigator.mediaDevices?.getUserMedia));

  return { supported, listening, transcribing, start, stop, abort };
}
