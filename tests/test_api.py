"""API + engine tests for the JanVaani public services assistant.

Run from the project root:  python -m pytest -q
Every test gets its own temporary SQLite database (see conftest.py).
"""
from __future__ import annotations

import json
import uuid
from pathlib import Path

import pytest
import requests

from backend.ai_service import AIService
from backend.app import create_app
from tests.conftest import make_app

LANGUAGES = ["en", "kn", "hi", "ta", "te", "ml"]
SERVICE_IDS = [
    "aadhaar",
    "pan",
    "passport",
    "civil-registration",
    "scholarships",
    "pension",
    "ration-card",
    "welfare",
    "education",
    "healthcare",
]
INDIC_RANGES = {
    "hi": (0x0900, 0x097F),
    "kn": (0x0C80, 0x0CFF),
    "ta": (0x0B80, 0x0BFF),
    "te": (0x0C00, 0x0C7F),
    "ml": (0x0D00, 0x0D7F),
}


def has_script(text: str, language: str) -> bool:
    lo, hi = INDIC_RANGES[language]
    return any(lo <= ord(ch) <= hi for ch in text)


def error_code(response) -> str:
    return response.get_json()["error"]["code"]


# =============================================================== health/meta
def test_health_reports_seeded_database_and_fallback_engine(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.get_json()
    assert data["status"] == "ok"
    assert data["version"] == "1.0.0"
    assert data["engine"] == "verified_faq_nlp"
    assert data["ai_configured"] is False
    assert data["languages"] == 6
    assert data["services"] == 10
    assert data["database"]["ok"] is True
    assert data["database"]["faqs"] == 336  # 6 languages x (10 x 5 + 6)
    assert data["time"]
    assert response.headers["Cache-Control"] == "no-store"


def test_security_and_cors_headers(client, app):
    response = client.get("/api/health")
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert "microphone=(self)" in response.headers["Permissions-Policy"]

    # Allowed dev origin is echoed back.
    allowed = "http://localhost:5173"
    response = client.get("/api/health", headers={"Origin": allowed})
    assert response.headers.get("Access-Control-Allow-Origin") == allowed
    assert "Origin" in response.headers.get("Vary", "")

    # Unknown origins do not get CORS access.
    response = client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert "Access-Control-Allow-Origin" not in response.headers

    # Preflight requests succeed and advertise the custom client header.
    preflight = client.options(
        "/api/chat",
        headers={
            "Origin": allowed,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type, X-Client-ID",
        },
    )
    assert preflight.status_code == 200
    assert "X-Client-ID" in preflight.headers["Access-Control-Allow-Headers"]
    assert preflight.headers["Access-Control-Allow-Origin"] == allowed


def test_languages_endpoint(client):
    response = client.get("/api/languages")
    assert response.status_code == 200
    items = response.get_json()["languages"]
    assert [item["code"] for item in items] == LANGUAGES
    bcp47 = {item["code"]: item["bcp47"] for item in items}
    assert bcp47 == {
        "en": "en-IN",
        "hi": "hi-IN",
        "kn": "kn-IN",
        "ta": "ta-IN",
        "te": "te-IN",
        "ml": "ml-IN",
    }
    assert all(item["native"] for item in items)


# ================================================================== services
@pytest.mark.parametrize("language", LANGUAGES)
def test_services_list_localized_for_every_language(client, language):
    response = client.get(f"/api/services?lang={language}")
    assert response.status_code == 200
    data = response.get_json()
    assert data["language"] == language
    assert data["count"] == 10
    services = data["services"]
    assert [item["id"] for item in services] == SERVICE_IDS
    for item in services:
        assert item["name"] and item["tagline"] and item["summary"]
        assert item["official_url"].startswith("https://")
        if language != "en":
            assert has_script(item["name"] + item["tagline"], language), item["id"]


@pytest.mark.parametrize("language", LANGUAGES)
def test_service_detail_has_eligibility_documents_steps_and_link(client, language):
    for service_id in SERVICE_IDS:
        response = client.get(f"/api/services/{service_id}?lang={language}")
        assert response.status_code == 200, service_id
        payload = response.get_json()
        assert payload["language"] == language
        service = payload["service"]
        assert service["id"] == service_id
        assert len(service["eligibility"]) >= 2
        assert len(service["documents"]) >= 2
        assert len(service["steps"]) >= 2
        assert service["official_url"].startswith("https://")
        assert service["official_name"]
        assert service["helpline"]
        if language != "en":
            joined = " ".join(service["documents"] + service["eligibility"])
            assert has_script(joined, language), service_id


def test_service_detail_official_links_are_government_domains(client):
    for service_id in SERVICE_IDS:
        service = client.get(f"/api/services/{service_id}").get_json()["service"]
        host = service["official_url"].split("/")[2]
        assert host.endswith(".gov.in"), (service_id, host)


def test_services_validation_errors(client):
    bad_lang = client.get("/api/services?lang=fr")
    assert bad_lang.status_code == 400
    assert error_code(bad_lang) == "unsupported_language"

    missing = client.get("/api/services/not-a-service")
    assert missing.status_code == 404
    assert error_code(missing) == "service_not_found"

    # A slash-containing id never reaches the service route and still gets a JSON 404.
    literal = client.get("/api/services/<script>alert(1)</script>")
    assert literal.status_code == 404
    assert literal.is_json
    assert error_code(literal) in ("not_found", "service_not_found")


def test_faqs_endpoint_filters(client):
    response = client.get("/api/faqs?lang=hi&scope=service&category=aadhaar")
    assert response.status_code == 200
    data = response.get_json()
    assert data["count"] == 5
    assert {faq["intent"] for faq in data["faqs"]} == {
        "overview",
        "eligibility",
        "documents",
        "process",
        "link",
    }
    assert all(faq["language"] == "hi" for faq in data["faqs"])
    assert all(has_script(faq["answer"], "hi") for faq in data["faqs"])

    general = client.get("/api/faqs?lang=en&scope=general").get_json()
    assert general["count"] == 6

    assert client.get("/api/faqs?lang=en&scope=weird").status_code == 400
    assert client.get("/api/faqs?lang=zz").status_code == 400


def test_unknown_api_route_returns_json_404(client):
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    assert response.is_json
    assert error_code(response) == "not_found"

    method = client.put("/api/chat")
    assert method.status_code == 405
    assert error_code(method) == "method_not_allowed"


# ====================================================================== chat
def test_chat_service_question_returns_verified_faq_and_session(api, client_id):
    response = api["chat"]("What is Aadhaar?", cid=client_id)
    assert response.status_code == 200
    data = response.get_json()
    assert uuid.UUID(data["session_id"])
    assert data["analysis"] == {
        "kind": "service",
        "category": "aadhaar",
        "intent": "overview",
        "confidence": data["analysis"]["confidence"],
        "used_context": False,
    }
    assert data["analysis"]["confidence"] >= 0.8
    assert data["engine"]["source"] == "faq"
    assert data["engine"]["ai_attempted"] is False
    assert data["engine"]["fallback_used"] is False
    assert isinstance(data["engine"]["latency_ms"], int)
    message = data["message"]
    assert message["role"] == "assistant"
    assert message["source"] == "faq"
    assert message["category"] == "aadhaar"
    assert message["language"] == "en"
    assert "Aadhaar" in message["content"] and "UIDAI" in message["content"]
    # Follow-up suggestions for the same service, never repeating the asked intent.
    assert len(data["suggestions"]) == 3
    assert all("Aadhaar" in s for s in data["suggestions"])
    assert "What is Aadhaar Services?" not in data["suggestions"]


@pytest.mark.parametrize(
    "question,service_id,intent",
    [
        ("What documents are required for a passport?", "passport", "documents"),
        ("Who is eligible for a pension?", "pension", "eligibility"),
        ("How do I apply for a PAN card?", "pan", "process"),
        ("What is the official website of UIDAI?", "aadhaar", "link"),
        ("Tell me about government scholarships", "scholarships", "overview"),
        ("How to apply for a birth certificate?", "civil-registration", "process"),
        ("Explain the ration card", "ration-card", "overview"),
        ("What welfare schemes are available?", "welfare", "overview"),
        ("Tell me about school admission", "education", "overview"),
        ("What is Ayushman Bharat?", "healthcare", "overview"),
        ("hello", None, "greeting"),
        ("thank you", None, "thanks"),
        ("Can you apply for me?", None, "not_apply"),
        ("Is my data safe?", None, "privacy"),
        ("what is the weather on mars", None, "fallback"),
    ],
)
def test_chat_intent_detection(api, client_id, question, service_id, intent):
    response = api["chat"](question, cid=client_id)
    assert response.status_code == 200
    data = response.get_json()
    assert data["analysis"]["intent"] == intent
    assert data["analysis"]["category"] == service_id
    expected_kind = "service" if service_id else ("fallback" if intent == "fallback" else "general")
    assert data["analysis"]["kind"] == expected_kind
    assert data["engine"]["source"] == "faq"
    assert isinstance(data["message"]["content"], str) and data["message"]["content"].strip()
    if intent == "fallback":
        # Fallback lists all ten service categories and example questions.
        content = data["message"]["content"]
        assert "Aadhaar Services" in content and "Healthcare Services" in content
        assert len(data["suggestions"]) == 3


def test_follow_up_uses_conversation_context(api, client_id):
    first = api["chat"]("What is Aadhaar?", cid=client_id).get_json()
    session_id = first["session_id"]

    follow = api["chat"]("What documents are required?", cid=client_id, session_id=session_id)
    assert follow.status_code == 200
    data = follow.get_json()
    assert data["session_id"] == session_id
    assert data["analysis"]["kind"] == "service"
    assert data["analysis"]["category"] == "aadhaar"
    assert data["analysis"]["intent"] == "documents"
    assert data["analysis"]["used_context"] is True
    assert "document" in data["message"]["content"].lower() or "proof" in data["message"]["content"].lower()

    # A different service mentioned explicitly switches context.
    switched = api["chat"]("How do I apply for a passport?", cid=client_id, session_id=session_id).get_json()
    assert switched["analysis"]["category"] == "passport"
    assert switched["analysis"]["used_context"] is False

    eligibility = api["chat"]("Who is eligible?", cid=client_id, session_id=session_id).get_json()
    assert eligibility["analysis"]["category"] == "passport"
    assert eligibility["analysis"]["intent"] == "eligibility"
    assert eligibility["analysis"]["used_context"] is True

    # Greetings never inherit service context.
    thanks = api["chat"]("thank you", cid=client_id, session_id=session_id).get_json()
    assert thanks["analysis"]["kind"] == "general"
    assert thanks["analysis"]["category"] is None


@pytest.mark.parametrize(
    "language,question,expect_category",
    [
        ("hi", "आधार क्या है?", "aadhaar"),
        ("hi", "पासपोर्ट के लिए कौन पात्र है?", "passport"),
        ("kn", "ಪಾಸ್\u200cಪೋರ್ಟ್", "passport"),
        ("ta", "பாஸ்போர்ட்", "passport"),
        ("te", "పాస్\u200cపోర్ట్", "passport"),
        ("ml", "പാസ്പോർട്ട്", "passport"),
        # Latin-script fallback also works in regional languages.
        ("kn", "passport documents", "passport"),
        ("ml", "pan card", "pan"),
    ],
)
def test_chat_answers_in_selected_language(api, client_id, language, question, expect_category):
    response = api["chat"](question, language=language, cid=client_id)
    assert response.status_code == 200
    data = response.get_json()
    assert data["analysis"]["category"] == expect_category
    message = data["message"]
    assert message["language"] == language
    assert has_script(message["content"], language), message["content"][:80]
    # The JSON must carry real Unicode, not \uXXXX escapes.
    assert question.encode("utf-8")[:6] in response.data or has_script(response.get_data(as_text=True), language)


def test_conversation_survives_language_switch(api, client_id):
    first = api["chat"]("What is Aadhaar?", cid=client_id).get_json()
    session_id = first["session_id"]
    hindi = api["chat"]("आधार क्या है?", language="hi", cid=client_id, session_id=session_id).get_json()
    assert hindi["session_id"] == session_id
    assert hindi["message"]["language"] == "hi"
    assert has_script(hindi["message"]["content"], "hi")

    session = api["client"].get(f"/api/sessions/{session_id}", headers={"X-Client-ID": client_id}).get_json()["session"]
    assert session["language"] == "hi"
    messages = session["messages"]
    assert [m["role"] for m in messages] == ["user", "assistant", "user", "assistant"]
    assert [m["language"] for m in messages] == ["en", "en", "hi", "hi"]


def test_xss_payload_is_stored_and_returned_literally(api, client_id):
    payload = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
    data = api["chat"](payload, cid=client_id).get_json()
    session = api["client"].get(
        f"/api/sessions/{data['session_id']}", headers={"X-Client-ID": client_id}
    ).get_json()["session"]
    assert session["messages"][0]["content"] == payload
    assert "<script>" not in data["message"]["content"]


def test_chat_validation_errors(client, api, client_id):
    no_body = client.post("/api/chat", data="not json", content_type="text/plain")
    assert no_body.status_code == 400
    assert error_code(no_body) == "invalid_json"

    missing_client = api["chat"]("What is Aadhaar?", cid=None)
    assert missing_client.status_code == 400
    assert error_code(missing_client) == "invalid_client"

    bad_client = api["chat"]("What is Aadhaar?", cid="not-a-uuid")
    assert bad_client.status_code == 400
    assert error_code(bad_client) == "invalid_client"

    bad_lang = api["chat"]("What is Aadhaar?", language="fr", cid=client_id)
    assert bad_lang.status_code == 400
    assert error_code(bad_lang) == "unsupported_language"

    empty = api["chat"]("   \n  ", cid=client_id)
    assert empty.status_code == 400
    assert error_code(empty) == "empty_message"

    not_string = client.post("/api/chat", json={"message": ["hi"], "language": "en", "client_id": client_id})
    assert not_string.status_code == 400
    assert error_code(not_string) == "empty_message"

    too_long = api["chat"]("a" * 1001, cid=client_id)
    assert too_long.status_code == 400
    assert error_code(too_long) == "message_too_long"

    bad_session = api["chat"]("What is Aadhaar?", cid=client_id, session_id="abc")
    assert bad_session.status_code == 400
    assert error_code(bad_session) == "invalid_session"

    # None of the rejected calls created a conversation.
    sessions = client.get("/api/sessions", headers={"X-Client-ID": client_id}).get_json()["sessions"]
    assert sessions == []


def test_whitespace_is_normalised_and_title_truncated(api, client_id):
    long_question = "  What   is \n Aadhaar?  "
    data = api["chat"](long_question, cid=client_id).get_json()
    sessions = api["client"].get("/api/sessions", headers={"X-Client-ID": client_id}).get_json()["sessions"]
    assert sessions[0]["id"] == data["session_id"]
    assert sessions[0]["title"] == "What is Aadhaar?"

    long_msg = "Tell me about passport " + "please " * 12
    data = api["chat"](long_msg, cid=client_id).get_json()
    session = api["client"].get(
        f"/api/sessions/{data['session_id']}", headers={"X-Client-ID": client_id}
    ).get_json()["session"]
    assert len(session["title"]) <= 57
    assert session["title"].endswith("…")
    assert session["messages"][0]["content"] == " ".join(long_msg.split())


# ================================================================== sessions
def test_sessions_are_scoped_to_client_id(client, api, client_id):
    created = api["chat"]("What is Aadhaar?", cid=client_id).get_json()
    session_id = created["session_id"]
    owner = {"X-Client-ID": client_id}
    other = {"X-Client-ID": str(uuid.uuid4())}

    # Owner sees it; another browser (different client id) does not.
    assert len(client.get("/api/sessions", headers=owner).get_json()["sessions"]) == 1
    listing = client.get("/api/sessions", headers=owner).get_json()["sessions"][0]
    assert listing["id"] == session_id
    assert listing["message_count"] == 2
    assert listing["preview"]

    assert client.get("/api/sessions", headers=other).get_json()["sessions"] == []
    assert client.get(f"/api/sessions/{session_id}", headers=other).status_code == 404
    assert client.delete(f"/api/sessions/{session_id}", headers=other).status_code == 404

    # Another client cannot append to the conversation either.
    hijack = api["chat"]("What is Aadhaar?", cid=other["X-Client-ID"], session_id=session_id)
    assert hijack.status_code == 404
    assert error_code(hijack) == "session_not_found"

    # The original conversation is untouched.
    session = client.get(f"/api/sessions/{session_id}", headers=owner).get_json()["session"]
    assert len(session["messages"]) == 2


def test_session_listing_requires_valid_client_id(client, client_id, api):
    assert client.get("/api/sessions").status_code == 400
    bad = client.get("/api/sessions", headers={"X-Client-ID": "nope"})
    assert bad.status_code == 400
    assert error_code(bad) == "invalid_client"

    invalid_limit = client.get("/api/sessions?limit=abc", headers={"X-Client-ID": client_id})
    assert invalid_limit.status_code == 400
    assert error_code(invalid_limit) == "invalid_limit"

    # Unknown but well-formed ids are a plain 404, not a crash.
    unknown = str(uuid.uuid4())
    assert client.get(f"/api/sessions/{unknown}", headers={"X-Client-ID": client_id}).status_code == 404
    assert client.get("/api/sessions/not-a-uuid", headers={"X-Client-ID": client_id}).status_code == 404
    assert client.delete("/api/sessions/not-a-uuid", headers={"X-Client-ID": client_id}).status_code == 404


def test_session_list_limit_and_ordering(client, api, client_id):
    headers = {"X-Client-ID": client_id}
    ids = []
    for question in ["What is Aadhaar?", "Tell me about PAN card", "Passport services"]:
        ids.append(api["chat"](question, cid=client_id).get_json()["session_id"])

    everything = client.get("/api/sessions", headers=headers).get_json()["sessions"]
    assert len(everything) == 3
    assert {item["id"] for item in everything} == set(ids)

    limited = client.get("/api/sessions?limit=2", headers=headers).get_json()["sessions"]
    assert len(limited) == 2
    # Out-of-range limits are clamped rather than rejected.
    assert len(client.get("/api/sessions?limit=0", headers=headers).get_json()["sessions"]) == 1
    assert len(client.get("/api/sessions?limit=999", headers=headers).get_json()["sessions"]) == 3


def test_delete_single_session_and_clear_all(client, api, client_id):
    headers = {"X-Client-ID": client_id}
    first = api["chat"]("What is Aadhaar?", cid=client_id).get_json()["session_id"]
    second = api["chat"]("Tell me about PAN card", cid=client_id).get_json()["session_id"]

    deleted = client.delete(f"/api/sessions/{first}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.get_json() == {"deleted": True, "session_id": first}
    assert client.get(f"/api/sessions/{first}", headers=headers).status_code == 404
    assert client.delete(f"/api/sessions/{first}", headers=headers).status_code == 404

    remaining = client.get("/api/sessions", headers=headers).get_json()["sessions"]
    assert [item["id"] for item in remaining] == [second]

    cleared = client.delete("/api/sessions", headers=headers)
    assert cleared.status_code == 200
    assert cleared.get_json() == {"deleted": 1}
    assert client.get("/api/sessions", headers=headers).get_json()["sessions"] == []
    # Clearing again is harmless.
    assert client.delete("/api/sessions", headers=headers).get_json() == {"deleted": 0}


def test_deleting_other_clients_sessions_does_not_clear_mine(client, api, client_id):
    mine = api["chat"]("What is Aadhaar?", cid=client_id).get_json()["session_id"]
    other_headers = {"X-Client-ID": str(uuid.uuid4())}
    assert client.delete("/api/sessions", headers=other_headers).get_json() == {"deleted": 0}
    assert client.get(f"/api/sessions/{mine}", headers={"X-Client-ID": client_id}).status_code == 200


# ============================================================== AI integration
class FakeResponse:
    def __init__(self, status_code=200, payload=None, text="not-json"):
        self.status_code = status_code
        self._payload = payload
        self.text = text

    def json(self):
        if self._payload is None:
            raise ValueError("no json")
        return self._payload


def openai_payload(content):
    return {"choices": [{"message": {"role": "assistant", "content": content}}]}


def test_ai_language_script_validation(fake_ai_service):
    svc = fake_ai_service
    assert svc.configured is True
    assert svc.is_in_selected_language("Aadhaar is issued by UIDAI.", "en") is True
    assert svc.is_in_selected_language("आधार UIDAI द्वारा जारी किया जाता है।", "hi") is True
    assert svc.is_in_selected_language("Aadhaar is issued by UIDAI.", "hi") is False
    assert svc.is_in_selected_language("ಆಧಾರ್ UIDAI ನೀಡುತ್ತದೆ", "kn") is True
    assert svc.is_in_selected_language("ஆதார்", "ta") is True
    assert svc.is_in_selected_language("ఆధార్", "te") is True
    assert svc.is_in_selected_language("ആധാർ", "ml") is True
    assert svc.is_in_selected_language("ஆதார்", "hi") is False
    assert svc.is_in_selected_language("12345", "hi") is False


def test_ai_endpoint_url_normalisation():
    assert AIService({"AI_API_KEY": "k", "AI_API_BASE_URL": "https://api.openai.com/v1/"}).endpoint == (
        "https://api.openai.com/v1/chat/completions"
    )
    assert AIService(
        {"AI_API_KEY": "k", "AI_API_BASE_URL": "https://openrouter.ai/api/v1/chat/completions"}
    ).endpoint == "https://openrouter.ai/api/v1/chat/completions"
    assert AIService({}).configured is False


def test_ai_answer_is_used_when_configured(tmp_path, monkeypatch):
    calls = []

    def fake_post(url, headers=None, json=None, timeout=None):
        calls.append({"url": url, "headers": headers, "json": json, "timeout": timeout})
        return FakeResponse(200, openai_payload("Aadhaar is a 12-digit identity number issued by UIDAI. Visit uidai.gov.in for updates."))

    monkeypatch.setattr("backend.ai_service.requests.post", fake_post)
    app = make_app(tmp_path, AI_API_KEY="test-key", AI_API_BASE_URL="https://llm.example/v1", AI_MODEL="demo-model")
    assert app.extensions["janvaani"]["ai"].configured is True
    test_client = app.test_client()
    cid = str(uuid.uuid4())

    health = test_client.get("/api/health").get_json()
    assert health["ai_configured"] is True
    assert health["engine"] == "ai_with_faq_fallback"

    response = test_client.post("/api/chat", json={"message": "What is Aadhaar?", "language": "en", "client_id": cid})
    assert response.status_code == 200
    data = response.get_json()
    assert data["engine"]["source"] == "ai"
    assert data["engine"]["ai_attempted"] is True
    assert data["engine"]["ai_error"] is False
    assert data["engine"]["fallback_used"] is False
    assert data["message"]["content"] == (
        "Aadhaar is a 12-digit identity number issued by UIDAI. Visit uidai.gov.in for updates."
    )
    assert data["message"]["source"] == "ai"
    assert data["analysis"]["category"] == "aadhaar"

    # Request shape: server-side key, configurable endpoint/model, grounded context.
    assert len(calls) == 1
    sent = calls[0]
    assert sent["url"] == "https://llm.example/v1/chat/completions"
    assert sent["headers"]["Authorization"] == "Bearer test-key"
    assert sent["json"]["model"] == "demo-model"
    system_prompt = sent["json"]["messages"][0]["content"]
    assert "VERIFIED CONTEXT" in system_prompt and "uidai.gov.in" in system_prompt
    assert sent["json"]["messages"][-1] == {"role": "user", "content": "What is Aadhaar?"}


def test_ai_greeting_skips_provider(tmp_path, monkeypatch):
    def explode(*args, **kwargs):  # pragma: no cover - should never run
        raise AssertionError("AI should not be called for greetings")

    monkeypatch.setattr("backend.ai_service.requests.post", explode)
    app = make_app(tmp_path, AI_API_KEY="test-key")
    cid = str(uuid.uuid4())
    data = app.test_client().post("/api/chat", json={"message": "Hello", "language": "en", "client_id": cid}).get_json()
    assert data["analysis"]["kind"] == "general"
    assert data["engine"]["source"] == "faq"
    assert data["engine"]["ai_attempted"] is False


def test_ai_wrong_language_falls_back_to_faq(tmp_path, monkeypatch):
    def fake_post(*args, **kwargs):
        # Model ignored the Hindi instruction and replied in English.
        return FakeResponse(200, openai_payload("Aadhaar is a 12-digit identity number issued by UIDAI."))

    monkeypatch.setattr("backend.ai_service.requests.post", fake_post)
    app = make_app(tmp_path, AI_API_KEY="test-key")
    cid = str(uuid.uuid4())
    data = app.test_client().post("/api/chat", json={"message": "आधार क्या है?", "language": "hi", "client_id": cid}).get_json()
    assert data["engine"]["source"] == "faq"
    assert data["engine"]["ai_attempted"] is True
    assert data["engine"]["ai_error"] is True
    assert data["engine"]["fallback_used"] is True
    assert has_script(data["message"]["content"], "hi")
    assert data["message"]["source"] == "faq"


@pytest.mark.parametrize(
    "outcome",
    ["timeout", "http_500", "bad_json", "empty", "missing_key", "non_string"],
)
def test_ai_provider_failures_fall_back_to_faq(tmp_path, monkeypatch, outcome):
    def fake_post(*args, **kwargs):
        if outcome == "timeout":
            raise requests.Timeout("slow provider")
        if outcome == "http_500":
            return FakeResponse(500, {"error": "boom"})
        if outcome == "bad_json":
            return FakeResponse(200, None)
        if outcome == "empty":
            return FakeResponse(200, openai_payload("   "))
        if outcome == "missing_key":
            return FakeResponse(200, {"unexpected": True})
        return FakeResponse(200, openai_payload(["not", "a", "string"]))

    monkeypatch.setattr("backend.ai_service.requests.post", fake_post)
    app = make_app(tmp_path, AI_API_KEY="test-key")
    cid = str(uuid.uuid4())
    response = app.test_client().post(
        "/api/chat", json={"message": "What documents are required for a passport?", "language": "en", "client_id": cid}
    )
    assert response.status_code == 200
    data = response.get_json()
    assert data["engine"]["source"] == "faq"
    assert data["engine"]["ai_attempted"] is True
    assert data["engine"]["ai_error"] is True
    assert data["engine"]["fallback_used"] is True
    assert data["analysis"]["category"] == "passport"
    assert data["analysis"]["intent"] == "documents"
    assert "passport" in data["message"]["content"].lower()


def test_ai_conversation_history_is_passed(tmp_path, monkeypatch):
    sent_payloads = []

    def fake_post(url, headers=None, json=None, timeout=None):
        sent_payloads.append(json)
        return FakeResponse(200, openai_payload("Aadhaar is a 12-digit identity number issued by UIDAI."))

    monkeypatch.setattr("backend.ai_service.requests.post", fake_post)
    app = make_app(tmp_path, AI_API_KEY="test-key")
    test_client = app.test_client()
    cid = str(uuid.uuid4())
    first = test_client.post("/api/chat", json={"message": "What is Aadhaar?", "language": "en", "client_id": cid}).get_json()
    second = test_client.post(
        "/api/chat",
        json={"message": "Tell me more about it", "language": "en", "client_id": cid, "session_id": first["session_id"]},
    ).get_json()
    assert second["engine"]["source"] == "ai"
    history = sent_payloads[1]["messages"][1:-1]
    assert [m["role"] for m in history] == ["user", "assistant"]
    assert history[0]["content"] == "What is Aadhaar?"


# ============================================================== SPA delivery
def test_spa_is_served_from_frontend_dist(tmp_path):
    app = make_app(tmp_path)
    dist = Path(app.config["FRONTEND_DIST"])
    (dist / "index.html").write_text("<!doctype html><title>JanVaani</title><div id=root></div>", encoding="utf-8")
    (dist / "assets").mkdir()
    (dist / "assets" / "app.js").write_text("console.log('ok')", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("do not serve", encoding="utf-8")
    client = app.test_client()

    root = client.get("/")
    assert root.status_code == 200
    assert b"<div id=root>" in root.data
    assert "microphone=(self)" in root.headers["Permissions-Policy"]

    asset = client.get("/assets/app.js")
    assert asset.status_code == 200
    assert b"console.log" in asset.data

    # Client-side routes fall back to index.html; API paths stay JSON.
    assert b"<div id=root>" in client.get("/some/client/route").data
    assert client.get("/api/unknown").status_code == 404
    assert client.get("/api").is_json

    # Path traversal never escapes the dist folder.
    for attempt in ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt"]:
        response = client.get(attempt)
        assert b"do not serve" not in response.data, attempt


def test_spa_fallback_message_when_frontend_not_built(tmp_path):
    app = make_app(tmp_path)
    response = app.test_client().get("/")
    assert response.status_code == 200
    data = response.get_json()
    assert data["health"] == "/api/health"
    assert "npm run build" in data["message"]
    # Unknown non-API paths do not 500 when dist is missing.
    assert app.test_client().get("/whatever").status_code == 200


def test_database_reseeds_only_when_knowledge_changes(tmp_path):
    db_path = tmp_path / "reseed.db"
    first = make_app(tmp_path, DATABASE_PATH=str(db_path))
    db = first.extensions["janvaani"]["db"]
    assert db.faq_count() == 336
    cid = str(uuid.uuid4())
    first.test_client().post("/api/chat", json={"message": "What is Aadhaar?", "language": "en", "client_id": cid})

    second = make_app(tmp_path, DATABASE_PATH=str(db_path))
    db2 = second.extensions["janvaani"]["db"]
    assert db2.faq_count() == 336
    # Existing conversations survive a restart.
    assert len(second.test_client().get("/api/sessions", headers={"X-Client-ID": cid}).get_json()["sessions"]) == 1
    assert db2.stats()["messages"] == 2
