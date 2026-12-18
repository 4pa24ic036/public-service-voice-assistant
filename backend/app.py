"""JanVaani AI — Flask application factory.

In development run the API on port 5000 (``python backend/app.py``) and Vite on
5173. In production build the frontend (``npm run build``) and this same Flask
app serves ``frontend/dist`` together with the REST API on port 5000.
"""
from __future__ import annotations

import logging
import os
import sys
from pathlib import Path
from typing import Any

# Allow `python backend/app.py` from the project root or backend folder.
BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BACKEND_DIR.parent
if str(PROJECT_DIR) not in sys.path:
    sys.path.insert(0, str(PROJECT_DIR))

from flask import Flask, jsonify, request, send_from_directory  # noqa: E402

from backend.ai_service import AIService  # noqa: E402
from backend.api import api_bp  # noqa: E402
from backend.config import Config  # noqa: E402
from backend.database import Database, utc_now  # noqa: E402
from backend.knowledge_base import (  # noqa: E402
    build_faq_rows,
    get_service,
    get_services,
    load_knowledge,
)
from backend.nlu import ConversationAnalyzer  # noqa: E402
from backend.services.chat_service import ChatService  # noqa: E402
from backend.speech_service import SpeechToTextService  # noqa: E402

API_PREFIXES = ("/api",)
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
}


def create_app(overrides: dict[str, Any] | None = None) -> Flask:
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    app = Flask(__name__, static_folder=None)
    app.config.from_object(Config)
    if overrides:
        app.config.update(overrides)
    app.config["JSON_AS_ASCII"] = False
    app.json.ensure_ascii = False
    app.json.sort_keys = False
    try:
        app.json.compact = False
    except AttributeError:  # pragma: no cover - older Flask
        pass

    kb = load_knowledge()
    faq_rows = build_faq_rows(kb)
    db = Database(app.config["DATABASE_PATH"], schema_path=app.config["SCHEMA_PATH"])
    db.init_db(faq_rows)
    analyzer = ConversationAnalyzer(kb, faq_rows)

    ai_overrides = {
        key: app.config.get(key)
        for key in (
            "AI_API_KEY",
            "AI_API_BASE_URL",
            "AI_MODEL",
            "AI_TIMEOUT_SECONDS",
            "AI_MAX_TOKENS",
            "AI_TEMPERATURE",
        )
    }
    ai_service = AIService(ai_overrides)
    chat_service = ChatService(
        db=db,
        analyzer=analyzer,
        ai_service=ai_service,
        kb=kb,
        max_message_length=app.config["MAX_MESSAGE_LENGTH"],
    )

    speech_overrides = {
        key: app.config.get(key)
        for key in (
            "STT_PROVIDER",
            "STT_GOOGLE_KEY",
            "STT_GOOGLE_TIMEOUT_SECONDS",
            "STT_API_KEY",
            "STT_API_BASE_URL",
            "STT_API_MODEL",
            "STT_API_TIMEOUT_SECONDS",
            "STT_LOCAL_MODEL",
            "STT_LOCAL_MODEL_DIR",
            "STT_LOCAL_COMPUTE_TYPE",
            "STT_LOCAL_TIMEOUT_SECONDS",
            "STT_MAX_AUDIO_SECONDS",
            "SPEECH_MAX_AUDIO_BYTES",
            "AI_API_KEY",
            "AI_API_BASE_URL",
        )
    }
    bcp47_by_code = {item["code"]: item["bcp47"] for item in kb["languages"]}
    speech_service = SpeechToTextService(speech_overrides, bcp47_by_code=bcp47_by_code)

    app.extensions["janvaani"] = {
        "kb": kb,
        "db": db,
        "analyzer": analyzer,
        "ai": ai_service,
        "speech": speech_service,
        "chat_service": chat_service,
        "kb_service_list": lambda lang, full=False: get_services(kb, lang, full=full),
        "kb_service_get": lambda lang, sid: get_service(kb, lang, sid),
    }

    app.register_blueprint(api_bp)

    # ------------------------------------------------------------------ CORS
    allowed_origins = set(app.config.get("CORS_ORIGINS") or [])

    @app.after_request
    def add_headers(response):
        origin = request.headers.get("Origin")
        is_api = request.path.startswith(API_PREFIXES)
        if is_api:
            if origin and (origin in allowed_origins or "*" in allowed_origins):
                response.headers["Access-Control-Allow-Origin"] = origin
                response.headers.add("Vary", "Origin")
            response.headers["Access-Control-Allow-Headers"] = (
                "Content-Type, X-Client-ID, Accept"
            )
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
            response.headers["Access-Control-Max-Age"] = "600"
            response.headers.setdefault("Cache-Control", "no-store")
        for header, value in SECURITY_HEADERS.items():
            response.headers.setdefault(header, value)
        return response

    @app.before_request
    def handle_preflight():
        # Voice uploads are base64 WAV files (~0.7 MB for a 15 s clip), far
        # above the small JSON limit used by the text endpoints. Raise the body
        # limit for this route only so every other endpoint stays tight.
        if request.path == "/api/speech/transcribe":
            try:
                request.max_content_length = int(
                    app.config.get("SPEECH_MAX_CONTENT_LENGTH") or 4 * 1024 * 1024
                )
            except (AttributeError, TypeError, ValueError):  # pragma: no cover
                pass
        if request.method == "OPTIONS" and request.path.startswith(API_PREFIXES):
            from flask import current_app

            resp = current_app.make_default_options_response()
            return resp
        return None

    # ---------------------------------------------------------- error pages
    @app.errorhandler(404)
    def not_found(_error):
        if request.path.startswith(API_PREFIXES):
            return (
                jsonify(
                    {
                        "error": {
                            "code": "not_found",
                            "message": "The requested API endpoint does not exist.",
                        }
                    }
                ),
                404,
            )
        return _spa_or_404()

    @app.errorhandler(405)
    def method_not_allowed(_error):
        return (
            jsonify(
                {
                    "error": {
                        "code": "method_not_allowed",
                        "message": "This HTTP method is not allowed here.",
                    }
                }
            ),
            405,
        )

    @app.errorhandler(413)
    def payload_too_large(_error):
        return (
            jsonify(
                {
                    "error": {
                        "code": "payload_too_large",
                        "message": "The request body is too large.",
                    }
                }
            ),
            413,
        )

    @app.errorhandler(500)
    def server_error(error):  # pragma: no cover - defensive
        app.logger.exception("Unhandled server error: %s", error)
        if request.path.startswith(API_PREFIXES):
            return (
                jsonify(
                    {
                        "error": {
                            "code": "server_error",
                            "message": "Something went wrong on our side. Please try again.",
                        }
                    }
                ),
                500,
            )
        return ("Internal Server Error", 500)

    # ------------------------------------------------------- SPA static files
    dist_dir = Path(app.config["FRONTEND_DIST"])

    def _spa_or_404():
        index = dist_dir / "index.html"
        if index.is_file():
            return send_from_directory(dist_dir, "index.html")
        return (
            jsonify(
                {
                    "name": "JanVaani AI API",
                    "message": "Frontend build not found. Run `npm run build` in frontend/, "
                    "or use the Vite dev server at http://localhost:5173.",
                    "health": "/api/health",
                }
            ),
            200,
        )

    def _api_not_found():
        return (
            jsonify(
                {
                    "error": {
                        "code": "not_found",
                        "message": "The requested API endpoint does not exist.",
                    }
                }
            ),
            404,
        )

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def serve_frontend(path: str):
        # Unknown API paths (for example /api/unknown or /api/services/<bad>)
        # must be JSON 404s, never the SPA shell.
        if path == "api" or path.startswith("api/"):
            return _api_not_found()
        candidate = (dist_dir / path).resolve()
        try:
            candidate.relative_to(dist_dir.resolve())
        except ValueError:
            return _spa_or_404()
        if path and candidate.is_file():
            return send_from_directory(dist_dir, path)
        return _spa_or_404()

    speech_info = speech_service.describe()
    app.logger.info(
        "JanVaani ready | DB=%s | FAQs=%s | AI=%s | STT=%s",
        app.config["DATABASE_PATH"],
        db.faq_count(),
        "configured" if ai_service.configured else "not configured (FAQ NLU fallback)",
        ",".join(speech_info["providers"]) if speech_info["available"] else "unavailable",
    )
    return app


app = create_app()


if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "0") == "1"
    app.run(host=os.getenv("HOST", "127.0.0.1"), port=port, debug=debug)
