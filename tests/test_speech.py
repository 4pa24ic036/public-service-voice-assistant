"""Voice transcription tests: WAV validation, provider cascade, offline fallback.

No real network calls or microphone access are needed: cloud recognizers are
mocked and the offline Whisper model is replaced with a small fake module.
"""
from __future__ import annotations

import array
import base64
import io
import math
import sys
import types
import wave

import pytest

from backend import speech_service as speech_module
from backend.speech_service import SpeechToTextService
from tests.conftest import make_app

LANGUAGES = ["en", "hi", "kn", "ta", "te", "ml"]
BCP47 = {
    "en": "en-IN",
    "hi": "hi-IN",
    "kn": "kn-IN",
    "ta": "ta-IN",
    "te": "te-IN",
    "ml": "ml-IN",
}


# ----------------------------------------------------------------- helpers
def make_wav(
    seconds=1.0,
    rate=16000,
    *,
    freq=440.0,
    amplitude=8000,
    channels=1,
    width=2,
    silent=False,
):
    """Build a genuine PCM WAV (sine tone, or silence) for tests."""
    frames = int(round(seconds * rate))
    if silent:
        raw = b"\x00" * (frames * channels * width)
    else:
        samples = array.array("h")
        for i in range(frames):
            value = int(amplitude * math.sin(2 * math.pi * freq * i / rate))
            for _ in range(channels):
                samples.append(value)
        if width == 2:
            raw = samples.tobytes()
        elif width == 1:
            raw = bytes(((sample >> 8) + 128) & 0xFF for sample in samples)
        else:  # pragma: no cover
            raise ValueError(width)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(width)
        wav.setframerate(rate)
        wav.writeframes(raw)
    return buffer.getvalue()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def speech_test_app(tmp_path, **overrides):
    """App with deterministic speech configuration (no keys from the env)."""
    defaults = {
        "STT_PROVIDER": "google",
        "STT_GOOGLE_KEY": "",
        "STT_GOOGLE_TIMEOUT_SECONDS": "5",
        "STT_API_KEY": "",
        "STT_API_BASE_URL": "",
        "STT_API_MODEL": "whisper-1",
        "STT_API_TIMEOUT_SECONDS": "10",
        "STT_LOCAL_MODEL": "small",
        "STT_LOCAL_MODEL_DIR": str(tmp_path / "models"),
        "STT_LOCAL_COMPUTE_TYPE": "int8",
        "STT_LOCAL_TIMEOUT_SECONDS": "25",
        "STT_MAX_AUDIO_SECONDS": "30",
        "SPEECH_MAX_AUDIO_BYTES": str(4 * 1024 * 1024),
        "SPEECH_MAX_CONTENT_LENGTH": str(4 * 1024 * 1024),
    }
    defaults.update(overrides)
    return make_app(tmp_path, **defaults)


def post_audio(client, wav_bytes, language="en", **extra):
    body = {"language": language, "audio": b64(wav_bytes)}
    body.update(extra)
    return client.post("/api/speech/transcribe", json=body)


def error_code(response) -> str:
    return response.get_json()["error"]["code"]


def reject_google(*_args, **_kwargs):
    raise AssertionError("google provider must not be called for this input")


@pytest.fixture()
def off_client(tmp_path):
    return speech_test_app(tmp_path, STT_PROVIDER="off").test_client()


# ----------------------------------------------------------------- health
def test_health_reports_speech_providers(tmp_path):
    data = speech_test_app(tmp_path, STT_PROVIDER="google").test_client().get("/api/health").get_json()
    speech = data["speech"]
    assert speech["available"] is True
    assert speech["providers"] == ["google"]
    assert speech["google_package"] is True
    assert speech["api_configured"] is False
    assert isinstance(speech["local_package"], bool)


def test_health_lists_api_provider_when_key_configured(tmp_path):
    app = speech_test_app(tmp_path, STT_PROVIDER="auto", STT_API_KEY="test-key")
    speech = app.test_client().get("/api/health").get_json()["speech"]
    assert speech["api_configured"] is True
    assert speech["providers"] == ["google", "api", "local"]
    assert speech["available"] is True


def test_health_reports_voice_disabled(tmp_path):
    app = speech_test_app(tmp_path, STT_PROVIDER="off")
    speech = app.test_client().get("/api/health").get_json()["speech"]
    assert speech["available"] is False
    assert speech["providers"] == []


def test_describe_filters_missing_packages(monkeypatch):
    monkeypatch.setattr(speech_module, "_package_installed", lambda name: False)
    service = SpeechToTextService({"STT_PROVIDER": "auto"})
    assert service.describe() == {
        "available": False,
        "providers": [],
        "google_package": False,
        "local_package": False,
        "api_configured": False,
    }
    # An API provider needs no local package.
    service = SpeechToTextService({"STT_PROVIDER": "auto", "STT_API_KEY": "k"})
    described = service.describe()
    assert described["available"] is True
    assert described["providers"] == ["api"]
    assert described["api_configured"] is True


# ------------------------------------------------------- provider ordering
@pytest.mark.parametrize(
    "mode,expected",
    [
        ("auto", ["google", "local"]),
        ("", ["google", "local"]),
        ("off", []),
        ("none", []),
        ("google", ["google"]),
        ("api, google", ["api", "google"]),
        ("local,local,unknown", ["local"]),
        ("GOOGLE", ["google"]),
    ],
)
def test_provider_order_variants(mode, expected):
    service = SpeechToTextService({"STT_PROVIDER": mode})
    assert service.provider_order() == expected


def test_auto_order_includes_api_only_when_credentials_exist():
    assert SpeechToTextService({"STT_PROVIDER": "auto"}).provider_order() == ["google", "local"]
    service = SpeechToTextService({"STT_PROVIDER": "auto", "STT_API_KEY": "k"})
    assert service.provider_order() == ["google", "api", "local"]


def test_api_credentials_reuse_ai_key_only_for_known_hosts():
    openai = SpeechToTextService(
        {"AI_API_KEY": "ai-key", "AI_API_BASE_URL": "https://api.openai.com/v1", "STT_PROVIDER": "auto"}
    )
    assert openai._api_credentials() == ("ai-key", "https://api.openai.com/v1")
    assert openai.provider_order() == ["google", "api", "local"]

    groq = SpeechToTextService(
        {"AI_API_KEY": "ai-key", "AI_API_BASE_URL": "https://api.groq.com/openai/v1", "STT_PROVIDER": "auto"}
    )
    assert groq._api_credentials() == ("ai-key", "https://api.groq.com/openai/v1")

    openrouter = SpeechToTextService(
        {"AI_API_KEY": "ai-key", "AI_API_BASE_URL": "https://openrouter.ai/api/v1", "STT_PROVIDER": "auto"}
    )
    assert openrouter._api_credentials() == ("", "")
    assert openrouter.provider_order() == ["google", "local"]

    explicit = SpeechToTextService(
        {
            "STT_API_KEY": "stt-key",
            "STT_API_BASE_URL": "https://stt.example/v1",
            "AI_API_KEY": "ai-key",
            "AI_API_BASE_URL": "https://api.openai.com/v1",
        }
    )
    assert explicit._api_credentials() == ("stt-key", "https://stt.example/v1")


# --------------------------------------------------------- request validation
def test_transcribe_rejects_malformed_json(off_client):
    response = off_client.post(
        "/api/speech/transcribe", data="{not-json", content_type="application/json"
    )
    assert response.status_code == 400
    assert error_code(response) == "invalid_json"
    assert response.headers["Cache-Control"] == "no-store"


@pytest.mark.parametrize("payload", [[], ["audio"], "string", 42, True])
def test_transcribe_requires_json_object(off_client, payload):
    response = off_client.post("/api/speech/transcribe", json=payload)
    assert response.status_code == 400
    assert error_code(response) == "invalid_json"


@pytest.mark.parametrize("language", [None, "", "fr", "EN", "en-IN", 5])
def test_transcribe_rejects_unsupported_language(off_client, language):
    body = {"audio": b64(make_wav(0.5))}
    if language is not None:
        body["language"] = language
    response = off_client.post("/api/speech/transcribe", json=body)
    assert response.status_code == 400
    assert error_code(response) == "unsupported_language"


@pytest.mark.parametrize("audio", [None, "", "   ", 123, ["abc"], {"data": 1}])
def test_transcribe_requires_audio_string(off_client, audio):
    body = {"language": "en"}
    if audio is not None:
        body["audio"] = audio
    response = off_client.post("/api/speech/transcribe", json=body)
    assert response.status_code == 400
    assert error_code(response) == "invalid_audio"


@pytest.mark.parametrize("audio", ["!!!not base64!!!", "abc", "%%%%"])
def test_transcribe_rejects_invalid_base64(off_client, audio):
    response = off_client.post("/api/speech/transcribe", json={"language": "en", "audio": audio})
    assert response.status_code == 400
    assert error_code(response) == "invalid_audio"


@pytest.mark.parametrize(
    "wav",
    [
        pytest.param(b"", id="empty"),
        pytest.param(b"this is definitely not a wav file" * 4, id="garbage"),
        pytest.param(make_wav(0.5)[:44], id="header_only"),
        pytest.param(make_wav(0.5, channels=2), id="stereo"),
        pytest.param(make_wav(0.5, width=1), id="8bit"),
        pytest.param(make_wav(0.5, rate=4000), id="rate_too_low"),
        pytest.param(make_wav(0.5, rate=96000), id="rate_too_high"),
    ],
)
def test_transcribe_rejects_invalid_wav(off_client, wav):
    response = post_audio(off_client, wav)
    assert response.status_code == 400
    assert error_code(response) == "invalid_audio"


def test_transcribe_rejects_short_audio(off_client):
    response = post_audio(off_client, make_wav(0.1, rate=8000))
    assert response.status_code == 400
    assert error_code(response) == "audio_too_short"


def test_transcribe_rejects_long_audio_and_accepts_large_bodies(tmp_path):
    # 2.5 s at 8 kHz is ~53 KB of base64 — above the 32 KB limit used by the
    # text endpoints, proving this route's raised body limit works.
    client = speech_test_app(tmp_path, STT_PROVIDER="off", STT_MAX_AUDIO_SECONDS="2").test_client()
    response = post_audio(client, make_wav(2.5, rate=8000))
    assert response.status_code == 400
    assert error_code(response) == "audio_too_long"


def test_transcribe_rejects_oversized_decoded_audio(tmp_path):
    client = speech_test_app(tmp_path, STT_PROVIDER="off", SPEECH_MAX_AUDIO_BYTES="2000").test_client()
    response = post_audio(client, make_wav(0.5, rate=16000))
    assert response.status_code == 400
    assert error_code(response) == "audio_too_large"


def test_transcribe_route_enforces_its_content_length_limit(tmp_path):
    client = speech_test_app(tmp_path, STT_PROVIDER="off", SPEECH_MAX_CONTENT_LENGTH="200").test_client()
    response = post_audio(client, make_wav(0.5, rate=16000))
    assert response.status_code == 413
    assert error_code(response) == "payload_too_large"


def test_transcribe_rejects_silence_without_calling_providers(off_client):
    response = post_audio(off_client, make_wav(0.6, silent=True))
    assert response.status_code == 422
    assert error_code(response) == "speech_not_recognized"


def test_transcribe_returns_503_when_no_provider_available(off_client):
    response = post_audio(off_client, make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


def test_transcribe_returns_503_when_service_missing(tmp_path):
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    app.extensions["janvaani"]["speech"] = None
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


# -------------------------------------------------------------- google STT
@pytest.mark.parametrize("language", LANGUAGES)
def test_google_provider_uses_full_bcp47_tags(tmp_path, monkeypatch, language):
    import speech_recognition as sr

    calls = []

    def fake_recognize(
        recognizer, audio_data, key=None, language="en-US", **kwargs
    ):  # noqa: ARG001
        calls.append(
            {
                "key": key,
                "language": language,
                "rate": audio_data.sample_rate,
                "width": audio_data.sample_width,
                "bytes": len(audio_data.get_raw_data()),
            }
        )
        return "  नमस्ते   दुनिया  " if language == "hi-IN" else "hello world"

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    client = app.test_client()
    wav = make_wav(0.6, rate=8000)

    response = post_audio(client, wav, language=language)

    assert response.status_code == 200
    data = response.get_json()
    expected_text = "नमस्ते दुनिया" if language == "hi" else "hello world"
    assert data["transcript"] == expected_text
    assert data["language"] == language
    assert data["provider"] == "google"
    assert data["engine"]["provider"] == "google"
    assert data["engine"]["attempts"] == [
        {"provider": "google", "ok": True, "latency_ms": data["engine"]["attempts"][0]["latency_ms"]}
    ]
    assert isinstance(data["latency_ms"], (int, float))
    assert data["duration_seconds"] == pytest.approx(0.6, abs=0.01)
    assert response.headers["Cache-Control"] == "no-store"

    assert len(calls) == 1
    assert calls[0]["language"] == BCP47[language]
    assert calls[0]["key"] is None
    assert calls[0]["rate"] == 8000
    assert calls[0]["width"] == 2
    assert calls[0]["bytes"] == 9600


def test_google_provider_passes_optional_api_key(tmp_path, monkeypatch):
    import speech_recognition as sr

    seen = {}

    def fake_recognize(recognizer, audio_data, key=None, language="en-US", **kwargs):  # noqa: ARG001
        seen["key"] = key
        return "hello"

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google", STT_GOOGLE_KEY="my-google-key")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 200
    assert seen["key"] == "my-google-key"


def test_google_unknown_value_is_reported_as_not_recognized(tmp_path, monkeypatch):
    import speech_recognition as sr

    def fake_recognize(*_args, **_kwargs):
        raise sr.UnknownValueError()

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 422
    assert error_code(response) == "speech_not_recognized"


def test_google_network_error_is_reported_as_unavailable(tmp_path, monkeypatch):
    import speech_recognition as sr

    def fake_recognize(*_args, **_kwargs):
        raise sr.RequestError("recognition connection failed: offline")

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


# -------------------------------------------------------- provider cascade
def test_cascade_falls_back_from_google_to_local(tmp_path, monkeypatch):
    import speech_recognition as sr

    def fake_recognize(*_args, **_kwargs):
        raise sr.RequestError("offline")

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google,local")
    service = app.extensions["janvaani"]["speech"]
    seen = []

    def fake_local(pcm, rate, language):
        seen.append((len(pcm), rate, language))
        return "  ಸ್ಥಳೀಯ ಫಲಿತಾಂಶ  "

    monkeypatch.setattr(service, "_transcribe_local", fake_local)
    wav = make_wav(0.6, rate=16000)
    response = post_audio(app.test_client(), wav, language="kn")

    assert response.status_code == 200
    data = response.get_json()
    assert data["transcript"] == "ಸ್ಥಳೀಯ ಫಲಿತಾಂಶ"
    assert data["provider"] == "local"
    attempts = data["engine"]["attempts"]
    assert [(a["provider"], a["ok"]) for a in attempts] == [("google", False), ("local", True)]
    assert attempts[0]["error"] == "provider_error"
    assert seen == [(len(wav) - 44, 16000, "kn")]


def test_cascade_continues_after_not_recognized(tmp_path, monkeypatch):
    import speech_recognition as sr

    def fake_recognize(*_args, **_kwargs):
        raise sr.UnknownValueError()

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google,local")
    service = app.extensions["janvaani"]["speech"]
    monkeypatch.setattr(service, "_transcribe_local", lambda *_args: "second chance")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 200
    data = response.get_json()
    assert data["provider"] == "local"
    attempts = data["engine"]["attempts"]
    assert attempts[0] == {
        "provider": "google",
        "ok": False,
        "error": "not_recognized",
        "latency_ms": attempts[0]["latency_ms"],
    }
    assert attempts[1]["provider"] == "local" and attempts[1]["ok"] is True


def test_cascade_returns_422_only_when_every_provider_fails_to_recognize(tmp_path, monkeypatch):
    import speech_recognition as sr

    def fake_recognize(*_args, **_kwargs):
        raise sr.UnknownValueError()

    monkeypatch.setattr(sr.Recognizer, "recognize_google", fake_recognize)
    app = speech_test_app(tmp_path, STT_PROVIDER="google,local")
    service = app.extensions["janvaani"]["speech"]
    monkeypatch.setattr(service, "_transcribe_local", lambda *_args: "   ")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 422
    assert error_code(response) == "speech_not_recognized"


def test_unexpected_provider_exception_is_contained(tmp_path, monkeypatch):
    app = speech_test_app(tmp_path, STT_PROVIDER="google,local")
    service = app.extensions["janvaani"]["speech"]

    def boom(*_args, **_kwargs):
        raise RuntimeError("boom")

    monkeypatch.setattr(service, "_transcribe_google", boom)
    monkeypatch.setattr(service, "_transcribe_local", lambda *_args: "recovered")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 200
    data = response.get_json()
    assert data["transcript"] == "recovered"
    assert data["provider"] == "local"
    assert data["engine"]["attempts"][0]["error"] == "provider_error"


def test_unexpected_provider_exception_alone_returns_503(tmp_path, monkeypatch):
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    service = app.extensions["janvaani"]["speech"]
    monkeypatch.setattr(service, "_transcribe_google", lambda *_a, **_k: 1 / 0)
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


# ------------------------------------------------------------- API provider
class FakeResponse:
    def __init__(self, status_code=200, payload=None, json_error=None):
        self.status_code = status_code
        self._payload = payload
        self._json_error = json_error

    def json(self):
        if self._json_error is not None:
            raise self._json_error
        return self._payload


def test_api_provider_request_shape_and_cascade_order(tmp_path, monkeypatch):
    import speech_recognition as sr

    posted = []

    def fake_post(url, **kwargs):
        posted.append({"url": url, "kwargs": kwargs})
        return FakeResponse(200, {"text": "  api transcript  "})

    monkeypatch.setattr(speech_module.requests, "post", fake_post)
    monkeypatch.setattr(sr.Recognizer, "recognize_google", lambda *_a, **_k: (_ for _ in ()).throw(sr.RequestError("offline")))

    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="google,api,local",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1/",
        STT_API_MODEL="whisper-1",
        STT_API_TIMEOUT_SECONDS="12",
    )
    service = app.extensions["janvaani"]["speech"]
    local_calls = []
    monkeypatch.setattr(service, "_transcribe_local", lambda *_args: local_calls.append(1) or "local")

    wav = make_wav(0.6)
    response = post_audio(app.test_client(), wav, language="kn")

    assert response.status_code == 200
    data = response.get_json()
    assert data["transcript"] == "api transcript"
    assert data["provider"] == "api"
    assert [(a["provider"], a["ok"]) for a in data["engine"]["attempts"]] == [
        ("google", False),
        ("api", True),
    ]
    assert local_calls == []

    assert len(posted) == 1
    assert posted[0]["url"] == "https://stt.example/v1/audio/transcriptions"
    kwargs = posted[0]["kwargs"]
    assert kwargs["headers"] == {"Authorization": "Bearer stt-key"}
    assert kwargs["files"] == {"file": ("voice.wav", wav, "audio/wav")}
    assert kwargs["data"] == {"model": "whisper-1", "language": "kn", "response_format": "json"}
    assert kwargs["timeout"] == (3.05, 12.0)


def test_api_provider_endpoint_with_full_path_is_not_duplicated(tmp_path, monkeypatch):
    import speech_recognition as sr

    posted = []

    def fake_post(url, **kwargs):
        posted.append(url)
        return FakeResponse(200, {"text": "ok"})

    monkeypatch.setattr(speech_module.requests, "post", fake_post)
    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="api",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1/audio/transcriptions",
    )
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 200
    assert posted == ["https://stt.example/v1/audio/transcriptions"]


def test_api_provider_http_error_falls_back_to_local(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(speech_module.requests, "post", lambda *_a, **_k: FakeResponse(500, {"error": "x"}))
    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="api,local",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1",
    )
    service = app.extensions["janvaani"]["speech"]
    monkeypatch.setattr(service, "_transcribe_local", lambda *_args: "local answer")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 200
    data = response.get_json()
    assert data["transcript"] == "local answer"
    assert data["provider"] == "local"
    attempts = data["engine"]["attempts"]
    assert [(a["provider"], a["ok"], a.get("error")) for a in attempts] == [
        ("api", False, "provider_error"),
        ("local", True, None),
    ]


@pytest.mark.parametrize(
    "fake_response",
    [
        pytest.param(FakeResponse(200, {"text": ""}), id="empty_text"),
        pytest.param(FakeResponse(200, {"text": None}), id="null_text"),
        pytest.param(FakeResponse(200, {}), id="missing_text"),
        pytest.param(FakeResponse(200, {"text": 42}), id="non_string_text"),
    ],
)
def test_api_provider_bad_payload_is_not_recognized(tmp_path, monkeypatch, fake_response):
    import speech_recognition as sr

    monkeypatch.setattr(speech_module.requests, "post", lambda *_a, **_k: fake_response)
    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="api",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1",
    )
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 422
    assert error_code(response) == "speech_not_recognized"


def test_api_provider_non_object_json_is_unavailable(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(speech_module.requests, "post", lambda *_a, **_k: FakeResponse(200, None))
    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="api",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1",
    )
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


def test_api_provider_invalid_json_is_reported_as_unavailable(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(
        speech_module.requests,
        "post",
        lambda *_a, **_k: FakeResponse(200, None, json_error=ValueError("bad json")),
    )
    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="api",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1",
    )
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


def test_api_provider_network_exception_is_reported_as_unavailable(tmp_path, monkeypatch):
    import speech_recognition as sr

    def fake_post(*_a, **_k):
        raise speech_module.requests.ConnectionError("offline")

    monkeypatch.setattr(speech_module.requests, "post", fake_post)
    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="api",
        STT_API_KEY="stt-key",
        STT_API_BASE_URL="https://stt.example/v1",
    )
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


def test_api_provider_without_key_is_unavailable(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(sr.Recognizer, "recognize_google", reject_google)
    app = speech_test_app(tmp_path, STT_PROVIDER="api")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


# ----------------------------------------------------------- local provider
def install_fake_whisper(monkeypatch, model_cls):
    module = types.ModuleType("faster_whisper")
    module.WhisperModel = model_cls
    monkeypatch.setitem(sys.modules, "faster_whisper", module)
    monkeypatch.setattr(speech_module, "_LOCAL_MODELS", {})


def test_local_whisper_receives_pcm_array_and_returns_text(tmp_path, monkeypatch):
    captured = {}

    class FakeModel:
        def __init__(self, model_name, device=None, compute_type=None, download_root=None):
            captured["init"] = (model_name, device, compute_type, download_root)

        def transcribe(self, audio, **kwargs):
            captured["audio"] = audio
            captured["kwargs"] = kwargs
            segments = [
                types.SimpleNamespace(text="  local   transcript "),
                types.SimpleNamespace(text="second part"),
            ]
            return iter(segments), types.SimpleNamespace(language=kwargs.get("language"))

    install_fake_whisper(monkeypatch, FakeModel)
    app = speech_test_app(
        tmp_path,
        STT_PROVIDER="local",
        STT_LOCAL_MODEL="base",
        STT_LOCAL_MODEL_DIR=str(tmp_path / "custom-models"),
    )
    response = post_audio(
        app.test_client(), make_wav(1.0, rate=16000, amplitude=16384), language="ta"
    )

    assert response.status_code == 200
    data = response.get_json()
    assert data["transcript"] == "local transcript second part"
    assert data["provider"] == "local"

    import numpy as np

    audio = captured["audio"]
    assert isinstance(audio, np.ndarray)
    assert audio.dtype == np.float32
    assert len(audio) == 16000
    assert float(np.min(audio)) == pytest.approx(-0.5, abs=0.01)
    assert float(np.max(audio)) == pytest.approx(0.5, abs=0.01)

    assert captured["init"] == ("base", "cpu", "int8", str(tmp_path / "custom-models"))
    assert captured["kwargs"]["language"] == "ta"
    assert captured["kwargs"]["beam_size"] == 1
    assert captured["kwargs"]["vad_filter"] is True
    assert captured["kwargs"]["condition_on_previous_text"] is False
    assert captured["kwargs"]["without_timestamps"] is True


def test_local_whisper_resamples_other_sample_rates(tmp_path, monkeypatch):
    lengths = []

    class FakeModel:
        def __init__(self, *args, **kwargs):
            pass

        def transcribe(self, audio, **kwargs):
            lengths.append(len(audio))
            return iter([types.SimpleNamespace(text="ok")]), None

    install_fake_whisper(monkeypatch, FakeModel)
    app = speech_test_app(tmp_path, STT_PROVIDER="local")
    client = app.test_client()
    for rate in (48000, 8000):
        response = post_audio(client, make_wav(1.0, rate=rate))
        assert response.status_code == 200

    assert lengths[0] == pytest.approx(16000, abs=2)
    assert lengths[1] == pytest.approx(16000, abs=2)


def test_local_whisper_empty_result_is_not_recognized(tmp_path, monkeypatch):
    class FakeModel:
        def __init__(self, *args, **kwargs):
            pass

        def transcribe(self, audio, **kwargs):
            return iter([types.SimpleNamespace(text="   ")]), None

    install_fake_whisper(monkeypatch, FakeModel)
    app = speech_test_app(tmp_path, STT_PROVIDER="local")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 422
    assert error_code(response) == "speech_not_recognized"


def test_local_whisper_load_failure_is_unavailable(tmp_path, monkeypatch):
    class BrokenModel:
        def __init__(self, *args, **kwargs):
            raise RuntimeError("model download failed")

    install_fake_whisper(monkeypatch, BrokenModel)
    app = speech_test_app(tmp_path, STT_PROVIDER="local")
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


def test_local_whisper_timeout_is_contained(tmp_path, monkeypatch):
    class SlowModel:
        def __init__(self, *args, **kwargs):
            pass

        def transcribe(self, audio, **kwargs):
            def segments():
                yield types.SimpleNamespace(text="late")
                yield types.SimpleNamespace(text="never reached")

            return segments(), None

    install_fake_whisper(monkeypatch, SlowModel)
    app = speech_test_app(tmp_path, STT_PROVIDER="local")
    service = app.extensions["janvaani"]["speech"]
    service.local_timeout = -1.0  # deadline already passed after the first segment
    response = post_audio(app.test_client(), make_wav(0.6))
    assert response.status_code == 503
    assert error_code(response) == "speech_unavailable"


# ----------------------------------------------------------- end-to-end flow
def test_transcribe_accepts_data_url_prefix(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(sr.Recognizer, "recognize_google", lambda *_a, **_k: "hello from data url")
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    wav = make_wav(0.6)
    response = app.test_client().post(
        "/api/speech/transcribe",
        json={"language": "en", "audio": "data:audio/wav;base64," + b64(wav) + "\n"},
    )
    assert response.status_code == 200
    assert response.get_json()["transcript"] == "hello from data url"


def test_voice_recording_is_not_persisted_or_required_to_be_identified(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(
        sr.Recognizer, "recognize_google", lambda *_a, **_k: "what documents are needed for a pan card"
    )
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    client = app.test_client()
    before = client.get("/api/health").get_json()["database"]
    # No X-Client-ID header is sent for transcription.
    response = post_audio(client, make_wav(1.0), language="en")
    assert response.status_code == 200
    after = client.get("/api/health").get_json()["database"]
    assert before["sessions"] == 0 and before["messages"] == 0
    assert after["sessions"] == 0 and after["messages"] == 0
    assert after["faqs"] == 336
    assert not (tmp_path / "models").exists()


def test_transcript_flows_into_chat_answer(tmp_path, monkeypatch):
    import speech_recognition as sr

    monkeypatch.setattr(
        sr.Recognizer,
        "recognize_google",
        lambda *_a, **_k: "  What documents are needed for a pan card? ",
    )
    app = speech_test_app(tmp_path, STT_PROVIDER="google")
    client = app.test_client()

    transcription = post_audio(client, make_wav(1.0), language="en")
    assert transcription.status_code == 200
    transcript = transcription.get_json()["transcript"]
    assert transcript == "What documents are needed for a pan card?"

    chat = client.post(
        "/api/chat",
        json={"message": transcript, "language": "en"},
        headers={"X-Client-ID": "8a6f0a8e-3b0f-4d5a-9d1e-2b7c9f0a1b2c"},
    )
    assert chat.status_code == 200
    payload = chat.get_json()
    assert payload["message"]["role"] == "assistant"
    assert payload["message"]["content"]
    assert payload["analysis"]["category"] == "pan"
    assert payload["analysis"]["intent"] == "documents"
    assert payload["session_id"]
