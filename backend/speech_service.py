"""Server-side speech-to-text for voice input.

The browser records a short voice question (16 kHz mono WAV) and uploads it to
``POST /api/speech/transcribe``. Transcription happens on this server through
one or more interchangeable providers, tried in order until one succeeds:

* ``google`` - Google Web Speech recognizer through the ``SpeechRecognition``
  package (online, no API key needed, strong Indic-language support).
* ``api``    - any OpenAI-compatible ``/audio/transcriptions`` endpoint (for
  example OpenAI Whisper or Groq) when ``STT_API_KEY`` is configured, or when
  the configured AI provider is a known transcription host.
* ``local``  - ``faster-whisper`` running on this machine (offline fallback;
  the model is downloaded on first use).

Audio is parsed in memory only: it is never written to disk or stored in the
database, and provider keys stay on the server.
"""
from __future__ import annotations

import array
import base64
import binascii
import importlib.util
import io
import logging
import sys
import threading
import time
import wave
from typing import Any

import requests

logger = logging.getLogger(__name__)

DEFAULT_BCP47 = {
    "en": "en-IN",
    "hi": "hi-IN",
    "kn": "kn-IN",
    "ta": "ta-IN",
    "te": "te-IN",
    "ml": "ml-IN",
}

MIN_AUDIO_SECONDS = 0.2
MAX_TRANSCRIPT_CHARS = 1000
# int16 RMS threshold below which a recording is treated as silence.
# Conversational speech is typically 500-8000; anything under ~30 is silence.
SILENCE_RMS_THRESHOLD = 30.0

PROVIDER_MODES = ("google", "api", "local")


class AudioValidationError(Exception):
    """The uploaded audio payload is malformed or outside accepted bounds."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class SpeechUnavailableError(Exception):
    """No transcription provider was able to process the recording."""

    code = "speech_unavailable"
    message = (
        "Voice transcription is temporarily unavailable. "
        "Please try again or type your question."
    )


class SpeechNotRecognizedError(Exception):
    """A provider processed the audio but heard no understandable speech."""

    code = "speech_not_recognized"
    message = (
        "I could not understand the recording. "
        "Please tap the mic and speak clearly, or type your question."
    )


class _ProviderFailed(Exception):
    """The provider errored (network, HTTP error, timeout, bad response)."""


class _ProviderUnavailable(Exception):
    """The provider is not installed or not configured."""


class _ProviderNotRecognized(Exception):
    """The provider responded but could not recognise speech."""


# Local faster-whisper models are heavy to load, so keep one per configuration.
_LOCAL_MODEL_LOCK = threading.Lock()
_LOCAL_MODELS: dict[tuple[str, str, str, str], Any] = {}


def _rms_int16(pcm: bytes) -> float:
    if not pcm:
        return 0.0
    try:
        import audioop

        return float(audioop.rms(pcm, 2))
    except Exception:  # pragma: no cover - audioop-lts normally provides it
        count = len(pcm) // 2
        if count == 0:
            return 0.0
        samples = array.array("h")
        samples.frombytes(pcm[: count * 2])
        if sys.byteorder != "little":
            samples.byteswap()
        return (sum(sample * sample for sample in samples) / count) ** 0.5


def _clean_transcript(text: Any) -> str:
    if not isinstance(text, str):
        return ""
    cleaned = " ".join(text.replace("\r", " ").replace("\n", " ").split())
    return cleaned[:MAX_TRANSCRIPT_CHARS].strip()


def _package_installed(module_name: str) -> bool:
    try:
        return importlib.util.find_spec(module_name) is not None
    except (ImportError, ValueError):
        return False


class SpeechToTextService:
    """Records are validated here and transcribed by the first working provider."""

    def __init__(self, config: dict[str, Any], bcp47_by_code: dict[str, str] | None = None):
        self.provider = (config.get("STT_PROVIDER") or "auto").strip().lower()
        self.google_key = (config.get("STT_GOOGLE_KEY") or "").strip()
        self.google_timeout = float(config.get("STT_GOOGLE_TIMEOUT_SECONDS") or 8)

        self.stt_api_key = (config.get("STT_API_KEY") or "").strip()
        self.stt_api_base_url = (config.get("STT_API_BASE_URL") or "").strip().rstrip("/")
        self.ai_api_key = (config.get("AI_API_KEY") or "").strip()
        self.ai_api_base_url = (config.get("AI_API_BASE_URL") or "").strip().rstrip("/")
        self.api_model = (config.get("STT_API_MODEL") or "whisper-1").strip() or "whisper-1"
        self.api_timeout = float(config.get("STT_API_TIMEOUT_SECONDS") or 25)

        self.local_model = (config.get("STT_LOCAL_MODEL") or "small").strip() or "small"
        self.local_model_dir = (config.get("STT_LOCAL_MODEL_DIR") or "").strip()
        self.local_compute_type = (
            (config.get("STT_LOCAL_COMPUTE_TYPE") or "int8").strip() or "int8"
        )
        self.local_device = "cpu"
        self.local_timeout = float(config.get("STT_LOCAL_TIMEOUT_SECONDS") or 25)

        self.max_seconds = float(config.get("STT_MAX_AUDIO_SECONDS") or 30)
        self.max_audio_bytes = int(config.get("SPEECH_MAX_AUDIO_BYTES") or 4 * 1024 * 1024)
        self.bcp47 = {**DEFAULT_BCP47, **(bcp47_by_code or {})}

    # ------------------------------------------------------------ providers
    def _api_credentials(self) -> tuple[str, str]:
        """Return (key, base_url) for an OpenAI-compatible transcription API."""
        if self.stt_api_key:
            base = (
                self.stt_api_base_url
                or self.ai_api_base_url
                or "https://api.openai.com/v1"
            )
            return self.stt_api_key, base
        # Reuse the answer-AI provider only when it is known to expose
        # /audio/transcriptions (OpenAI and Groq do; OpenRouter does not).
        if self.ai_api_key and self.ai_api_base_url:
            if "api.openai.com" in self.ai_api_base_url or "api.groq.com" in self.ai_api_base_url:
                return self.ai_api_key, self.stt_api_base_url or self.ai_api_base_url
        return "", ""

    def provider_order(self) -> list[str]:
        mode = self.provider
        if mode in ("off", "none", "disabled", "false", "0"):
            return []
        if mode in ("", "auto"):
            order = ["google"]
            if self._api_credentials()[0]:
                order.append("api")
            order.append("local")
            return order
        order: list[str] = []
        for item in mode.split(","):
            name = item.strip().lower()
            if name in PROVIDER_MODES and name not in order:
                order.append(name)
        return order

    def describe(self) -> dict[str, Any]:
        """Non-secret summary for /api/health and startup logs."""
        order = self.provider_order()
        google_ok = _package_installed("speech_recognition")
        local_ok = _package_installed("faster_whisper")
        api_configured = bool(self._api_credentials()[0])
        providers = []
        for name in order:
            if name == "google" and not google_ok:
                continue
            if name == "api" and not api_configured:
                continue
            if name == "local" and not local_ok:
                continue
            providers.append(name)
        return {
            "available": bool(providers),
            "providers": providers,
            "google_package": google_ok,
            "local_package": local_ok,
            "api_configured": api_configured,
        }

    # -------------------------------------------------------- audio parsing
    def decode_audio_base64(self, audio: str) -> bytes:
        value = (audio or "").strip()
        if value[:5].lower() == "data:" and "," in value:
            value = value.split(",", 1)[1]
        try:
            return base64.b64decode(value, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise AudioValidationError(
                "invalid_audio", "The audio data is not valid base64."
            ) from exc

    def parse_wav(self, data: bytes) -> dict[str, Any]:
        if not data or len(data) < 44:
            raise AudioValidationError(
                "invalid_audio", "The audio recording is empty or not a valid WAV file."
            )
        if len(data) > self.max_audio_bytes:
            raise AudioValidationError(
                "audio_too_large", "The audio recording is too large."
            )
        try:
            with wave.open(io.BytesIO(data), "rb") as wav:
                channels = wav.getnchannels()
                width = wav.getsampwidth()
                rate = wav.getframerate()
                frames = wav.getnframes()
                comptype = wav.getcomptype()
                pcm = wav.readframes(frames)
        except (wave.Error, EOFError, ValueError) as exc:
            raise AudioValidationError(
                "invalid_audio", "The audio recording is not a valid WAV file."
            ) from exc
        if comptype != "NONE" or width != 2 or channels != 1:
            raise AudioValidationError(
                "invalid_audio", "Audio must be uncompressed 16-bit mono PCM."
            )
        if len(pcm) < frames * channels * width:
            raise AudioValidationError(
                "invalid_audio", "The audio recording is truncated or not a valid WAV file."
            )
        if rate < 8000 or rate > 48000:
            raise AudioValidationError(
                "invalid_audio", "Audio sample rate must be between 8000 and 48000 Hz."
            )
        duration = frames / float(rate) if rate else 0.0
        if not pcm or duration < MIN_AUDIO_SECONDS:
            raise AudioValidationError(
                "audio_too_short",
                "The recording is too short. Tap the mic and speak your question.",
            )
        if duration > self.max_seconds:
            raise AudioValidationError(
                "audio_too_long",
                f"Recordings longer than {int(self.max_seconds)} seconds are not supported.",
            )
        pcm = pcm[: frames * 2]
        return {"pcm": pcm, "rate": rate, "frames": frames, "duration": duration}

    # ---------------------------------------------------------- transcription
    def transcribe_wav(self, wav_bytes: bytes, language: str) -> dict[str, Any]:
        started = time.perf_counter()
        info = self.parse_wav(wav_bytes)
        if _rms_int16(info["pcm"]) < SILENCE_RMS_THRESHOLD:
            raise SpeechNotRecognizedError()

        providers = self.provider_order()
        if not providers:
            raise SpeechUnavailableError()

        attempts: list[dict[str, Any]] = []
        any_not_recognized = False
        for name in providers:
            attempt_started = time.perf_counter()
            try:
                text = self._call_provider(name, wav_bytes, info, language)
            except _ProviderNotRecognized:
                attempts.append(
                    {
                        "provider": name,
                        "ok": False,
                        "error": "not_recognized",
                        "latency_ms": round((time.perf_counter() - attempt_started) * 1000, 1),
                    }
                )
                any_not_recognized = True
                continue
            except _ProviderUnavailable as exc:
                attempts.append(
                    {
                        "provider": name,
                        "ok": False,
                        "error": "unavailable",
                        "latency_ms": round((time.perf_counter() - attempt_started) * 1000, 1),
                    }
                )
                logger.warning("STT provider %s unavailable: %s", name, str(exc)[:200])
                continue
            except _ProviderFailed as exc:
                attempts.append(
                    {
                        "provider": name,
                        "ok": False,
                        "error": "provider_error",
                        "latency_ms": round((time.perf_counter() - attempt_started) * 1000, 1),
                    }
                )
                logger.warning("STT provider %s failed: %s", name, str(exc)[:200])
                continue
            except Exception as exc:  # defensive: a broken provider must not 500
                attempts.append(
                    {
                        "provider": name,
                        "ok": False,
                        "error": "provider_error",
                        "latency_ms": round((time.perf_counter() - attempt_started) * 1000, 1),
                    }
                )
                logger.warning(
                    "STT provider %s raised %s", name, exc.__class__.__name__
                )
                continue

            cleaned = _clean_transcript(text)
            if not cleaned:
                attempts.append(
                    {
                        "provider": name,
                        "ok": False,
                        "error": "not_recognized",
                        "latency_ms": round((time.perf_counter() - attempt_started) * 1000, 1),
                    }
                )
                any_not_recognized = True
                continue

            latency_ms = round((time.perf_counter() - started) * 1000, 1)
            attempts.append(
                {
                    "provider": name,
                    "ok": True,
                    "latency_ms": round((time.perf_counter() - attempt_started) * 1000, 1),
                }
            )
            logger.info(
                "STT ok | lang=%s | provider=%s | audio=%.2fs | total=%sms",
                language,
                name,
                info["duration"],
                latency_ms,
            )
            return {
                "text": cleaned,
                "language": language,
                "provider": name,
                "duration_seconds": round(info["duration"], 2),
                "latency_ms": latency_ms,
                "attempts": attempts,
            }

        if any_not_recognized:
            raise SpeechNotRecognizedError()
        raise SpeechUnavailableError()

    def _call_provider(
        self, name: str, wav_bytes: bytes, info: dict[str, Any], language: str
    ) -> str:
        if name == "google":
            return self._transcribe_google(info["pcm"], info["rate"], language)
        if name == "api":
            return self._transcribe_api(wav_bytes, language)
        if name == "local":
            return self._transcribe_local(info["pcm"], info["rate"], language)
        raise _ProviderUnavailable(f"Unknown provider: {name}")

    def _transcribe_google(self, pcm: bytes, rate: int, language: str) -> str:
        try:
            import speech_recognition as sr
        except Exception as exc:
            raise _ProviderUnavailable("SpeechRecognition package is not installed") from exc

        recognizer = sr.Recognizer()
        recognizer.operation_timeout = self.google_timeout
        bcp47 = self.bcp47.get(language, DEFAULT_BCP47.get(language, "en-IN"))
        audio = sr.AudioData(pcm, rate, 2)
        try:
            text = recognizer.recognize_google(
                audio, key=self.google_key or None, language=bcp47
            )
        except sr.UnknownValueError as exc:
            raise _ProviderNotRecognized() from exc
        except sr.RequestError as exc:
            raise _ProviderFailed(str(exc)) from exc
        except Exception as exc:
            raise _ProviderFailed(exc.__class__.__name__) from exc
        if not isinstance(text, str):
            raise _ProviderNotRecognized()
        return text

    def _transcribe_api(self, wav_bytes: bytes, language: str) -> str:
        key, base = self._api_credentials()
        if not key:
            raise _ProviderUnavailable("No transcription API key is configured")
        base = base.rstrip("/")
        if base.endswith("/audio/transcriptions"):
            endpoint = base
        else:
            endpoint = f"{base}/audio/transcriptions"
        headers = {"Authorization": f"Bearer {key}"}
        data = {
            "model": self.api_model,
            "language": language,
            "response_format": "json",
        }
        try:
            response = requests.post(
                endpoint,
                headers=headers,
                files={"file": ("voice.wav", wav_bytes, "audio/wav")},
                data=data,
                timeout=(3.05, self.api_timeout),
            )
        except requests.RequestException as exc:
            raise _ProviderFailed(exc.__class__.__name__) from exc
        if response.status_code != 200:
            raise _ProviderFailed(f"HTTP {response.status_code}")
        try:
            payload = response.json()
        except ValueError as exc:
            raise _ProviderFailed("invalid JSON response") from exc
        if not isinstance(payload, dict):
            raise _ProviderFailed("unexpected response shape")
        text = payload.get("text")
        if not isinstance(text, str):
            raise _ProviderNotRecognized()
        return text

    def _transcribe_local(self, pcm: bytes, rate: int, language: str) -> str:
        try:
            import numpy as np
            from faster_whisper import WhisperModel
        except Exception as exc:
            raise _ProviderUnavailable("faster-whisper is not installed") from exc

        key = (
            self.local_model,
            self.local_compute_type,
            self.local_model_dir,
            self.local_device,
        )
        model = _LOCAL_MODELS.get(key)
        if model is None:
            with _LOCAL_MODEL_LOCK:
                model = _LOCAL_MODELS.get(key)
                if model is None:
                    try:
                        model = WhisperModel(
                            self.local_model,
                            device=self.local_device,
                            compute_type=self.local_compute_type,
                            download_root=self.local_model_dir or None,
                        )
                    except Exception as exc:
                        raise _ProviderUnavailable(
                            f"could not load local model: {exc}"
                        ) from exc
                    _LOCAL_MODELS[key] = model

        samples = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        if rate != 16000 and samples.size > 1:
            duration = samples.size / float(rate)
            target_n = int(round(duration * 16000))
            x_old = np.linspace(0.0, duration, samples.size, endpoint=False)
            x_new = np.linspace(0.0, duration, target_n, endpoint=False)
            samples = np.interp(x_new, x_old, samples).astype(np.float32)
        deadline = time.monotonic() + self.local_timeout
        try:
            segments, _info = model.transcribe(
                samples,
                language=language,
                beam_size=1,
                vad_filter=True,
                condition_on_previous_text=False,
                without_timestamps=True,
            )
            parts: list[str] = []
            for segment in segments:
                parts.append(segment.text.strip())
                if time.monotonic() > deadline:
                    raise _ProviderFailed("local transcription timed out")
            text = " ".join(part for part in parts if part).strip()
        except _ProviderFailed:
            raise
        except Exception as exc:
            raise _ProviderFailed(exc.__class__.__name__) from exc
        if not text:
            raise _ProviderNotRecognized()
        return text
