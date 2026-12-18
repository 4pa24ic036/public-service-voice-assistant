"""Loads the multilingual public-service knowledge base and prepares FAQ seeds."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

DATA_DIR = Path(__file__).resolve().parent / "data"
LANGUAGE_CODES = ("en", "kn", "hi", "ta", "te", "ml")
REQUIRED_SERVICE_FIELDS = (
    "name",
    "tagline",
    "summary",
    "eligibility",
    "documents",
    "steps",
    "helpline",
    "note",
)
FAQ_INTENTS = ("overview", "eligibility", "documents", "process", "link")
BULLET_FIELDS = {"eligibility": "eligibility", "documents": "documents", "process": "steps"}


@lru_cache(maxsize=1)
def load_knowledge() -> dict[str, Any]:
    meta = json.loads((DATA_DIR / "services_meta.json").read_text(encoding="utf-8"))
    bundles: dict[str, dict[str, Any]] = {}
    for lang in LANGUAGE_CODES:
        path = DATA_DIR / f"services_{lang}.json"
        bundles[lang] = json.loads(path.read_text(encoding="utf-8"))

    service_ids = [service["id"] for service in meta["services"]]
    for lang, bundle in bundles.items():
        if bundle.get("language") != lang:
            raise ValueError(f"Language mismatch in {lang} knowledge file")
        missing = set(service_ids) - set(bundle["services"])
        if missing:
            raise ValueError(f"Missing services in {lang}: {sorted(missing)}")
        for sid in service_ids:
            record = bundle["services"][sid]
            for field in REQUIRED_SERVICE_FIELDS:
                if not record.get(field):
                    raise ValueError(f"{lang}/{sid}: missing field {field}")
            for field in ("eligibility", "documents", "steps"):
                if not isinstance(record[field], list):
                    raise ValueError(f"{lang}/{sid}: {field} must be a list")

    return {
        "meta": meta,
        "languages": meta["languages"],
        "language_codes": list(LANGUAGE_CODES),
        "service_ids": service_ids,
        "services_meta": {service["id"]: service for service in meta["services"]},
        "bundles": bundles,
    }


def _format_question(template: str, name: str) -> str:
    try:
        return template.format(name=name)
    except (KeyError, IndexError):
        return template


def build_faq_rows(kb: dict[str, Any]) -> list[dict[str, Any]]:
    """Create localized FAQ rows (service intents + general FAQs) for SQLite."""
    rows: list[dict[str, Any]] = []
    for lang in kb["language_codes"]:
        bundle = kb["bundles"][lang]
        labels = bundle["labels"]
        templates = bundle["question_templates"]
        for service_meta in kb["meta"]["services"]:
            sid = service_meta["id"]
            service = bundle["services"][sid]
            name = service["name"]
            url = service_meta["official_url"]
            source = service_meta["official_name"]

            answers = {
                "overview": f"{service['summary']}\n\n{service['note']}",
                "eligibility": (
                    f"**{labels['eligibility']} — {name}**\n"
                    + "\n".join(f"- {item}" for item in service["eligibility"])
                ),
                "documents": (
                    f"**{labels['documents']} — {name}**\n"
                    + "\n".join(f"- {item}" for item in service["documents"])
                ),
                "process": (
                    f"**{labels['process']} — {name}**\n"
                    + "\n".join(
                        f"{index}. {item}" for index, item in enumerate(service["steps"], start=1)
                    )
                    + f"\n\n{labels['link']}: {url}"
                ),
                "link": (
                    f"**{labels['link']} — {name}**\n{url}\n"
                    f"{labels['official_source']}: {source}"
                ),
            }
            for intent in FAQ_INTENTS:
                rows.append(
                    {
                        "scope": "service",
                        "category": sid,
                        "intent": intent,
                        "language": lang,
                        "question": _format_question(templates[intent], name),
                        "answer": answers[intent],
                        "keywords": "",
                    }
                )
        for faq in bundle["general_faqs"]:
            rows.append(
                {
                    "scope": "general",
                    "category": "general",
                    "intent": faq["intent"],
                    "language": lang,
                    "question": faq["question"],
                    "answer": faq["answer"],
                    "keywords": "",
                }
            )
    return rows


def get_services(kb: dict[str, Any], lang: str, full: bool = False) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for service_meta in kb["meta"]["services"]:
        result.append(_make_service_payload(kb, lang, service_meta, full=full))
    return result


def get_service(kb: dict[str, Any], lang: str, service_id: str) -> dict[str, Any] | None:
    service_meta = kb["services_meta"].get(service_id)
    if not service_meta:
        return None
    return _make_service_payload(kb, lang, service_meta, full=True)


def _make_service_payload(
    kb: dict[str, Any], lang: str, service_meta: dict[str, Any], full: bool = False
) -> dict[str, Any]:
    sid = service_meta["id"]
    localized = kb["bundles"][lang]["services"][sid]
    payload: dict[str, Any] = {
        "id": sid,
        "icon": service_meta["icon"],
        "accent": service_meta["accent"],
        "popular": service_meta.get("popular", False),
        "order": service_meta.get("order", 0),
        "official_name": service_meta["official_name"],
        "official_url": service_meta["official_url"],
        "name": localized["name"],
        "tagline": localized["tagline"],
        "summary": localized["summary"],
    }
    if full:
        bundle = kb["bundles"][lang]
        templates = bundle["question_templates"]
        payload.update(
            {
                "eligibility": localized["eligibility"],
                "documents": localized["documents"],
                "steps": localized["steps"],
                "helpline": localized["helpline"],
                "note": localized["note"],
                "labels": {
                    key: bundle["labels"][key]
                    for key in (
                        "overview",
                        "eligibility",
                        "documents",
                        "process",
                        "link",
                        "official_source",
                    )
                },
                "questions": {
                    intent: templates[intent].replace("{name}", localized["name"])
                    for intent in FAQ_INTENTS
                },
            }
        )
    return payload
