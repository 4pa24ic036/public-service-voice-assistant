"""Lightweight multilingual NLU + FAQ retrieval.

The fallback engine is deliberately dependency-free:
  1. Normalise the utterance (Unicode NFKC, case-fold, strip punctuation).
  2. Score public-service categories using curated multilingual keywords
     (exact / phrase / fuzzy for Latin script, substring for Indic scripts).
  3. Detect the requested intent (documents, eligibility, process, link, overview).
  4. Resolve follow-up questions with the previous assistant turn's category.
  5. Retrieve the localized answer from the SQLite FAQ table.
"""
from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any

INTENT_ORDER = ("documents", "eligibility", "process", "link", "overview")
FOLLOW_UP_ORDER = ("documents", "eligibility", "process", "link", "overview")
WORD_RE = re.compile(r"[^\w\s]+", re.UNICODE)


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower()
    text = text.replace("\u200c", "").replace("\u200d", "").replace("\ufeff", "")
    text = WORD_RE.sub(" ", text)
    return re.sub(r"\s+", " ", text).strip()


def is_latin(text: str) -> bool:
    return all(ord(ch) < 128 for ch in text)


def _has_indic_keyword(keyword: str, text: str) -> bool:
    k = normalize(keyword)
    return bool(k) and k in text


def _latin_phrase_in(keyword: str, text: str) -> bool:
    return re.search(rf"(?<![a-z0-9]){re.escape(keyword)}(?![a-z0-9])", text) is not None


def _stem(keyword: str) -> str:
    return keyword[: max(4, len(keyword) - 2)]


def _match_service_keyword(keyword: str, text: str, tokens: list[str]) -> float:
    """Return a hit weight (0 = no match) for one service keyword."""
    k = normalize(keyword)
    if not k:
        return 0.0
    if not is_latin(k):
        return 1.0 if k in text else 0.0
    if " " in k:
        return 1.25 if _latin_phrase_in(k, text) else 0.0
    if k in tokens:
        return 1.0
    if len(k) >= 5:
        for token in tokens:
            if len(token) >= 5 and SequenceMatcher(None, k, token).ratio() >= 0.84:
                return 0.72
    return 0.0


def _match_intent_keyword(keyword: str, text: str, tokens: list[str]) -> bool:
    k = normalize(keyword)
    if not k:
        return False
    if not is_latin(k):
        return k in text
    if " " in k:
        return _latin_phrase_in(k, text)
    if len(k) <= 3:
        return k in tokens
    stem = _stem(k)
    return any(token.startswith(stem) for token in tokens)


def _match_general_keyword(keyword: str, text: str, tokens: list[str]) -> bool:
    k = normalize(keyword)
    if not k:
        return False
    if not is_latin(k):
        return k in text
    if " " in k:
        return _latin_phrase_in(k, text)
    if len(k) <= 4:
        return k in tokens
    return any(token.startswith(_stem(k)) for token in tokens)


class ConversationAnalyzer:
    def __init__(self, kb: dict[str, Any], faq_rows: list[dict[str, Any]]):
        self.kb = kb
        self.meta = kb["meta"]
        self.service_ids: list[str] = kb["service_ids"]
        self.services_meta: dict[str, dict[str, Any]] = kb["services_meta"]
        self.faqs: dict[tuple[str, str, str, str], dict[str, Any]] = {}
        for row in faq_rows:
            key = (row["language"], row["scope"], row["category"], row["intent"])
            self.faqs[key] = row

    # ----------------------------------------------------------- public API
    def faq(self, lang: str, scope: str, category: str, intent: str) -> dict[str, Any] | None:
        return self.faqs.get((lang, scope, category, intent))

    def analyze(
        self, query: str, lang: str, context_category: str | None = None
    ) -> dict[str, Any]:
        text = normalize(query)
        tokens = text.split()
        if context_category not in self.service_ids:
            context_category = None

        service_scores, service_hits = self._score_services(text, tokens)
        general_intent, general_score = self._score_general(text, tokens)
        intent, intent_score = self._score_intent(text, tokens)

        if service_scores:
            top_score = max(service_scores.values())
            top_services = [sid for sid in self.service_ids if service_scores.get(sid) == top_score]
            category = (
                context_category
                if context_category in top_services
                else top_services[0]
            )
            chosen_intent = intent if intent_score > 0 else "overview"
            faq = self.faq(lang, "service", category, chosen_intent)
            if faq is None:
                return self._fallback(lang)
            return {
                "kind": "service",
                "category": category,
                "intent": chosen_intent,
                "confidence": round(min(0.99, 0.62 + 0.13 * top_score + 0.06 * intent_score), 2),
                "service_score": round(top_score, 2),
                "intent_score": intent_score,
                "faq": faq,
                "used_context": bool(context_category and category == context_category and not service_scores),
                "match_hits": service_hits.get(category, []),
                "suggestions": self.example_questions(lang, category, exclude_intent=chosen_intent),
            }

        if general_intent and general_score > 0:
            faq = self.faq(lang, "general", "general", general_intent)
            if faq:
                suggestions = (
                    self.example_questions(lang, None, limit=3)
                    if general_intent in ("greeting", "capabilities", "fallback")
                    else []
                )
                return {
                    "kind": "general",
                    "category": None,
                    "intent": general_intent,
                    "confidence": round(min(0.96, 0.7 + 0.08 * general_score), 2),
                    "service_score": 0.0,
                    "intent_score": general_score,
                    "faq": faq,
                    "used_context": False,
                    "match_hits": [],
                    "suggestions": suggestions,
                }

        if context_category and intent_score > 0:
            faq = self.faq(lang, "service", context_category, intent)
            if faq:
                return {
                    "kind": "service",
                    "category": context_category,
                    "intent": intent,
                    "confidence": 0.7,
                    "service_score": 0.0,
                    "intent_score": intent_score,
                    "faq": faq,
                    "used_context": True,
                    "match_hits": [],
                    "suggestions": self.example_questions(
                        lang, context_category, exclude_intent=intent
                    ),
                }

        return self._fallback(lang)

    def example_questions(
        self,
        lang: str,
        category: str | None = None,
        exclude_intent: str | None = None,
        limit: int = 3,
    ) -> list[str]:
        questions: list[str] = []
        if category:
            for intent in FOLLOW_UP_ORDER:
                if intent == exclude_intent:
                    continue
                row = self.faq(lang, "service", category, intent)
                if row:
                    questions.append(row["question"])
                if len(questions) >= limit:
                    return questions
            return questions

        # Cross-service examples for greetings, capabilities and fallbacks.
        picks = [("aadhaar", "documents"), ("scholarships", "documents"), ("passport", "process")]
        for sid, intent in picks:
            row = self.faq(lang, "service", sid, intent)
            if row:
                questions.append(row["question"])
        return questions[:limit]

    def service_names(self, lang: str) -> list[str]:
        bundle = self.kb["bundles"][lang]
        return [bundle["services"][sid]["name"] for sid in self.service_ids]

    def build_rag_context(self, lang: str, category: str | None) -> str:
        bundle = self.kb["bundles"][lang]

        def format_service(sid: str) -> str:
            meta = self.services_meta[sid]
            service = bundle["services"][sid]
            return "\n".join(
                [
                    f"### {service['name']} (id: {sid})",
                    f"Official portal: {meta['official_url']}",
                    f"Official source: {meta['official_name']}",
                    f"Summary: {service['summary']}",
                    "Eligibility:",
                    *[f"- {item}" for item in service["eligibility"]],
                    "Documents:",
                    *[f"- {item}" for item in service["documents"]],
                    "How to apply:",
                    *[f"{i}. {item}" for i, item in enumerate(service["steps"], start=1)],
                    f"Helpline: {service['helpline']}",
                    f"Note: {service['note']}",
                ]
            )

        if category and category in self.services_meta:
            return format_service(category)

        lines = [
            "No single service was clearly identified. Here is the catalogue of 10 services:"
        ]
        for sid in self.service_ids:
            meta = self.services_meta[sid]
            service = bundle["services"][sid]
            lines.append(
                f"- {service['name']} [{sid}]: {service['tagline']} | Official portal: {meta['official_url']}"
            )
        return "\n".join(lines)

    # -------------------------------------------------------------- internal
    def _score_services(
        self, text: str, tokens: list[str]
    ) -> tuple[dict[str, float], dict[str, list[str]]]:
        scores: dict[str, float] = {}
        hits: dict[str, list[str]] = {}
        for service in self.meta["services"]:
            sid = service["id"]
            score = 0.0
            matched: list[str] = []
            for keyword in service.get("keywords", []):
                weight = _match_service_keyword(keyword, text, tokens)
                if weight > 0:
                    score += weight
                    matched.append(keyword)
            for keyword in service.get("generic_keywords", []):
                weight = _match_service_keyword(keyword, text, tokens)
                if weight > 0:
                    score += 0.55 * weight
                    matched.append(keyword)
            if score > 0:
                scores[sid] = round(score + 0.01 * len(matched), 3)
                hits[sid] = matched
        return scores, hits

    def _score_intent(self, text: str, tokens: list[str]) -> tuple[str, int]:
        best_intent = "overview"
        best_score = 0
        best_priority = 99
        for intent in INTENT_ORDER:
            config = self.meta["intents"][intent]
            score = sum(
                1 for keyword in config["keywords"] if _match_intent_keyword(keyword, text, tokens)
            )
            priority = config.get("priority", 99)
            if score > best_score or (score == best_score and score > 0 and priority < best_priority):
                best_intent, best_score, best_priority = intent, score, priority
        return best_intent, best_score

    def _score_general(self, text: str, tokens: list[str]) -> tuple[str | None, int]:
        best_intent: str | None = None
        best_score = 0
        for intent, keywords in self.meta["general_intents"].items():
            score = sum(1 for kw in keywords if _match_general_keyword(kw, text, tokens))
            if score > best_score:
                best_intent, best_score = intent, score
        return best_intent, best_score

    def _fallback(self, lang: str) -> dict[str, Any]:
        labels = self.kb["bundles"][lang]["labels"]
        lines = [labels["fallback"]]
        lines.extend(f"- {name}" for name in self.service_names(lang))
        lines.extend(["", labels["can_ask"]])
        answer = "\n".join(lines)
        return {
            "kind": "fallback",
            "category": None,
            "intent": "fallback",
            "confidence": 0.2,
            "service_score": 0.0,
            "intent_score": 0.0,
            "faq": {
                "scope": "general",
                "category": "general",
                "intent": "fallback",
                "language": lang,
                "question": "",
                "answer": answer,
            },
            "used_context": False,
            "match_hits": [],
            "suggestions": self.example_questions(lang, None, limit=3),
        }
