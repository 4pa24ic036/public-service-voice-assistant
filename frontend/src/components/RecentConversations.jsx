import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  History,
  Languages,
  MessageSquareText,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatRelativeTime } from '../i18n/index.js';
import { getLanguage } from '../i18n/languages.js';

export default function RecentConversations({
  t,
  language,
  sessions,
  loading,
  error,
  activeSessionId,
  onResume,
  onDelete,
  onClearAll,
  onRetry,
}) {
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef(null);

  useEffect(
    () => () => {
      window.clearTimeout(confirmTimer.current);
    },
    [],
  );

  // Leaving the confirmation state pending should expire on its own.
  useEffect(() => {
    if (!confirming) return undefined;
    confirmTimer.current = window.setTimeout(() => setConfirming(false), 4500);
    return () => window.clearTimeout(confirmTimer.current);
  }, [confirming]);

  const handleClearAll = async () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    window.clearTimeout(confirmTimer.current);
    setConfirming(false);
    await onClearAll();
  };

  const hasSessions = sessions.length > 0;

  return (
    <section className="section recent" id="recent">
      <div className="container">
        <div className="recent__panel glass">
          <header className="recent__head">
            <div>
              <span className="eyebrow">{t.recent.eyebrow}</span>
              <h2 className="section__title recent__title">{t.recent.title}</h2>
              <p className="recent__subtitle">{t.recent.subtitle}</p>
            </div>
            {hasSessions && !loading && (
              <button
                type="button"
                className={`btn btn--sm recent__clear ${confirming ? 'btn--danger' : 'btn--ghost'}`}
                onClick={handleClearAll}
                title={t.recent.clearAll}
              >
                <Trash2 size={15} strokeWidth={2.2} aria-hidden="true" />
                {confirming ? t.recent.confirmClear : t.recent.clearAll}
              </button>
            )}
          </header>

          {loading && (
            <div className="recent__list" role="status" aria-live="polite">
              <span className="recent__loading">
                <span className="spinner" aria-hidden="true" />
                {t.recent.loading}
              </span>
              {[0, 1].map((item) => (
                <div className="session session--skeleton" key={item} aria-hidden="true">
                  <span className="skeleton skeleton--tile" />
                  <div className="session__main">
                    <span className="skeleton skeleton--title" />
                    <span className="skeleton skeleton--line" />
                    <span className="skeleton skeleton--line skeleton--short" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && error && (
            <div className="recent__state" role="alert">
              <span className="state-card__icon state-card__icon--error">
                <AlertCircle size={24} strokeWidth={2} aria-hidden="true" />
              </span>
              <p>{t.recent.error}</p>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry}>
                <RotateCcw size={15} strokeWidth={2.3} aria-hidden="true" />
                {t.services.retry}
              </button>
            </div>
          )}

          {!loading && !error && !hasSessions && (
            <div className="recent__state">
              <span className="state-card__icon">
                <History size={26} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <strong>{t.recent.emptyTitle}</strong>
              <p>{t.recent.emptyBody}</p>
            </div>
          )}

          {!loading && !error && hasSessions && (
            <ul className="recent__list">
              {sessions.map((session) => {
                const active = session.id === activeSessionId;
                const lang = getLanguage(session.language);
                return (
                  <li className={`session ${active ? 'is-active' : ''}`} key={session.id}>
                    <span className="session__icon" aria-hidden="true">
                      <MessageSquareText size={19} strokeWidth={2} />
                    </span>
                    <div className="session__main">
                      <div className="session__top">
                        <h3 className="session__title">{session.title}</h3>
                        {active && (
                          <span className="session__active">
                            <span className="session__active-dot" aria-hidden="true" />
                            {t.recent.active}
                          </span>
                        )}
                      </div>
                      <p className="session__preview">{session.preview || session.title}</p>
                      <div className="session__meta">
                        <span>
                          <Languages size={13} strokeWidth={2.2} aria-hidden="true" />
                          {lang.native}
                        </span>
                        <span>
                          <Clock size={13} strokeWidth={2.2} aria-hidden="true" />
                          {formatRelativeTime(session.updated_at, language)}
                        </span>
                        {typeof session.message_count === 'number' && (
                          <span className="session__count">{session.message_count}</span>
                        )}
                      </div>
                    </div>
                    <div className="session__actions">
                      <button
                        type="button"
                        className="btn btn--soft btn--sm session__resume"
                        onClick={() => onResume(session.id)}
                        disabled={active}
                        title={t.recent.resume}
                      >
                        <Play size={13} strokeWidth={2.5} fill="currentColor" aria-hidden="true" />
                        {t.recent.resume}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        onClick={() => onDelete(session.id)}
                        aria-label={`${t.recent.delete}: ${session.title}`}
                        title={t.recent.delete}
                      >
                        <Trash2 size={17} strokeWidth={2.1} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
