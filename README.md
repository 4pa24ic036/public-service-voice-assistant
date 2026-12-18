# JanVaani — AI-Based Multilingual Voice Assistant for Public Services

JanVaani is a complete, runnable web application that helps citizens get clear, verified information about Indian public services by **voice or text** in **six languages** — English, ಕನ್ನಡ (Kannada), हिन्दी (Hindi), தமிழ் (Tamil), తెలుగు (Telugu) and മലയാളം (Malayalam).

The interface pairs a conversational assistant with a friendly 3D human-like avatar (Three.js) that idles, listens, thinks and speaks along with the conversation. Answers are produced in the selected language as **both text and speech**.

> **Important:** JanVaani is an informational assistant, not a government portal. It never logs in to government systems, never applies for services, and never asks for Aadhaar numbers, PAN, OTPs, bank details or passwords. Always verify details on the official portals linked in the app.

---

## Table of contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Project structure](#project-structure)
4. [Quick start (production mode)](#quick-start-production-mode)
5. [Development mode](#development-mode)
6. [Environment variables & AI configuration](#environment-variables--ai-configuration)
7. [How answers are generated](#how-answers-are-generated)
8. [Public services covered](#public-services-covered)
9. [API reference](#api-reference)
10. [Running the tests](#running-the-tests)
11. [Browser support & speech limitations](#browser-support--speech-limitations)
12. [Privacy & security notes](#privacy--security-notes)
13. [Troubleshooting](#troubleshooting)

---

## Features

- **Multilingual by design** — switch between English, Kannada, Hindi, Tamil, Telugu and Malayalam at any time from the navbar, hero or footer. UI labels, service catalogue, answers, follow-up suggestions and the spoken voice all follow the selected language. Bundled Noto Sans fonts render every script crisply.
- **Voice + text chat** — tap the microphone and speak: the browser records your question and the app's own server transcribes it, so voice input works in Chrome, Edge, Firefox and Safari alike (no dependence on the browser's built-in speech recognizer). Replies are read aloud automatically (Web Speech Synthesis) with a mute/unmute toggle, a replay button on every answer and a copy button.
- **10 public service categories** — each with localized summary, eligibility, required documents, application steps, helpline, notes and the official government website link in all six languages.
- **Real answer engine, not a hardcoded script** —
  - A curated multilingual FAQ knowledge base (336 entries = 6 languages × 10 services × 5 intents + 6 general FAQs) stored in SQLite.
  - A dependency-free NLU layer for intent detection (overview / eligibility / documents / process / official link), typo-tolerant Latin keyword matching and native-script keyword matching, plus context-aware follow-ups ("What documents are required?" after asking about Aadhaar).
  - An **optional AI layer** for any OpenAI-compatible Chat Completions provider (OpenAI, OpenRouter, Groq, Together, Ollama, LM Studio…). The model is grounded with verified context, instructed to answer only in the selected language, and its answer is script-validated server-side. If the provider is slow, fails, or replies in the wrong language, the app transparently falls back to the verified FAQ answer.
- **3D assistant** — a procedurally built, friendly human-like avatar in a futuristic scene with glowing particles, holographic rings, sound waves and smooth camera framing. It has distinct idle, listening, thinking and speaking states (lip-sync while replying), respects `prefers-reduced-motion`, scales its quality for mobile devices and gracefully shows a static fallback panel when WebGL is unavailable.
- **Conversation history** — conversations are stored in SQLite per browser (anonymous client UUID kept in `localStorage`). Resume an earlier conversation, delete one, clear all (two-step confirmation), or start a fresh thread with Clear chat. The active conversation is restored after a page reload.
- **Polished, responsive UI** — dark blue / purple glassmorphism theme with soft gradients, animated orbs, accessible focus states, keyboard-navigable language listbox, focus-trapped service modal (Esc / backdrop to close), toasts, loading indicator and friendly error handling with one-click **Retry**.
- **Safe by construction** — user text is rendered as literal text (no HTML injection), session data is scoped to the owning client id, the API validates every input, security headers are sent, and API keys stay on the server.

---

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python, Flask 3, SQLite (`sqlite3` from the standard library), `requests`, `python-dotenv` |
| AI integration | OpenAI-compatible Chat Completions REST API via `requests` (optional) |
| Speech-to-text | Browser `getUserMedia` + Web Audio recorder (16 kHz mono WAV) → `POST /api/speech/transcribe` → Google Web Speech (`SpeechRecognition`), optional OpenAI-compatible `/audio/transcriptions` API, optional offline `faster-whisper` fallback |
| Speech synthesis | Browser Web Speech API (`speechSynthesis`) |
| Frontend | React 18, Vite 6, Three.js 0.170, lucide-react icons |
| Fonts | Self-hosted via `@fontsource` (Plus Jakarta Sans + Noto Sans Devanagari / Kannada / Tamil / Telugu / Malayalam) |
| Tests | pytest (API / engine / speech-to-text tests) |

---

## Project structure

```text
public-service-voice-assistant/
├── backend/
│   ├── app.py                  # Flask app factory, CORS, security headers, SPA serving
│   ├── config.py               # Env-driven configuration
│   ├── database.py             # SQLite persistence (FAQs, sessions, messages)
│   ├── knowledge_base.py       # Loads localized service data + metadata, builds FAQ rows
│   ├── nlu.py                  # Multilingual intent detection + FAQ retrieval + RAG context
│   ├── ai_service.py           # Optional OpenAI-compatible AI layer with script validation
│   ├── speech_service.py       # Server-side speech-to-text (WAV validation + provider cascade)
│   ├── api/
│   │   └── routes.py           # REST API blueprint (/api/...)
│   ├── services/
│   │   └── chat_service.py     # Chat orchestration: validate → retrieve → AI/FAQ → persist
│   ├── models/                 # Optional offline Whisper model cache (git-ignored)
│   └── data/
│       ├── services_meta.json  # Service ids, icons, official URLs, keywords, intents
│       └── services_{en,hi,kn,ta,te,ml}.json   # Localized service content & general FAQs
├── database/
│   └── schema.sql              # Tables: faqs, sessions, messages, meta (auto-created on first run)
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js          # Dev server on 5173 with /api proxy to 127.0.0.1:5000
│   ├── public/                 # favicon.svg, manifest.webmanifest
│   └── src/
│       ├── App.jsx             # Wires speech, chat, 3D stage, modal, toasts
│       ├── main.jsx            # Fonts, CSS entry, React root
│       ├── components/         # Navbar, Hero/stage, ChatPanel, ServiceGrid, ServiceModal,
│       │                       # HowItWorks, RecentConversations, Footer, LanguageSelect, …
│       ├── hooks/              # useAssistant (chat + sessions), useSpeechRecognition
│       │                       # (mic recorder + server transcription), useSpeechSynthesis
│       ├── i18n/               # Languages + translations for all 6 languages
│       ├── lib/                # api client, storage, text helpers, service visuals
│       ├── three/              # createAssistantScene.js (scene, particles, rings, camera),
│       │                       # assistantFigure.js (procedural avatar + lip-sync)
│       └── styles/             # base.css, hero.css, sections.css, index.css
├── tests/
│   ├── conftest.py             # Isolated app + temp SQLite DB fixtures
│   ├── test_api.py             # API, NLU, AI fallback, session isolation, SPA tests
│   └── test_speech.py          # Voice transcription endpoint, WAV validation, provider cascade
├── .env.example
├── .gitignore
├── pytest.ini
├── requirements.txt
└── README.md
```

---

## Quick start (production mode)

This is the simplest way to run the complete app: Flask serves both the API and the built React frontend on one port.

**Prerequisites:** Python 3.10+ and Node.js 18+ (Node 20+ recommended) with npm.

```powershell
# 1. Go to the project folder
cd C:\ASL-Project\public-service-voice-assistant

# 2. Create and activate a virtual environment (Windows PowerShell)
python -m venv .venv
.\.venv\Scripts\Activate.ps1
# macOS / Linux:  python3 -m venv .venv && source .venv/bin/activate

# 3. Install backend dependencies
pip install -r requirements.txt

# 4. (Optional) create your .env from the template
Copy-Item .env.example .env

# 5. Install frontend dependencies and build the production bundle
cd frontend
npm install
npm run build
cd ..

# 6. Start the application
python backend\app.py
```

Open **http://127.0.0.1:5000** in Chrome, Edge, Firefox or Safari.

On first start the backend automatically creates `database/voice_assistant.db`, applies the schema and seeds the 336 FAQ entries. Startup logs look like:

```text
JanVaani ready | DB=...\database\voice_assistant.db | FAQs=336 | AI=not configured (FAQ NLU fallback) | STT=google,local
```

The default speech-to-text engine (Google Web Speech through the `SpeechRecognition` package) needs no API key or model download. If you want fully offline voice input, the optional `faster-whisper` fallback downloads its model to `backend/models/` the first time it is used (about 460 MB for the default `small` model, or set `STT_LOCAL_MODEL=base`). `GET /api/health` reports which transcription providers are ready under `speech`.

If you prefer not to activate the virtual environment, replace `python` / `pip` with `.\.venv\Scripts\python.exe` / `.\.venv\Scripts\pip.exe`.

---

## Development mode

Use two terminals for hot reload while developing:

```powershell
# Terminal 1 — Flask API on http://127.0.0.1:5000
cd C:\ASL-Project\public-service-voice-assistant
.\.venv\Scripts\Activate.ps1
python backend\app.py

# Terminal 2 — Vite dev server on http://localhost:5173
cd C:\ASL-Project\public-service-voice-assistant\frontend
npm run dev
```

Open **http://localhost:5173**. Vite proxies `/api/*` requests to `http://127.0.0.1:5000` (see `frontend/vite.config.js`), so no extra configuration is needed. Microphone capture works on `localhost` / `127.0.0.1` without HTTPS.

To rebuild the production bundle at any time:

```powershell
cd frontend
npm run build      # outputs to frontend/dist, which Flask serves
```

---

## Environment variables & AI configuration

Copy `.env.example` to `.env` in the project root and edit values as needed. Every variable is optional.

| Variable | Default | Purpose |
|---|---|---|
| `SECRET_KEY` | `dev-only-change-me` | Flask secret key |
| `HOST` | `127.0.0.1` | Bind address for `python backend/app.py` |
| `PORT` | `5000` | Port for `python backend/app.py` |
| `FLASK_DEBUG` | `0` | Set to `1` for Flask debug mode (development only) |
| `LOG_LEVEL` | `INFO` | Python logging level |
| `DATABASE_PATH` | `database/voice_assistant.db` | SQLite file location (created and seeded automatically) |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173` | Comma-separated browser origins allowed to call the API cross-origin |
| `AI_API_KEY` | *(empty)* | API key for an OpenAI-compatible provider. **Empty = built-in FAQ/NLP engine only.** |
| `AI_API_BASE_URL` | `https://api.openai.com/v1` | Base URL of the Chat Completions API (a full `.../chat/completions` URL also works) |
| `AI_MODEL` | `gpt-4o-mini` | Model name understood by your provider |
| `AI_TIMEOUT_SECONDS` | `20` | Read timeout for the provider request |
| `AI_MAX_TOKENS` | `450` | Maximum tokens in the generated answer |
| `AI_TEMPERATURE` | `0.25` | Sampling temperature |
| `STT_PROVIDER` | `auto` | Voice transcription order: `auto` = `google` → `api` (if configured) → `local`; or an explicit comma list such as `api,google`; `off` disables voice input (the UI then asks users to type) |
| `STT_GOOGLE_KEY` | *(empty)* | Optional Google Speech API key; the built-in generic key works without one |
| `STT_GOOGLE_TIMEOUT_SECONDS` | `8` | Read timeout for Google Web Speech |
| `STT_API_KEY` | *(empty)* | API key for an OpenAI-compatible `/audio/transcriptions` endpoint (separate from `AI_API_KEY`) |
| `STT_API_BASE_URL` | `https://api.openai.com/v1` | Base URL of the transcription API |
| `STT_API_MODEL` | `whisper-1` | Transcription model name (e.g. `whisper-1` on OpenAI, `whisper-large-v3-turbo` on Groq) |
| `STT_API_TIMEOUT_SECONDS` | `25` | Read timeout for the transcription API |
| `STT_LOCAL_MODEL` | `small` | Offline `faster-whisper` model (`tiny`, `base`, `small`, …) |
| `STT_LOCAL_MODEL_DIR` | `backend/models` | Where the offline model is cached |
| `STT_LOCAL_COMPUTE_TYPE` | `int8` | `faster-whisper` compute type on CPU |
| `STT_LOCAL_TIMEOUT_SECONDS` | `25` | Maximum seconds spent on the offline fallback |
| `STT_MAX_AUDIO_SECONDS` | `30` | Longest accepted recording (the browser records at most 15 s) |
| `SPEECH_MAX_AUDIO_BYTES` | `4194304` | Largest decoded WAV accepted by the transcription endpoint |
| `SPEECH_MAX_CONTENT_LENGTH` | `4194304` | Largest request body accepted by the transcription endpoint |
| `VITE_API_BASE_URL` | *(same origin)* | Frontend build-time override when the API lives on another origin |

### Enabling the AI layer

1. Put your key in `.env`:

   ```dotenv
   AI_API_KEY=your-key-here
   AI_API_BASE_URL=https://api.openai.com/v1
   AI_MODEL=gpt-4o-mini
   ```

2. Restart the backend. The health endpoint and startup log will report the AI as configured:

   ```text
   JanVaani ready | DB=... | FAQs=336 | AI=configured
   ```

   ```json
   GET /api/health  →  "ai_configured": true, "engine": "ai_with_faq_fallback"
   ```

**Examples for other OpenAI-compatible providers**

```dotenv
# OpenRouter
AI_API_BASE_URL=https://openrouter.ai/api/v1
AI_MODEL=openai/gpt-4o-mini

# Groq
AI_API_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=llama-3.3-70b-versatile

# Local Ollama (no key required by Ollama; any placeholder works)
AI_API_KEY=ollama
AI_API_BASE_URL=http://localhost:11434/v1
AI_MODEL=llama3.1
```

**Behaviour when AI is enabled**

- Service questions and open-ended questions are sent to the provider along with verified context (service details for the detected category, or the service catalogue when no category matched) and up to the last four conversation turns.
- Greetings, thanks, privacy, language-help and "can you apply for me" questions are answered directly from the FAQ engine for speed and consistency.
- The reply is rejected if it is empty, too long, or not written in the selected language's script (for hi/kn/ta/te/ml) — in all such cases, or on timeout / HTTP error / malformed provider response, the verified FAQ answer is returned instead.
- The response `engine` object tells you exactly what happened: `source` (`ai` or `faq`), `ai_configured`, `ai_attempted`, `ai_error`, `fallback_used`, `latency_ms`.

### Speech-to-text engines (voice input)

Voice input does not rely on the browser's built-in `SpeechRecognition` (which silently hangs in some webviews, is missing in Firefox and depends on a vendor service). Instead:

1. The browser records your question with `getUserMedia` + Web Audio (mono, downsampled to 16 kHz 16-bit PCM WAV). Recording stops automatically after ~1.5 s of trailing silence or after 15 s, or when you tap the mic button again. If no speech is detected within 8 s it stops and says it didn't catch that.
2. The WAV is uploaded to `POST /api/speech/transcribe` and transcribed in memory on the server (never written to disk or the database).
3. The transcript is sent to `POST /api/chat` exactly like a typed question.

Providers are tried in order until one succeeds (all failures fall through to the next; the final response lists every attempt):

| Provider | When it is used | Notes |
|---|---|---|
| `google` | Always in `auto` (first) | Google Web Speech via `SpeechRecognition`. No API key needed, works well for all six languages, needs outbound internet access. Set `STT_GOOGLE_KEY` if you have your own key. |
| `api` | In `auto` when `STT_API_KEY` is set, or when `AI_API_KEY` is set and `AI_API_BASE_URL` points to OpenAI or Groq | Any OpenAI-compatible `/audio/transcriptions` endpoint. Useful for higher accuracy or a paid SLA. |
| `local` | Always in `auto` (last fallback) | `faster-whisper` on CPU, fully offline once the model is downloaded. Accurate for English and usable for Indic languages; slower on CPU (capped at 25 s). |

Control the order with `STT_PROVIDER`, for example `STT_PROVIDER=google` (online only), `STT_PROVIDER=api,google` (paid API first), or `STT_PROVIDER=local` (fully offline; the first recording downloads the model). Set `STT_PROVIDER=off` to disable transcription entirely. If no provider is available, `/api/health` shows `"speech": {"available": false, ...}` and the UI shows a clear "transcription unavailable" message instead of hanging. Users are always told which error occurred (permission blocked, no microphone, microphone busy, no speech, network, timeout, service unavailable) in their selected language.

---

## How answers are generated

1. **Validate** the message, language, client id and session id.
2. **Load or create** the conversation (scoped to the browser's anonymous `X-Client-ID`).
3. **Analyse** the question with `backend/nlu.py`:
   - normalize Unicode and case; match service keywords in native scripts or (typo-tolerantly) in Latin script;
   - detect intent — overview, eligibility, documents, process, official link;
   - resolve follow-ups using the previous assistant answer's service category;
   - retrieve the localized FAQ row.
4. **Generate** — if AI is configured and the question is a service or open-ended question, ask the provider with grounded context, then validate the script/language.
5. **Fallback** — otherwise return the verified FAQ answer (or, when nothing matches, a friendly fallback that lists all ten services and example questions).
6. **Persist** both messages and return the answer with follow-up suggestions and engine metadata.

---

## Public services covered

| # | Service | Official portal |
|---|---|---|
| 1 | Aadhaar Services | https://uidai.gov.in/ |
| 2 | PAN Card Information | https://www.incometax.gov.in/iec/foportal/ |
| 3 | Passport Services | https://www.passportindia.gov.in/ |
| 4 | Birth & Death Certificates | https://crsorgi.gov.in/ |
| 5 | Government Scholarships | https://scholarships.gov.in/ |
| 6 | Pension Schemes | https://nsap.gov.in/ |
| 7 | Ration Card Services | https://nfsa.gov.in/ |
| 8 | Government Welfare Schemes | https://www.myscheme.gov.in/ |
| 9 | Education Services | https://www.education.gov.in/ |
| 10 | Healthcare Services | https://pmjay.gov.in/ |

Each service includes localized information, eligibility, required documents, application steps, helpline, safety notes and the official link. Content is general information for guidance — schemes and rules change, so users are always directed to verify on the official portal.

---

## API reference

All API responses are JSON (UTF-8) and send `Cache-Control: no-store`. Errors use the shape `{"error": {"code": "...", "message": "..."}}`.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Status, engine mode, FAQ/session/message counts, languages and services counts |
| `GET` | `/api/languages` | Supported languages (`code`, `name`, `native`, `bcp47`) |
| `GET` | `/api/services?lang=en` | All 10 service summaries in the requested language |
| `GET` | `/api/services/<id>?lang=en` | Full service detail: summary, eligibility, documents, steps, helpline, official link |
| `GET` | `/api/faqs?lang=en&scope=service\|general&category=aadhaar` | FAQ rows (optional filters) |
| `POST` | `/api/chat` | Ask a question — body: `{ message, language, session_id?, client_id? }` |
| `GET` | `/api/sessions?limit=10` | Recent conversations (requires `X-Client-ID` header) |
| `GET` | `/api/sessions/<id>` | One conversation with its messages (requires `X-Client-ID`) |
| `DELETE` | `/api/sessions/<id>` | Delete one conversation (requires `X-Client-ID`) |
| `DELETE` | `/api/sessions` | Delete all conversations for this client (requires `X-Client-ID`) |

- Supported language codes: `en`, `kn`, `hi`, `ta`, `te`, `ml`.
- Service ids: `aadhaar`, `pan`, `passport`, `civil-registration`, `scholarships`, `pension`, `ration-card`, `welfare`, `education`, `healthcare`.
- `X-Client-ID` must be a UUID. It is generated once per browser and stored in `localStorage` under `janvaani.clientId`. Sessions belonging to another client id return `404`.
- `POST /api/chat` example:

  ```bash
  curl -X POST http://127.0.0.1:5000/api/chat \
    -H "Content-Type: application/json" \
    -H "X-Client-ID: 6f1c2c1e-6a1e-4c55-9d0e-2f7b1d8a9b10" \
    -d '{"message":"What documents are required for a passport?","language":"en"}'
  ```

  Response (abridged):

  ```json
  {
    "session_id": "…",
    "message": { "role": "assistant", "content": "…", "language": "en", "source": "faq", "category": "passport", "intent": "documents", … },
    "suggestions": ["Who is eligible for Passport Services?", "How do I apply for Passport Services?", "What is the official website for Passport Services?"],
    "analysis": { "kind": "service", "category": "passport", "intent": "documents", "confidence": 0.98, "used_context": false },
    "engine": { "source": "faq", "ai_configured": false, "ai_attempted": false, "ai_error": false, "fallback_used": false, "latency_ms": 3 }
  }
  ```

- Error codes: `invalid_json`, `invalid_client`, `unsupported_language`, `empty_message`, `message_too_long`, `invalid_session`, `session_not_found`, `service_not_found`, `not_found`, `method_not_allowed`, `payload_too_large`, `invalid_limit`, `invalid_scope`, `server_error`.

---

## Running the tests

```powershell
cd C:\ASL-Project\public-service-voice-assistant
.\.venv\Scripts\Activate.ps1
python -m pytest -q
```

The suite (68 tests) uses an isolated temporary SQLite database for every test and makes no network calls. It covers:

- health, headers, CORS preflight and security headers;
- all 10 services in all 6 languages, official government domains, validation errors;
- FAQ retrieval and filtering;
- chat intent detection across all services and general intents, follow-up context, context switching, per-language answers, language switch mid-conversation;
- literal rendering/storage of HTML payloads;
- input validation and error codes;
- conversation listing, resumption, deletion, clear-all and strict client isolation;
- AI layer: request shape, script validation, wrong-language rejection, provider timeout/HTTP error/bad JSON/empty responses falling back to FAQ, history passing, greetings skipping the provider;
- SPA serving from `frontend/dist`, path-traversal protection, and unknown API paths returning JSON 404s;
- database seeding and persistence across restarts.

---

## Browser support & speech limitations

| Capability | Chrome / Edge (desktop & Android) | Safari | Firefox |
|---|---|---|---|
| Text chat, services, history, 3D scene | Yes | Yes | Yes |
| Voice input (speech recognition) | Yes | Limited (Safari 14.1+ uses `webkitSpeechRecognition`) | Not supported — the app shows a clear message and text input still works |
| Voice output (speech synthesis) | Yes | Yes | Yes, if OS voices are installed |

- Speech recognition and synthesis are **provided by the browser**, not by this app. Voice quality and availability for Indic languages depend on the voices installed in your operating system/browser. If no voice exists for a language, the reply is still shown as text and the avatar returns to idle automatically.
- Microphone access requires permission and a secure context (`http://localhost`, `http://127.0.0.1` or HTTPS). Opening the app via a plain `http://` LAN IP shows a "needs a secure connection" message — use localhost or serve over HTTPS.
- Recognition always requests the full locale tag for the selected language (`en-IN`, `hi-IN`, `kn-IN`, `ta-IN`, `te-IN`, `ml-IN`). In Chrome/Edge, recognition is streamed to the browser's speech service, so it needs an internet connection — if that service is unreachable the app shows a clear connection message instead of failing silently.
- The microphone never gets stuck: if the engine ends without a final result, text already recognised is submitted; a silent session reports "didn't catch that"; and an engine that never starts is aborted automatically. Every error releases the mic and returns the 3D assistant to idle.
- Voice input is sent to the browser vendor's speech service; see the note in the chat composer.
- The 3D scene needs WebGL. Without it (or with `prefers-reduced-motion`), the app shows a lightweight static assistant panel and everything else keeps working.
- The assistant does not claim official status and does not process applications, payments or personal records.

---

## Privacy & security notes

- **No sensitive data collection.** The app never asks for or stores Aadhaar numbers, PAN, OTPs, bank details or passwords. Never share such details in the chat.
- **Anonymous browser identity.** A random UUID stored in `localStorage` associates conversations with your browser only. Clearing browser data or using another browser/device starts a fresh history.
- **Server-side key.** The AI API key lives only in `.env` on the server and is never sent to the browser.
- **Isolation.** Session read/append/delete endpoints verify that the requesting `X-Client-ID` owns the conversation.
- **XSS-safe rendering.** User messages are rendered as text inside React; assistant markdown supports only bold, lists and links and escapes everything else.
- **Headers.** API and SPA responses include `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and a `Permissions-Policy` that allows only microphone for the app origin.
- **Before public deployment:** set a strong `SECRET_KEY`, restrict `CORS_ORIGINS`, serve over HTTPS, run behind a production WSGI server (e.g. `waitress` on Windows or `gunicorn` on Linux), and review the privacy policy of any AI provider you enable.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Frontend build not found` JSON at `/` | Run `npm install && npm run build` inside `frontend/`, then restart Flask |
| Page loads but says it cannot reach the assistant service | Make sure `python backend\app.py` is running on port 5000; in dev mode check the Vite proxy target |
| Microphone button shows "not supported" | Use Chrome or Edge; Firefox does not implement Web Speech recognition. Type your question instead |
| Voice input says it needs a secure connection | Open the app via `http://localhost:5000`, `http://127.0.0.1:5000` or HTTPS — browsers block microphone/speech APIs on plain `http://` LAN addresses |
| Voice input shows a connection error | Chrome/Edge's speech service is unreachable (offline, firewall, VPN or region block). Check connectivity or type; text chat and read-aloud still work |
| Voice input says microphone was blocked | Allow microphone permission for the site (address-bar icon → Site settings) and try again |
| Voice input says language is unavailable | The browser's speech service has no recogniser for that locale; type instead or switch to English |
| No voice audio | Check the speaker icon is not muted, your OS volume, and whether a voice is installed for the selected language |
| AI answers never appear | Verify `AI_API_KEY` is set in `.env` and restart; check `GET /api/health` for `"ai_configured": true`; inspect server logs for provider warnings. The app keeps working with FAQ answers |
| Port 5000 already in use | Set `PORT=5001` in `.env` and update `frontend/vite.config.js` proxy if using dev mode |
| Want a clean database | Stop the server and delete `database/voice_assistant.db` (plus any `-wal` / `-shm` files). It is re-created and seeded on next start |
| PowerShell blocks `Activate.ps1` | Run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first, or call `.\.venv\Scripts\python.exe` directly |

---

## Disclaimer

JanVaani provides general information to help citizens understand public services. It is **not** an official government website or app, and it is not affiliated with or endorsed by any government department or portal. Scheme rules, fees, documents and links can change — always confirm on the official portal before applying.
