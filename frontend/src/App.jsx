import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Layers,
  MessageSquareText,
  Mic,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import Navbar from './components/Navbar.jsx';
import Footer from './components/Footer.jsx';
import AssistantStage from './components/AssistantStage.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import ServiceGrid from './components/ServiceGrid.jsx';
import ServiceModal from './components/ServiceModal.jsx';
import HowItWorks from './components/HowItWorks.jsx';
import RecentConversations from './components/RecentConversations.jsx';
import Toast from './components/Toast.jsx';
import { api } from './lib/api.js';
import { storage } from './lib/storage.js';
import { DEFAULT_LANGUAGE, LANGUAGES, isSupportedLanguage } from './i18n/languages.js';
import { getTranslations } from './i18n/index.js';
import { useAssistant } from './hooks/useAssistant.js';
import { useSpeechRecognition } from './hooks/useSpeechRecognition.js';
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis.js';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

function BackgroundDecor() {
  return (
    <div className="bg-decor" aria-hidden="true">
      <span className="bg-decor__blob bg-decor__blob--1" />
      <span className="bg-decor__blob bg-decor__blob--2" />
      <span className="bg-decor__blob bg-decor__blob--3" />
      <span className="bg-decor__grid" />
      <span className="bg-decor__vignette" />
    </div>
  );
}

export default function App() {
  const [initialLanguage] = useState(() => {
    const stored = storage.getLanguage();
    return isSupportedLanguage(stored) ? stored : DEFAULT_LANGUAGE;
  });

  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesError, setServicesError] = useState(false);
  const [servicesReloadKey, setServicesReloadKey] = useState(0);
  const [modal, setModal] = useState({ open: false, id: null, status: 'loading', service: null });
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [speechError, setSpeechError] = useState(null);
  const [interim, setInterim] = useState('');

  const inputRef = useRef(null);
  const modalReqRef = useRef(0);
  const pendingSpeechRef = useRef(null);
  const ttsRef = useRef({ speak: () => false, cancel: () => {} });
  const ttsEnabledRef = useRef(true);
  const ttsSupportedRef = useRef(false);
  const langRef = useRef(initialLanguage);
  const sendRef = useRef(null);
  const loadingRef = useRef(false);
  const listeningRef = useRef(false);
  const transcribingRef = useRef(false);
  const abortListeningRef = useRef(null);

  /* --------------------------- Speech output -------------------------- */
  const handleSpeechStart = useCallback(() => {
    if (pendingSpeechRef.current != null) setSpeakingMsgId(pendingSpeechRef.current);
  }, []);
  const handleSpeechEnd = useCallback(() => {
    pendingSpeechRef.current = null;
    setSpeakingMsgId(null);
  }, []);

  const tts = useSpeechSynthesis({ onStart: handleSpeechStart, onEnd: handleSpeechEnd });
  ttsRef.current = tts;
  ttsSupportedRef.current = tts.supported;

  /* ------------------------------ Chat -------------------------------- */
  const assistant = useAssistant({
    initialLanguage,
    onReply: (msg, data) => {
      if (!msg?.content || !data?.message) return;
      if (!ttsEnabledRef.current || !ttsSupportedRef.current) return;
      pendingSpeechRef.current = msg.id;
      const started = ttsRef.current.speak(msg.content, msg.language || langRef.current);
      if (!started) pendingSpeechRef.current = null;
    },
  });

  const {
    language,
    messages,
    sessionId,
    loading,
    chatError,
    suggestions,
    sessions,
    sessionsLoading,
    sessionsError,
    toast,
    changeLanguage,
    sendMessage,
    retryLast,
    resetConversation,
    openSession,
    deleteSession,
    clearHistory,
    refreshSessions,
    showToast,
    dismissToast,
  } = assistant;

  const t = useMemo(() => getTranslations(language), [language]);
  langRef.current = language;
  loadingRef.current = loading;

  const stopSpeech = useCallback(() => {
    pendingSpeechRef.current = null;
    ttsRef.current.cancel();
  }, []);

  const stopEverythingVoice = useCallback(() => {
    stopSpeech();
    if (listeningRef.current) abortListeningRef.current?.();
    setInterim('');
  }, [stopSpeech]);

  /* --------------------------- Speech input --------------------------- */
  const handleVoiceFinal = useCallback((text) => {
    setInterim('');
    sendRef.current?.(text, { fromVoice: true });
  }, []);
  const handleInterim = useCallback((text) => setInterim(text), []);
  const handleSpeechError = useCallback((code) => {
    setInterim('');
    setSpeechError(code);
  }, []);

  const {
    supported: recognitionSupported,
    listening,
    transcribing,
    start: startListening,
    stop: stopListening,
    abort: abortListening,
  } = useSpeechRecognition({
    lang: language,
    onFinal: handleVoiceFinal,
    onInterim: handleInterim,
    onError: handleSpeechError,
  });
  listeningRef.current = listening;
  transcribingRef.current = transcribing;
  abortListeningRef.current = abortListening;

  const stopSpeechRef = useRef(stopSpeech);
  stopSpeechRef.current = stopSpeech;

  const handleMicToggle = useCallback(() => {
    setSpeechError(null);
    if (transcribing) return;
    if (listening) {
      stopListening();
      return;
    }
    if (loadingRef.current) return;
    stopSpeechRef.current?.();
    // The hook validates secure-context and browser support itself, so the
    // user gets a precise error (insecure, unsupported, permission, ...).
    startListening();
  }, [listening, transcribing, startListening, stopListening]);

  /* ------------------------------ Send -------------------------------- */
  const send = useCallback(
    async (rawText) => {
      const text = String(rawText ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text || loadingRef.current) return null;
      stopSpeech();
      // Typed input or a suggestion takes over from any voice capture/upload.
      if (listeningRef.current || transcribingRef.current) abortListeningRef.current?.();
      setInterim('');
      setSpeechError(null);
      return sendMessage(text);
    },
    [sendMessage, stopSpeech],
  );
  sendRef.current = send;

  const handleRetry = useCallback(() => {
    if (loadingRef.current) return;
    stopSpeech();
    setSpeechError(null);
    retryLast();
  }, [retryLast, stopSpeech]);

  const handleClear = useCallback(() => {
    stopEverythingVoice();
    setSpeechError(null);
    resetConversation();
  }, [resetConversation, stopEverythingVoice]);

  /* --------------------------- Conversations -------------------------- */
  const scrollToAssistant = useCallback((focus = true) => {
    const target = document.getElementById('assistant');
    target?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
    if (focus) {
      window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 480);
    }
  }, []);

  const handleResume = useCallback(
    async (id) => {
      stopEverythingVoice();
      setSpeechError(null);
      const session = await openSession(id);
      if (session) scrollToAssistant(false);
    },
    [openSession, scrollToAssistant, stopEverythingVoice],
  );

  const handleDeleteSession = useCallback(
    async (id) => {
      if (id === sessionId) stopEverythingVoice();
      stopSpeech();
      await deleteSession(id);
    },
    [deleteSession, sessionId, stopEverythingVoice, stopSpeech],
  );

  const handleClearHistory = useCallback(async () => {
    stopEverythingVoice();
    stopSpeech();
    setSpeechError(null);
    await clearHistory();
  }, [clearHistory, stopEverythingVoice, stopSpeech]);

  /* ------------------------------ Modals ------------------------------ */
  const loadModalService = useCallback(async (id, lang = langRef.current) => {
    const requestId = modalReqRef.current + 1;
    modalReqRef.current = requestId;
    setModal({ open: true, id, status: 'loading', service: null });
    try {
      const data = await api.service(lang, id);
      if (modalReqRef.current !== requestId) return;
      setModal({ open: true, id, status: 'ready', service: data.service });
    } catch {
      if (modalReqRef.current !== requestId) return;
      setModal({ open: true, id, status: 'error', service: null });
    }
  }, []);

  const closeModal = useCallback(() => {
    modalReqRef.current += 1;
    setModal({ open: false, id: null, status: 'loading', service: null });
  }, []);

  const handleAskService = useCallback(
    async (service) => {
      let question = service.name;
      try {
        const data = await api.service(langRef.current, service.id);
        question = data.service?.questions?.overview || data.service?.name || service.name;
      } catch {
        /* fall back to the service name — the assistant still recognises it */
      }
      scrollToAssistant(false);
      sendRef.current?.(question);
    },
    [scrollToAssistant],
  );

  const handleAskQuestion = useCallback(
    (question) => {
      closeModal();
      window.setTimeout(() => {
        scrollToAssistant(false);
        sendRef.current?.(question);
      }, 60);
    },
    [closeModal, scrollToAssistant],
  );

  /* ---------------------------- Language ------------------------------ */
  const handleLanguageChange = useCallback(
    (code) => {
      if (!isSupportedLanguage(code) || code === language) return;
      stopEverythingVoice();
      closeModal();
      setSpeechError(null);
      pendingSpeechRef.current = null;
      ttsRef.current.cancel();
      changeLanguage(code);
    },
    [changeLanguage, closeModal, language, stopEverythingVoice],
  );

  const focusComposer = useCallback(() => {
    scrollToAssistant(true);
  }, [scrollToAssistant]);

  /* ------------------------------ Data -------------------------------- */
  // Services for the directory (refetched when the language changes).
  useEffect(() => {
    let cancelled = false;
    setServicesLoading(true);
    setServicesError(false);
    api
      .services(language)
      .then((data) => {
        if (cancelled) return;
        setServices(Array.isArray(data.services) ? data.services : []);
      })
      .catch(() => {
        if (cancelled) return;
        setServicesError(true);
      })
      .finally(() => {
        if (!cancelled) setServicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [language, servicesReloadKey]);

  // Text-to-speech toggle.
  const handleToggleTts = useCallback(() => {
    const next = !ttsEnabledRef.current;
    ttsEnabledRef.current = next;
    setTtsEnabled(next);
    if (!next) {
      pendingSpeechRef.current = null;
      ttsRef.current.cancel();
    }
  }, []);

  const handleReplay = useCallback(
    (msg) => {
      if (!ttsSupportedRef.current) return;
      if (speakingMsgId === msg.id) {
        pendingSpeechRef.current = null;
        ttsRef.current.cancel();
        return;
      }
      // Playback is an explicit user action; it works even when automatic
      // read-aloud of replies is muted.
      pendingSpeechRef.current = msg.id;
      const started = ttsRef.current.speak(msg.content, msg.language || langRef.current);
      if (!started) pendingSpeechRef.current = null;
    },
    [speakingMsgId],
  );

  const serviceCount = services.length;
  const stageState = listening ? 'listening' : transcribing || loading ? 'thinking' : tts.speaking ? 'speaking' : 'idle';

  return (
    <div className="app">
      <BackgroundDecor />

      <Navbar t={t} language={language} onLanguageChange={handleLanguageChange} onTalk={focusComposer} />

      <main>
        <section className="hero" id="home">
          <div className="container hero__grid">
            <div className="hero__copy">
              <span className="eyebrow hero__badge">
                <Sparkles size={14} strokeWidth={2.3} aria-hidden="true" />
                {t.hero.badge}
              </span>
              <h1 className="hero__title">
                <span className="gradient-text">{t.hero.titleA}</span>{' '}
                <span className="hero__title-b">{t.hero.titleB}</span>
              </h1>

              <p className="hero__welcome">
                <span className="hero__welcome-icon" aria-hidden="true">
                  <MessageSquareText size={16} strokeWidth={2.2} />
                </span>
                <span>Hello! How can I help you with public services today?</span>
              </p>

              <p className="hero__subtitle">{t.hero.subtitle}</p>

              <div className="hero__actions">
                <button type="button" className="btn btn--primary btn--lg" onClick={focusComposer}>
                  <Mic size={19} strokeWidth={2.2} aria-hidden="true" />
                  {t.nav.talk}
                </button>
                <a className="btn btn--glass btn--lg" href="#services">
                  <Layers size={18} strokeWidth={2.1} aria-hidden="true" />
                  {t.services.all}
                  {serviceCount > 0 && <span className="btn__count">{serviceCount}</span>}
                </a>
              </div>

              <div className="hero__langs" role="group" aria-label={t.common.selectLanguage}>
                {LANGUAGES.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    className={`lang-pill ${item.code === language ? 'is-active' : ''}`}
                    aria-pressed={item.code === language}
                    onClick={() => handleLanguageChange(item.code)}
                  >
                    {item.native}
                  </button>
                ))}
              </div>

              <p className="hero__trust">
                <ShieldCheck size={16} strokeWidth={2.1} aria-hidden="true" />
                {t.footer.notOfficial}
              </p>
            </div>

            <div className="hero__stage">
              <AssistantStage t={t} stageState={stageState} />
            </div>
          </div>
        </section>

        <div className="container chat-wrap">
          <ChatPanel
            t={t}
            language={language}
            messages={messages}
            loading={loading}
            chatError={chatError}
            suggestions={suggestions}
            onSend={send}
            onRetry={handleRetry}
            onClear={handleClear}
            recognitionSupported={recognitionSupported}
            listening={listening}
            transcribing={transcribing}
            interim={interim}
            speechError={speechError}
            onMicToggle={handleMicToggle}
            onDismissSpeechError={() => setSpeechError(null)}
            ttsSupported={tts.supported}
            ttsEnabled={ttsEnabled}
            onToggleTts={handleToggleTts}
            speakingMsgId={speakingMsgId}
            onReplay={handleReplay}
            onNotify={showToast}
            inputRef={inputRef}
          />
        </div>

        <ServiceGrid
          t={t}
          services={services}
          loading={servicesLoading}
          error={servicesError}
          onRetry={() => setServicesReloadKey((value) => value + 1)}
          onOpenService={loadModalService}
          onAskService={handleAskService}
        />

        <HowItWorks t={t} />

        <RecentConversations
          t={t}
          language={language}
          sessions={sessions}
          loading={sessionsLoading}
          error={sessionsError}
          activeSessionId={sessionId}
          onResume={handleResume}
          onDelete={handleDeleteSession}
          onClearAll={handleClearHistory}
          onRetry={() => refreshSessions({ silent: false })}
        />
      </main>

      <Footer t={t} language={language} onLanguageChange={handleLanguageChange} />

      <ServiceModal
        t={t}
        modal={modal}
        onClose={closeModal}
        onRetry={() => modal.id && loadModalService(modal.id)}
        onAsk={handleAskQuestion}
      />

      <Toast toast={toast} dismissLabel={t.common.dismiss} onDismiss={dismissToast} />
    </div>
  );
}
