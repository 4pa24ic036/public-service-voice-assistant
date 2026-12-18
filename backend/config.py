"""Application configuration loaded from environment variables."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _split_csv(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


class Config:
    """Default configuration; every value can be overridden by environment."""

    SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me")
    DATABASE_PATH = os.getenv("DATABASE_PATH") or str(BASE_DIR / "database" / "voice_assistant.db")

    # AI integration layer — any OpenAI-compatible Chat Completions endpoint.
    AI_API_KEY = os.getenv("AI_API_KEY", "").strip()
    AI_API_BASE_URL = os.getenv("AI_API_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    AI_MODEL = os.getenv("AI_MODEL", "gpt-4o-mini")
    AI_TIMEOUT_SECONDS = float(os.getenv("AI_TIMEOUT_SECONDS", "20"))
    AI_MAX_TOKENS = int(os.getenv("AI_MAX_TOKENS", "450"))
    AI_TEMPERATURE = float(os.getenv("AI_TEMPERATURE", "0.25"))

    # Server-side speech-to-text (voice input). The browser records a short WAV
    # and uploads it to POST /api/speech/transcribe; providers are tried in
    # order: google (free, online) -> api (OpenAI-compatible) -> local (offline).
    STT_PROVIDER = os.getenv("STT_PROVIDER", "auto").strip().lower()
    STT_GOOGLE_KEY = os.getenv("STT_GOOGLE_KEY", "").strip()
    STT_GOOGLE_TIMEOUT_SECONDS = float(os.getenv("STT_GOOGLE_TIMEOUT_SECONDS", "8"))
    STT_API_KEY = os.getenv("STT_API_KEY", "").strip()
    STT_API_BASE_URL = os.getenv("STT_API_BASE_URL", "").strip()
    STT_API_MODEL = os.getenv("STT_API_MODEL", "whisper-1").strip() or "whisper-1"
    STT_API_TIMEOUT_SECONDS = float(os.getenv("STT_API_TIMEOUT_SECONDS", "25"))
    STT_LOCAL_MODEL = os.getenv("STT_LOCAL_MODEL", "small").strip() or "small"
    STT_LOCAL_MODEL_DIR = os.getenv("STT_LOCAL_MODEL_DIR") or str(
        Path(__file__).resolve().parent / "models"
    )
    STT_LOCAL_COMPUTE_TYPE = os.getenv("STT_LOCAL_COMPUTE_TYPE", "int8").strip() or "int8"
    STT_LOCAL_TIMEOUT_SECONDS = float(os.getenv("STT_LOCAL_TIMEOUT_SECONDS", "25"))
    STT_MAX_AUDIO_SECONDS = float(os.getenv("STT_MAX_AUDIO_SECONDS", "30"))
    SPEECH_MAX_AUDIO_BYTES = int(os.getenv("SPEECH_MAX_AUDIO_BYTES", str(4 * 1024 * 1024)))
    SPEECH_MAX_CONTENT_LENGTH = int(
        os.getenv("SPEECH_MAX_CONTENT_LENGTH", str(4 * 1024 * 1024))
    )

    CORS_ORIGINS = _split_csv(
        os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    )

    MAX_CONTENT_LENGTH = 32 * 1024
    MAX_MESSAGE_LENGTH = 1000
    MAX_SESSIONS_PER_CLIENT = 100

    FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
    DATA_DIR = Path(__file__).resolve().parent / "data"
    SCHEMA_PATH = BASE_DIR / "database" / "schema.sql"

    JSON_AS_ASCII = False
    JSON_SORT_KEYS = False
