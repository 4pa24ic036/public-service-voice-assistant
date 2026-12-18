import {
  AlertCircle,
  BadgeCheck,
  Check,
  Copy,
  Mic,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { INTL_LOCALES } from '../i18n/languages.js';
import { formatClock } from '../lib/text.js';
import MarkdownLite from './MarkdownLite.jsx';

const copyToClipboard = async (text) => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
};

export default function ChatPanel({
  t,
  language,
  messages,
  loading,
  chatError,
  suggestions,
  onSend,
  onRetry,
  onClear,
  recognitionSupported,
  listening,
  transcribing,
  interim,
  speechError,
  onMicToggle,
  onDismissSpeechError,
  ttsSupported,
  ttsEnabled,
  onToggleTts,
  speakingMsgId,
  onReplay,
  onNotify,
  inputRef,
}) {
  const [inputValue, setInputValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const textareaRef = useRef(null);
  const formRef = useRef(null);
  const scrollRef = useRef(null);
  const copyTimerRef = useRef(null);
  const locale = INTL_LOCALES[language] || 'en-IN';

  const setTextareaRef = useCallback(
    (node) => {
      textareaRef.current = node;
      if (typeof inputRef === 'function') inputRef(node);
      else if (inputRef) inputRef.current = node;
    },
    [inputRef],
  );

  // Auto-grow the composer.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [inputValue]);

  // Stick to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, interim, suggestions, chatError, speechError]);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const handleCopy = async (msg) => {
    const ok = await copyToClipboard(msg.content);
    onNotify(ok ? t.toast.copied : t.toast.copyFailed, ok ? 'info' : 'error');
    if (!ok) return;
    setCopiedId(msg.id);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1900);
  };

  const submit = () => {
    const text = inputValue.replace(/\s+/g, ' ').trim();
    if (!text || loading) return;
    setInputValue('');
    onSend(text);
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
      event.preventDefault();
      if (formRef.current?.requestSubmit) formRef.current.requestSubmit();
      else submit();
    }
  };

  const hasMessages = messages.length > 0;
  const welcome = { id: 'welcome', role: 'assistant', content: t.chat.welcome, source: 'welcome' };
  const visibleSuggestions = hasMessages ? suggestions || [] : loading || chatError ? [] : t.chat.suggestions || [];
  const showSuggestLabel = hasMessages && visibleSuggestions.length > 0;
  const canClear = hasMessages || loading || Boolean(chatError);
  const speechErrorText = speechError ? t.speech[speechError] || t.speech.generic : '';

  return (
    <section className="chat glass" id="assistant" aria-label={t.chat.role}>
      <header className="chat__header">
        <div className="chat__identity">
          <span className="chat__avatar" aria-hidden="true">
            <Sparkles size={20} strokeWidth={2.2} />
          </span>
          <div className="chat__identity-text">
            <div className="chat__name-row">
              <h2 className="chat__name">{t.chat.name}</h2>
              <span className="chat__online" aria-hidden="true" />
            </div>
            <p className="chat__role">{t.chat.role}</p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm chat__clear"
          onClick={onClear}
          disabled={!canClear}
          title={t.chat.clearChat}
        >
          <Trash2 size={16} strokeWidth={2.1} aria-hidden="true" />
          <span>{t.chat.clearChat}</span>
        </button>
      </header>

      <div className="chat__messages" ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions text" tabIndex={0}>
        {/* Greeting bubble is always shown at the top of the thread. */}
        <article className="msg msg--assistant">
          <span className="msg__avatar" aria-hidden="true">
            <Sparkles size={15} strokeWidth={2.3} />
          </span>
          <div className="msg__body">
            <div className="msg__meta">
              <span className="msg__name">{t.chat.name}</span>
            </div>
            <div className="bubble bubble--assistant">
              <MarkdownLite content={welcome.content} />
            </div>
          </div>
        </article>

        {messages.map((msg) =>
          msg.role === 'assistant' ? (
            <article key={msg.id} className="msg msg--assistant">
              <span className="msg__avatar" aria-hidden="true">
                <Sparkles size={15} strokeWidth={2.3} />
              </span>
              <div className="msg__body">
                <div className="msg__meta">
                  <span className="msg__name">{t.chat.name}</span>
                  {msg.createdAt && (
                    <time className="msg__time" dateTime={msg.createdAt}>
                      {formatClock(msg.createdAt, locale)}
                    </time>
                  )}
                </div>
                <div className="bubble bubble--assistant">
                  <MarkdownLite content={msg.content} />
                </div>
                <div className="msg__actions">
                  {msg.source === 'ai' && (
                    <span className="source-badge source-badge--ai">
                      <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
                      {t.chat.sourceAi}
                    </span>
                  )}
                  {msg.source === 'faq' && (
                    <span className="source-badge source-badge--faq">
                      <BadgeCheck size={13} strokeWidth={2.2} aria-hidden="true" />
                      {t.chat.sourceFaq}
                    </span>
                  )}
                  <button
                    type="button"
                    className={`msg__action ${copiedId === msg.id ? 'is-done' : ''}`}
                    onClick={() => handleCopy(msg)}
                    title={t.chat.copy}
                    aria-label={t.chat.copy}
                  >
                    {copiedId === msg.id ? (
                      <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                    ) : (
                      <Copy size={14} strokeWidth={2.1} aria-hidden="true" />
                    )}
                    <span>{copiedId === msg.id ? t.chat.copied : t.chat.copy}</span>
                  </button>
                  {ttsSupported && (
                    <button
                      type="button"
                      className={`msg__action ${speakingMsgId === msg.id ? 'is-speaking' : ''}`}
                      onClick={() => onReplay(msg)}
                      title={speakingMsgId === msg.id ? t.chat.stop : t.chat.replay}
                      aria-label={speakingMsgId === msg.id ? t.chat.stop : t.chat.replay}
                      aria-pressed={speakingMsgId === msg.id}
                    >
                      {speakingMsgId === msg.id ? (
                        <Square size={13} strokeWidth={2.4} fill="currentColor" aria-hidden="true" />
                      ) : (
                        <Volume2 size={15} strokeWidth={2.1} aria-hidden="true" />
                      )}
                      <span>{speakingMsgId === msg.id ? t.chat.stop : t.chat.replay}</span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          ) : (
            <article
              key={msg.id}
              className={`msg msg--user ${msg.pending ? 'is-pending' : ''} ${msg.failed ? 'is-failed' : ''}`}
            >
              <div className="msg__body">
                <div className="msg__meta">
                  {msg.createdAt && (
                    <time className="msg__time" dateTime={msg.createdAt}>
                      {formatClock(msg.createdAt, locale)}
                    </time>
                  )}
                  <span className="msg__name">{t.chat.you}</span>
                </div>
                <div className="bubble bubble--user">{msg.content}</div>
              </div>
            </article>
          ),
        )}

        {loading && (
          <article className="msg msg--assistant">
            <span className="msg__avatar" aria-hidden="true">
              <Sparkles size={15} strokeWidth={2.3} />
            </span>
            <div className="msg__body">
              <div className="bubble bubble--assistant bubble--typing" role="status" aria-live="polite">
                <span className="typing" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="typing__label">{t.chat.thinking}</span>
              </div>
            </div>
          </article>
        )}
      </div>

      {visibleSuggestions.length > 0 && (
        <div className="chat__suggestions">
          {showSuggestLabel && <span className="chat__suggestions-label">{t.chat.followUp}</span>}
          <div className="chat__chips">
            {visibleSuggestions.map((suggestion, index) => (
              <button
                key={`${suggestion}-${index}`}
                type="button"
                className="chip"
                onClick={() => {
                  if (!loading) onSend(suggestion);
                }}
                disabled={loading}
              >
                <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
                <span>{suggestion}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="chat__alerts">
        {chatError && (
          <div className="alert alert--error" role="alert">
            <AlertCircle size={18} strokeWidth={2.2} aria-hidden="true" />
            <span className="alert__text">{chatError.message}</span>
            <button type="button" className="alert__action" onClick={onRetry} disabled={loading}>
              <RotateCcw size={14} strokeWidth={2.3} aria-hidden="true" />
              {t.chat.retry}
            </button>
          </div>
        )}
        {speechError && (
          <div className="alert alert--warn" role="alert">
            <AlertCircle size={18} strokeWidth={2.2} aria-hidden="true" />
            <span className="alert__text">{speechErrorText}</span>
            <button
              type="button"
              className="alert__close"
              onClick={onDismissSpeechError}
              aria-label={t.common.dismiss}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <form
        className="composer"
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {(listening || transcribing) && (
          <div className="composer__listening" role="status" aria-live="polite">
            <span className="composer__listening-icon" aria-hidden="true">
              {transcribing ? (
                <span className="spinner spinner--sm" />
              ) : (
                <Mic size={15} strokeWidth={2.4} />
              )}
            </span>
            <span className="composer__listening-text">
              {transcribing ? t.chat.transcribing : interim || t.stage.listening}
            </span>
            <span className="composer__wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
        )}

        <div className={`composer__box ${listening ? 'is-listening' : ''} ${transcribing ? 'is-transcribing' : ''}`}>
          <div className="composer__field">
            {/* Single-line, ellipsis-safe placeholder so long translations never clip. */}
            {!inputValue && !focused && (
              <span className="composer__placeholder" aria-hidden="true">
                {t.chat.placeholder}
              </span>
            )}
            <textarea
              ref={setTextareaRef}
              className="composer__input"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value.slice(0, 1000))}
              onKeyDown={handleKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              aria-label={t.chat.placeholder}
              rows={1}
              maxLength={1000}
              enterKeyHint="send"
              autoComplete="off"
            />
          </div>
          <button
            type="button"
            className={`composer__mic ${listening ? 'is-listening' : ''} ${transcribing ? 'is-busy' : ''}`}
            onClick={onMicToggle}
            disabled={transcribing}
            aria-pressed={listening}
            aria-label={transcribing ? t.chat.transcribing : listening ? t.chat.micStop : t.chat.micStart}
            title={
              transcribing
                ? t.chat.transcribing
                : recognitionSupported
                  ? listening
                    ? t.chat.micStop
                    : t.chat.micStart
                  : t.chat.micUnsupported
            }
          >
            {transcribing ? (
              <span className="spinner spinner--sm" aria-hidden="true" />
            ) : listening ? (
              <Square size={17} strokeWidth={2.6} fill="currentColor" aria-hidden="true" />
            ) : (
              <Mic size={20} strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>
          <button
            type="submit"
            className="composer__send"
            disabled={!inputValue.trim() || loading}
            aria-label={t.chat.send}
            title={t.chat.send}
          >
            <Send size={18} strokeWidth={2.3} aria-hidden="true" />
          </button>
        </div>

        <div className="composer__meta">
          {ttsSupported && (
            <button
              type="button"
              className={`tts-toggle ${ttsEnabled ? 'is-on' : ''}`}
              onClick={onToggleTts}
              aria-pressed={ttsEnabled}
              title={ttsEnabled ? t.chat.ttsOn : t.chat.ttsOff}
              aria-label={ttsEnabled ? t.chat.ttsOn : t.chat.ttsOff}
            >
              {ttsEnabled ? (
                <Volume2 size={16} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <VolumeX size={16} strokeWidth={2.2} aria-hidden="true" />
              )}
            </button>
          )}
          <p className="composer__privacy">
            <ShieldCheck size={15} strokeWidth={2.1} aria-hidden="true" />
            <span>{t.chat.privacyNote}</span>
          </p>
        </div>
      </form>
    </section>
  );
}
