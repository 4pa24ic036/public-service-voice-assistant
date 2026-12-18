"""Chat orchestration: FAQ retrieval + optional AI generation + persistence."""
from __future__ import annotations

import time
from typing import Any

from backend.database import Database, is_valid_uuid, make_title
from backend.nlu import ConversationAnalyzer


class ChatError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class ChatService:
    def __init__(
        self,
        db: Database,
        analyzer: ConversationAnalyzer,
        ai_service: Any,
        kb: dict[str, Any],
        max_message_length: int = 1000,
    ):
        self.db = db
        self.analyzer = analyzer
        self.ai = ai_service
        self.kb = kb
        self.max_message_length = max_message_length
        self.native_names = {lang["code"]: lang["native"] for lang in kb["languages"]}

    def _validate(self, message: Any, language: Any, client_id: Any, session_id: Any) -> str:
        if not isinstance(client_id, str) or not is_valid_uuid(client_id):
            raise ChatError(400, "invalid_client", "A valid client identifier is required.")
        if language not in self.kb["language_codes"]:
            raise ChatError(400, "unsupported_language", "Please choose a supported language.")
        if not isinstance(message, str) or not message.strip():
            raise ChatError(400, "empty_message", "Please type or say a question.")
        clean = " ".join(message.split())
        if len(clean) > self.max_message_length:
            raise ChatError(
                400,
                "message_too_long",
                f"Please keep your question under {self.max_message_length} characters.",
            )
        if session_id is not None and not is_valid_uuid(session_id):
            raise ChatError(400, "invalid_session", "The conversation identifier is invalid.")
        return clean

    def handle_chat(
        self,
        *,
        message: Any,
        language: Any,
        client_id: Any,
        session_id: Any = None,
    ) -> dict[str, Any]:
        started = time.perf_counter()
        clean = self._validate(message, language, client_id, session_id)

        existing = None
        if session_id:
            existing = self.db.get_session(session_id)
            if existing and existing["client_id"] != client_id:
                # Never reveal or modify a conversation that belongs to another client.
                raise ChatError(404, "session_not_found", "Conversation not found.")

        if existing:
            sid = existing["id"]
            prior_history = self.db.get_recent_assistant_messages(sid, limit=4)
            context = self.db.get_last_assistant_category(sid)
        else:
            sid = self.db.create_session(client_id, language, make_title(clean))
            prior_history = []
            context = None

        self.db.add_message(sid, "user", clean, language, source="user")
        self.db.touch_session(sid, language)

        analysis = self.analyzer.analyze(clean, language, context_category=context)
        answer: str | None = None
        source = "faq"
        ai_attempted = False
        ai_error = False

        # Open-ended / service questions can use the generative AI layer. Short
        # social and policy replies (greetings, privacy, "can you apply") use the
        # verified FAQ directly for speed and consistency.
        if self.ai.configured and analysis["kind"] in ("service", "fallback"):
            ai_attempted = True
            context_text = self.analyzer.build_rag_context(language, analysis["category"])
            try:
                answer = self.ai.generate_answer(
                    language=language,
                    question=clean,
                    context=context_text,
                    history=prior_history,
                    fallback_language_name=self.native_names.get(language),
                )
            except Exception:  # defensive: AI must never break the chat endpoint
                answer = None
            if answer:
                source = "ai"
            else:
                ai_error = True

        if not answer:
            answer = analysis["faq"]["answer"]
            source = "faq"

        saved = self.db.add_message(
            sid,
            "assistant",
            answer,
            language,
            source=source,
            category=analysis["category"],
            intent=analysis["intent"],
        )
        latency_ms = int((time.perf_counter() - started) * 1000)

        return {
            "session_id": sid,
            "message": saved,
            "suggestions": analysis["suggestions"],
            "analysis": {
                "kind": analysis["kind"],
                "category": analysis["category"],
                "intent": analysis["intent"],
                "confidence": analysis["confidence"],
                "used_context": analysis.get("used_context", False),
            },
            "engine": {
                "source": source,
                "ai_configured": self.ai.configured,
                "ai_attempted": ai_attempted,
                "ai_error": ai_error,
                "fallback_used": ai_attempted and source == "faq",
                "latency_ms": latency_ms,
            },
        }
