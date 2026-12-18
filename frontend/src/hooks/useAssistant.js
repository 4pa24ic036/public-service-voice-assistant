import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { getClientId, storage } from '../lib/storage.js';
import { getLanguage, isSupportedLanguage } from '../i18n/languages.js';
import { getTranslations, interpolate } from '../i18n/index.js';

let localCounter = 0;
function localId() {
  localCounter += 1;
  return `local-${Date.now()}-${localCounter}`;
}

function normalizeMessage(message) {
  return {
    id: message.id ?? localId(),
    role: message.role,
    content: message.content,
    language: message.language || 'en',
    source: message.source || 'faq',
    category: message.category || null,
    intent: message.intent || null,
    createdAt: message.createdAt || message.created_at || new Date().toISOString(),
  };
}

/**
 * Chat + conversation-history state for the assistant.
 * All server calls are scoped to the anonymous per-browser client id.
 */
export function useAssistant({ initialLanguage = 'en', onReply } = {}) {
  const [language, setLanguage] = useState(initialLanguage);
  const [messages, setMessages] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [chatError, setChatError] = useState(null);
  const [suggestions, setSuggestions] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState(false);
  const [toast, setToast] = useState(null);
  const [clientId] = useState(() => getClientId());

  const langRef = useRef(language);
  langRef.current = language;
  const sessionRef = useRef(null);
  sessionRef.current = sessionId;
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;
  const seqRef = useRef(0);
  const controllerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const mountedRef = useRef(true);

  const showToast = useCallback((message, tone = 'info') => {
    if (!mountedRef.current) return;
    window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, tone });
    toastTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setToast(null);
    }, 3200);
  }, []);

  const dismissToast = useCallback(() => {
    window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const applyLanguage = useCallback((code) => {
    if (!isSupportedLanguage(code)) return;
    langRef.current = code;
    setLanguage(code);
    storage.setLanguage(code);
  }, []);

  const refreshSessions = useCallback(
    async ({ silent = true } = {}) => {
      if (!silent) setSessionsLoading(true);
      try {
        const data = await api.sessions({ clientId, limit: 10 });
        if (!mountedRef.current) return;
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setSessionsError(false);
      } catch {
        if (mountedRef.current) setSessionsError(true);
      } finally {
        if (mountedRef.current) setSessionsLoading(false);
      }
    },
    [clientId],
  );

  // Boot: fetch history list and resume the last active conversation if any.
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    refreshSessions({ silent: false });

    const activeId = storage.getActiveSession();
    if (activeId) {
      api
        .session({ sessionId: activeId, clientId })
        .then((data) => {
          if (cancelled || !data?.session) return;
          const s = data.session;
          const loaded = (s.messages || []).map(normalizeMessage);
          if (!loaded.length) {
            storage.setActiveSession(null);
            return;
          }
          sessionRef.current = s.id;
          setSessionId(s.id);
          setMessages(loaded);
          if (isSupportedLanguage(s.language)) applyLanguage(s.language);
          setSuggestions(null);
        })
        .catch(() => {
          if (!cancelled) storage.setActiveSession(null);
        });
    }

    return () => {
      cancelled = true;
      mountedRef.current = false;
      controllerRef.current?.abort();
      window.clearTimeout(toastTimerRef.current);
    };
  }, [applyLanguage, clientId, refreshSessions]);

  // Keep <html lang> and storage in sync with the selected language.
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.lang = language;
    storage.setLanguage(language);
  }, [language]);

  const changeLanguage = useCallback(
    (code) => {
      if (!isSupportedLanguage(code) || code === langRef.current) return;
      applyLanguage(code);
      setSuggestions(null);
      const t = getTranslations(code);
      showToast(interpolate(t.toast.languageChanged, { language: getLanguage(code).native }));
    },
    [applyLanguage, showToast],
  );

  const sendMessage = useCallback(
    async (rawText) => {
      const text = String(rawText ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return null;
      const clipped = text.slice(0, 1000);
      seqRef.current += 1;
      const seq = seqRef.current;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const lang = langRef.current;
      const userMsg = {
        id: localId(),
        role: 'user',
        content: clipped,
        language: lang,
        createdAt: new Date().toISOString(),
        pending: true,
      };

      setMessages((prev) => [...prev, userMsg]);
      setLoading(true);
      setChatError(null);
      setSuggestions(null);

      try {
        const data = await api.chat({
          message: clipped,
          language: lang,
          sessionId: sessionRef.current,
          clientId,
          signal: controller.signal,
        });
        if (seq !== seqRef.current) return null;

        sessionRef.current = data.session_id;
        setSessionId(data.session_id);
        storage.setActiveSession(data.session_id);
        const assistantMsg = normalizeMessage(data.message);
        setMessages((prev) => [
          ...prev.map((item) => (item.id === userMsg.id ? { ...item, pending: false } : item)),
          assistantMsg,
        ]);
        setSuggestions(
          Array.isArray(data.suggestions) && data.suggestions.length ? data.suggestions : null,
        );
        refreshSessions();
        onReplyRef.current?.(assistantMsg, data);
        return data;
      } catch (error) {
        if (error?.aborted || seq !== seqRef.current) return null;
        const t = getTranslations(lang);
        const isNetwork = error?.code === 'network_error' || error?.code === 'timeout';
        setMessages((prev) =>
          prev.map((item) =>
            item.id === userMsg.id ? { ...item, pending: false, failed: true } : item,
          ),
        );
        setChatError({
          message: isNetwork ? t.errors.network : t.errors.chat,
          retryText: clipped,
          tone: isNetwork ? 'network' : 'server',
        });
        return null;
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [clientId, refreshSessions],
  );

  const retryLast = useCallback(() => {
    const retryText = chatError?.retryText;
    if (!retryText || loading) return;
    setChatError(null);
    setMessages((prev) => {
      let failedIndex = -1;
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        if (prev[i].role === 'user' && prev[i].failed) {
          failedIndex = i;
          break;
        }
      }
      if (failedIndex === -1) return prev;
      return prev.filter((_, index) => index !== failedIndex);
    });
    sendMessage(retryText);
  }, [chatError, loading, sendMessage]);

  const resetConversation = useCallback(
    ({ silent = false } = {}) => {
      seqRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      sessionRef.current = null;
      setSessionId(null);
      storage.setActiveSession(null);
      setMessages([]);
      setLoading(false);
      setChatError(null);
      setSuggestions(null);
      if (!silent) showToast(getTranslations(langRef.current).toast.chatCleared);
    },
    [showToast],
  );

  const openSession = useCallback(
    async (id) => {
      try {
        const data = await api.session({ sessionId: id, clientId });
        const s = data.session;
        seqRef.current += 1;
        controllerRef.current?.abort();
        controllerRef.current = null;
        sessionRef.current = s.id;
        setSessionId(s.id);
        storage.setActiveSession(s.id);
        if (isSupportedLanguage(s.language)) applyLanguage(s.language);
        setMessages((s.messages || []).map(normalizeMessage));
        setSuggestions(null);
        setChatError(null);
        setLoading(false);
        return s;
      } catch {
        showToast(getTranslations(langRef.current).toast.sessionError, 'error');
        return null;
      }
    },
    [applyLanguage, clientId, showToast],
  );

  const deleteSession = useCallback(
    async (id) => {
      try {
        await api.deleteSession({ sessionId: id, clientId });
        setSessions((prev) => prev.filter((item) => item.id !== id));
        if (sessionRef.current === id) resetConversation({ silent: true });
        showToast(getTranslations(langRef.current).toast.sessionDeleted);
        return true;
      } catch {
        showToast(getTranslations(langRef.current).toast.sessionError, 'error');
        return false;
      }
    },
    [clientId, resetConversation, showToast],
  );

  const clearHistory = useCallback(async () => {
    try {
      await api.clearSessions({ clientId });
      setSessions([]);
      setSessionsError(false);
      resetConversation({ silent: true });
      showToast(getTranslations(langRef.current).toast.historyCleared);
      return true;
    } catch {
      showToast(getTranslations(langRef.current).toast.sessionError, 'error');
      return false;
    }
  }, [clientId, resetConversation, showToast]);

  return {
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
  };
}
