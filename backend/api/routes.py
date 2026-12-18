"""REST API for the JanVaani multilingual public services assistant."""
from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from backend.database import is_valid_uuid, utc_now
from backend.services.chat_service import ChatError
from backend.speech_service import (
    AudioValidationError,
    SpeechNotRecognizedError,
    SpeechUnavailableError,
)

api_bp = Blueprint("api", __name__, url_prefix="/api")
API_VERSION = "1.0.0"


def _container() -> dict:
    return current_app.extensions["janvaani"]


def _error(status: int, code: str, message: str):
    response = jsonify({"error": {"code": code, "message": message}})
    response.status_code = status
    response.headers["Cache-Control"] = "no-store"
    return response


def _lang_or_error():
    container = _container()
    lang = (request.args.get("lang") or "en").strip().lower()
    if lang not in container["kb"]["language_codes"]:
        return None, _error(400, "unsupported_language", "Supported languages: en, kn, hi, ta, te, ml.")
    return lang, None


def _client_id_from_header():
    client_id = (request.headers.get("X-Client-ID") or "").strip()
    if not is_valid_uuid(client_id):
        return None, _error(
            400, "invalid_client", "A valid X-Client-ID header (UUID) is required."
        )
    return client_id, None


@api_bp.get("/health")
def health():
    container = _container()
    db = container["db"]
    ai = container["ai"]
    try:
        db_ok = db.ping()
        stats = db.stats() if db_ok else {}
    except Exception:
        current_app.logger.exception("Database health check failed")
        db_ok = False
        stats = {}
    speech = container.get("speech")
    payload = {
        "status": "ok" if db_ok else "degraded",
        "version": API_VERSION,
        "ai_configured": ai.configured,
        "engine": "ai_with_faq_fallback" if ai.configured else "verified_faq_nlp",
        "speech": speech.describe()
        if speech
        else {"available": False, "providers": []},
        "database": {"ok": db_ok, **stats},
        "languages": len(container["kb"]["language_codes"]),
        "services": len(container["kb"]["service_ids"]),
        "time": utc_now(),
    }
    response = jsonify(payload)
    response.headers["Cache-Control"] = "no-store"
    return response


@api_bp.get("/languages")
def languages():
    container = _container()
    items = []
    for item in container["kb"]["languages"]:
        items.append(
            {
                "code": item["code"],
                "name": item["name"],
                "native": item["native"],
                "bcp47": item["bcp47"],
            }
        )
    return jsonify({"languages": items})


@api_bp.get("/services")
def list_services():
    container = _container()
    lang, err = _lang_or_error()
    if err:
        return err
    services = container["kb_service_list"](lang, full=False)
    return jsonify({"language": lang, "count": len(services), "services": services})


@api_bp.get("/services/<service_id>")
def service_detail(service_id: str):
    container = _container()
    lang, err = _lang_or_error()
    if err:
        return err
    service = container["kb_service_get"](lang, service_id)
    if not service:
        return _error(404, "service_not_found", "That public service category does not exist.")
    return jsonify({"language": lang, "service": service})


@api_bp.get("/faqs")
def list_faqs():
    container = _container()
    language, err = _lang_or_error()
    if err:
        return err
    scope = (request.args.get("scope") or "").strip().lower() or None
    if scope and scope not in ("service", "general"):
        return _error(400, "invalid_scope", "scope must be 'service' or 'general'.")
    category = (request.args.get("category") or "").strip() or None
    rows = [
        {
            "id": row["id"],
            "scope": row["scope"],
            "category": row["category"],
            "intent": row["intent"],
            "language": row["language"],
            "question": row["question"],
            "answer": row["answer"],
        }
        for row in container["db"].get_faqs(language=language, scope=scope)
        if (not category or row["category"] == category)
    ]
    return jsonify({"language": language, "count": len(rows), "faqs": rows})


@api_bp.post("/chat")
def chat():
    container = _container()
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _error(400, "invalid_json", "Request body must be a JSON object.")
    client_id = request.headers.get("X-Client-ID") or payload.get("client_id")
    try:
        result = container["chat_service"].handle_chat(
            message=payload.get("message"),
            language=payload.get("language"),
            client_id=client_id,
            session_id=payload.get("session_id"),
        )
    except ChatError as exc:
        return _error(exc.status, exc.code, exc.message)
    response = jsonify(result)
    response.headers["Cache-Control"] = "no-store"
    return response


@api_bp.post("/speech/transcribe")
def transcribe_speech():
    """Transcribe a short recorded voice question (base64 WAV, 16-bit mono).

    Audio is held in memory, transcribed by the server's speech providers and
    never persisted. The browser then sends the transcript to POST /api/chat
    like a typed question.
    """
    container = _container()
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _error(400, "invalid_json", "Request body must be a JSON object.")

    language = payload.get("language")
    if not isinstance(language, str) or language not in container["kb"]["language_codes"]:
        return _error(
            400, "unsupported_language", "Supported languages: en, kn, hi, ta, te, ml."
        )

    audio = payload.get("audio")
    if not isinstance(audio, str) or not audio.strip():
        return _error(
            400, "invalid_audio", "A base64-encoded 'audio' field is required."
        )

    service = container.get("speech")
    if service is None:
        return _error(503, SpeechUnavailableError.code, SpeechUnavailableError.message)

    try:
        wav_bytes = service.decode_audio_base64(audio)
        result = service.transcribe_wav(wav_bytes, language)
    except AudioValidationError as exc:
        return _error(400, exc.code, exc.message)
    except SpeechNotRecognizedError as exc:
        return _error(422, exc.code, exc.message)
    except SpeechUnavailableError as exc:
        return _error(503, exc.code, exc.message)

    response = jsonify(
        {
            "transcript": result["text"],
            "language": result["language"],
            "provider": result["provider"],
            "duration_seconds": result["duration_seconds"],
            "latency_ms": result["latency_ms"],
            "engine": {
                "provider": result["provider"],
                "attempts": result["attempts"],
                "latency_ms": result["latency_ms"],
            },
        }
    )
    response.headers["Cache-Control"] = "no-store"
    return response


@api_bp.get("/sessions")
def list_sessions():
    client_id, err = _client_id_from_header()
    if err:
        return err
    raw_limit = request.args.get("limit", "8")
    try:
        limit = max(1, min(20, int(raw_limit)))
    except (TypeError, ValueError):
        return _error(400, "invalid_limit", "limit must be an integer between 1 and 20.")
    sessions = _container()["db"].list_sessions(client_id, limit=limit)
    response = jsonify({"sessions": sessions})
    response.headers["Cache-Control"] = "no-store"
    return response


@api_bp.get("/sessions/<session_id>")
def get_session(session_id: str):
    client_id, err = _client_id_from_header()
    if err:
        return err
    session = None
    if is_valid_uuid(session_id):
        session = _container()["db"].get_session_with_messages(session_id, client_id)
    if not session:
        return _error(404, "session_not_found", "Conversation not found.")
    response = jsonify({"session": session})
    response.headers["Cache-Control"] = "no-store"
    return response


@api_bp.delete("/sessions/<session_id>")
def delete_session(session_id: str):
    client_id, err = _client_id_from_header()
    if err:
        return err
    deleted = False
    if is_valid_uuid(session_id):
        deleted = _container()["db"].delete_session(session_id, client_id)
    if not deleted:
        return _error(404, "session_not_found", "Conversation not found.")
    return jsonify({"deleted": True, "session_id": session_id})


@api_bp.delete("/sessions")
def delete_all_sessions():
    client_id, err = _client_id_from_header()
    if err:
        return err
    deleted_count = _container()["db"].delete_all_sessions(client_id)
    return jsonify({"deleted": deleted_count})
