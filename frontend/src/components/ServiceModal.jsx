import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ExternalLink,
  FileText,
  Info,
  ListChecks,
  ListOrdered,
  MessageSquareText,
  Phone,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { SERVICE_ICONS, hexToRgb } from '../lib/serviceVisuals.js';

const ASK_INTENTS = ['documents', 'eligibility', 'process', 'link'];

export default function ServiceModal({ t, modal, onClose, onRetry, onAsk }) {
  const open = Boolean(modal?.open);
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Lock page scroll, move focus into the dialog and restore it on close.
  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 30);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll(
          'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        window.setTimeout(() => previouslyFocused.focus(), 0);
      }
    };
  }, [open]);

  if (!open) return null;

  const { status, service } = modal;
  const Icon = SERVICE_ICONS[service?.icon] || Sparkles;
  const accent = service?.accent || '#6366f1';
  const rgb = hexToRgb(accent);
  const loading = status === 'loading';
  const failed = status === 'error';

  return createPortal(
    <div
      className="modal"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        className="modal__panel"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={service?.name || t.services.title}
        style={{ '--accent-rgb': rgb }}
      >
        <button
          type="button"
          ref={closeRef}
          className="modal__close"
          onClick={onClose}
          aria-label={t.modal.close}
          title={t.modal.close}
        >
          <X size={20} strokeWidth={2.3} aria-hidden="true" />
        </button>

        {loading && (
          <div className="modal__state" role="status" aria-live="polite">
            <span className="spinner spinner--lg" aria-hidden="true" />
            <p>{t.services.loading}</p>
          </div>
        )}

        {failed && (
          <div className="modal__state" role="alert">
            <span className="state-card__icon state-card__icon--error">
              <AlertCircle size={28} strokeWidth={2} aria-hidden="true" />
            </span>
            <p>{t.services.error}</p>
            <button type="button" className="btn btn--soft btn--sm" onClick={onRetry}>
              <RotateCcw size={15} strokeWidth={2.3} aria-hidden="true" />
              {t.services.retry}
            </button>
          </div>
        )}

        {!loading && !failed && service && (
          <>
            <header className="modal__hero">
              <span className="modal__icon" aria-hidden="true">
                <Icon size={30} strokeWidth={1.9} />
              </span>
              <div className="modal__hero-text">
                <span className="modal__kicker">{service.labels?.official_source}</span>
                <h2 className="modal__title" id="service-modal-title">
                  {service.name}
                </h2>
                <p className="modal__tagline">{service.tagline}</p>
              </div>
            </header>

            <div className="modal__body">
              <p className="modal__summary">{service.summary}</p>

              {service.questions && (
                <section className="modal__ask" aria-label={t.modal.ask}>
                  <h3 className="modal__ask-title">
                    <MessageSquareText size={16} strokeWidth={2.2} aria-hidden="true" />
                    {t.modal.ask}
                  </h3>
                  <div className="modal__ask-chips">
                    {ASK_INTENTS.map((key) =>
                      service.questions[key] ? (
                        <button
                          key={key}
                          type="button"
                          className="chip chip--accent"
                          onClick={() => onAsk?.(service.questions[key], service)}
                        >
                          {service.labels?.[key] || key}
                        </button>
                      ) : null,
                    )}
                  </div>
                </section>
              )}

              <div className="modal__layout">
                <div className="modal__main">
                  <section className="modal__section">
                    <h3 className="modal__heading">
                      <span className="modal__heading-icon">
                        <ListChecks size={17} strokeWidth={2.2} aria-hidden="true" />
                      </span>
                      {service.labels?.eligibility}
                    </h3>
                    <ul className="modal__list modal__list--check">
                      {(service.eligibility || []).map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ul>
                  </section>

                  <section className="modal__section">
                    <h3 className="modal__heading">
                      <span className="modal__heading-icon">
                        <FileText size={17} strokeWidth={2.2} aria-hidden="true" />
                      </span>
                      {service.labels?.documents}
                    </h3>
                    <ul className="modal__list modal__list--docs">
                      {(service.documents || []).map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ul>
                  </section>

                  <section className="modal__section">
                    <h3 className="modal__heading">
                      <span className="modal__heading-icon">
                        <ListOrdered size={17} strokeWidth={2.2} aria-hidden="true" />
                      </span>
                      {service.labels?.process}
                    </h3>
                    <ol className="modal__steps">
                      {(service.steps || []).map((item, index) => (
                        <li key={index}>
                          <span className="modal__step-num" aria-hidden="true">
                            {index + 1}
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                </div>

                <aside className="modal__side">
                  <section className="modal__card modal__card--link">
                    <h4>{service.labels?.link}</h4>
                    <a
                      className="btn btn--primary btn--sm modal__visit"
                      href={service.official_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t.modal.visit}
                      <ExternalLink size={15} strokeWidth={2.2} aria-hidden="true" />
                    </a>
                    <p className="modal__source">
                      {service.labels?.official_source}: {service.official_name}
                    </p>
                    <p className="modal__url">{service.official_url}</p>
                  </section>

                  <section className="modal__card">
                    <h4>
                      <Phone size={15} strokeWidth={2.2} aria-hidden="true" />
                      {t.modal.helpline}
                    </h4>
                    <p className="modal__helpline">{service.helpline}</p>
                  </section>

                  <section className="modal__card modal__card--note">
                    <h4>
                      <Info size={15} strokeWidth={2.2} aria-hidden="true" />
                      {t.modal.note}
                    </h4>
                    <p>{service.note}</p>
                  </section>
                </aside>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
