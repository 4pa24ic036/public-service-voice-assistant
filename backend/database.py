"""SQLite persistence layer: conversations, messages and the FAQ knowledge table."""
from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "database" / "schema.sql"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def is_valid_uuid(value: str | None) -> bool:
    if not isinstance(value, str):
        return False
    try:
        uuid.UUID(value)
    except (ValueError, AttributeError, TypeError):
        return False
    return True


def clean_snippet(text: str, limit: int = 140) -> str:
    text = re.sub(r"[*_`#>]+", "", text or "")
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > limit:
        return text[: limit - 1].rstrip() + "…"
    return text


def make_title(first_message: str, limit: int = 56) -> str:
    text = re.sub(r"\s+", " ", first_message or "").strip()
    if not text:
        return "New conversation"
    return text[:limit].rstrip() + ("…" if len(text) > limit else "")


class Database:
    def __init__(self, path: str | Path, schema_path: Path | None = None):
        self.path = str(path)
        self.schema_path = Path(schema_path) if schema_path else SCHEMA_PATH

    def connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=15)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA busy_timeout = 15000")
        return conn

    # ------------------------------------------------------------------ setup
    def init_db(self, faq_rows: list[dict[str, Any]]) -> None:
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        conn = self.connect()
        try:
            if self.path != ":memory:":
                conn.execute("PRAGMA journal_mode = WAL")
            conn.executescript(self.schema_path.read_text(encoding="utf-8"))
            checksum = hashlib.sha256(
                json.dumps(faq_rows, ensure_ascii=False, sort_keys=True).encode("utf-8")
            ).hexdigest()
            row = conn.execute("SELECT value FROM meta WHERE key = 'faq_checksum'").fetchone()
            if not row or row["value"] != checksum:
                conn.execute("DELETE FROM faqs")
                conn.executemany(
                    """
                    INSERT INTO faqs (scope, category, intent, language, question, answer, keywords)
                    VALUES (:scope, :category, :intent, :language, :question, :answer, :keywords)
                    """,
                    faq_rows,
                )
                conn.execute(
                    "INSERT OR REPLACE INTO meta (key, value) VALUES ('faq_checksum', ?)",
                    (checksum,),
                )
                conn.execute(
                    "INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_at', ?)",
                    (utc_now(),),
                )
            conn.commit()
        finally:
            conn.close()

    def ping(self) -> bool:
        conn = self.connect()
        try:
            conn.execute("SELECT 1").fetchone()
            return True
        finally:
            conn.close()

    # ------------------------------------------------------------------- FAQs
    def get_faqs(self, language: str | None = None, scope: str | None = None) -> list[dict[str, Any]]:
        query = "SELECT id, scope, category, intent, language, question, answer, keywords FROM faqs"
        clauses: list[str] = []
        params: list[Any] = []
        if language:
            clauses.append("language = ?")
            params.append(language)
        if scope:
            clauses.append("scope = ?")
            params.append(scope)
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY CASE scope WHEN 'service' THEN 0 ELSE 1 END, id"
        conn = self.connect()
        try:
            return [dict(row) for row in conn.execute(query, params).fetchall()]
        finally:
            conn.close()

    def faq_count(self) -> int:
        conn = self.connect()
        try:
            return int(conn.execute("SELECT COUNT(*) AS c FROM faqs").fetchone()["c"])
        finally:
            conn.close()

    # --------------------------------------------------------------- sessions
    def create_session(
        self, client_id: str, language: str, title: str, session_id: str | None = None
    ) -> str:
        sid = session_id or str(uuid.uuid4())
        now = utc_now()
        conn = self.connect()
        try:
            conn.execute(
                """
                INSERT INTO sessions (id, client_id, title, language, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (sid, client_id, title, language, now, now),
            )
            conn.commit()
            return sid
        finally:
            conn.close()

    def get_session(self, session_id: str) -> dict[str, Any] | None:
        conn = self.connect()
        try:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def touch_session(self, session_id: str, language: str) -> None:
        conn = self.connect()
        try:
            conn.execute(
                "UPDATE sessions SET language = ?, updated_at = ? WHERE id = ?",
                (language, utc_now(), session_id),
            )
            conn.commit()
        finally:
            conn.close()

    def add_message(
        self,
        session_id: str,
        role: str,
        content: str,
        language: str,
        source: str = "user",
        category: str | None = None,
        intent: str | None = None,
    ) -> dict[str, Any]:
        now = utc_now()
        conn = self.connect()
        try:
            cursor = conn.execute(
                """
                INSERT INTO messages (session_id, role, content, language, source, category, intent, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (session_id, role, content, language, source, category, intent, now),
            )
            conn.execute(
                "UPDATE sessions SET updated_at = ? WHERE id = ?", (now, session_id)
            )
            conn.commit()
            return {
                "id": cursor.lastrowid,
                "session_id": session_id,
                "role": role,
                "content": content,
                "language": language,
                "source": source,
                "category": category,
                "intent": intent,
                "created_at": now,
            }
        finally:
            conn.close()

    def get_messages(self, session_id: str) -> list[dict[str, Any]]:
        conn = self.connect()
        try:
            rows = conn.execute(
                """
                SELECT id, session_id, role, content, language, source, category, intent, created_at
                FROM messages WHERE session_id = ? ORDER BY id ASC
                """,
                (session_id,),
            ).fetchall()
            return [dict(row) for row in rows]
        finally:
            conn.close()

    def get_last_assistant_category(self, session_id: str) -> str | None:
        conn = self.connect()
        try:
            row = conn.execute(
                """
                SELECT category FROM messages
                WHERE session_id = ? AND role = 'assistant'
                ORDER BY id DESC LIMIT 1
                """,
                (session_id,),
            ).fetchone()
            return row["category"] if row else None
        finally:
            conn.close()

    def get_recent_assistant_messages(self, session_id: str, limit: int = 4) -> list[dict[str, Any]]:
        conn = self.connect()
        try:
            rows = conn.execute(
                """
                SELECT role, content FROM messages
                WHERE session_id = ? AND role IN ('user', 'assistant')
                ORDER BY id DESC LIMIT ?
                """,
                (session_id, limit),
            ).fetchall()
            return [dict(row) for row in reversed(rows)]
        finally:
            conn.close()

    def list_sessions(self, client_id: str, limit: int = 8) -> list[dict[str, Any]]:
        conn = self.connect()
        try:
            rows = conn.execute(
                """
                SELECT s.id, s.title, s.language, s.created_at, s.updated_at,
                       (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) AS message_count,
                       (SELECT m2.content FROM messages m2
                         WHERE m2.session_id = s.id AND m2.role = 'assistant'
                         ORDER BY m2.id DESC LIMIT 1) AS preview
                FROM sessions s
                WHERE s.client_id = ?
                ORDER BY s.updated_at DESC
                LIMIT ?
                """,
                (client_id, limit),
            ).fetchall()
            sessions = []
            for row in rows:
                item = dict(row)
                item["preview"] = clean_snippet(item.get("preview") or "")
                sessions.append(item)
            return sessions
        finally:
            conn.close()

    def get_session_with_messages(self, session_id: str, client_id: str) -> dict[str, Any] | None:
        session = self.get_session(session_id)
        if not session or session["client_id"] != client_id:
            return None
        return {
            "id": session["id"],
            "title": session["title"],
            "language": session["language"],
            "created_at": session["created_at"],
            "updated_at": session["updated_at"],
            "messages": self.get_messages(session_id),
        }

    def delete_session(self, session_id: str, client_id: str) -> bool:
        conn = self.connect()
        try:
            cursor = conn.execute(
                "DELETE FROM sessions WHERE id = ? AND client_id = ?", (session_id, client_id)
            )
            conn.commit()
            return cursor.rowcount > 0
        finally:
            conn.close()

    def delete_all_sessions(self, client_id: str) -> int:
        conn = self.connect()
        try:
            cursor = conn.execute("DELETE FROM sessions WHERE client_id = ?", (client_id,))
            conn.commit()
            return cursor.rowcount
        finally:
            conn.close()

    def stats(self) -> dict[str, int]:
        conn = self.connect()
        try:
            return {
                "sessions": int(conn.execute("SELECT COUNT(*) AS c FROM sessions").fetchone()["c"]),
                "messages": int(conn.execute("SELECT COUNT(*) AS c FROM messages").fetchone()["c"]),
                "faqs": int(conn.execute("SELECT COUNT(*) AS c FROM faqs").fetchone()["c"]),
            }
        finally:
            conn.close()
