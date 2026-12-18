"""Shared pytest fixtures: an isolated app + temp SQLite DB per test."""
from __future__ import annotations

import sys
import uuid
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.ai_service import AIService  # noqa: E402
from backend.app import create_app  # noqa: E402


def make_app(tmp_path: Path, **overrides):
    """Build an app backed by a throwaway database and an empty dist folder."""
    db_path = tmp_path / "test.db"
    dist_dir = tmp_path / "dist"
    dist_dir.mkdir(exist_ok=True)
    config = {
        "DATABASE_PATH": str(db_path),
        "FRONTEND_DIST": str(dist_dir),
        "AI_API_KEY": "",
        "TESTING": True,
    }
    config.update(overrides)
    app = create_app(config)
    # Never inherit a real key from the developer's environment.
    app.extensions["janvaani"]["ai"].api_key = config["AI_API_KEY"]
    return app


@pytest.fixture()
def app(tmp_path):
    application = make_app(tmp_path)
    yield application
    # Close any WAL side files cleanly on Windows before tmp cleanup.
    db = application.extensions["janvaani"]["db"]
    for suffix in ("-wal", "-shm"):
        side = Path(str(db.path) + suffix)
        if side.exists():
            try:
                side.unlink()
            except OSError:
                pass


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def client_id():
    return str(uuid.uuid4())


@pytest.fixture()
def auth(client_id):
    return {"X-Client-ID": client_id}


@pytest.fixture()
def api(app):
    """Small helper bundle for chat calls."""
    test_client = app.test_client()

    def chat(message, language="en", *, cid, session_id=None, headers=None):
        body = {"message": message, "language": language}
        if session_id:
            body["session_id"] = session_id
        if cid:
            body["client_id"] = cid
        hdrs = dict(headers or {})
        return test_client.post("/api/chat", json=body, headers=hdrs)

    return {"client": test_client, "chat": chat}


@pytest.fixture()
def fake_ai_service():
    """An AIService instance configured with a dummy key (no network calls made)."""
    return AIService({"AI_API_KEY": "test-key", "AI_MODEL": "fake-model"})
