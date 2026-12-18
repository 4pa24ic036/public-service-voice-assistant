import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  MessageSquareText,
  RotateCcw,
  Sparkles,
  Star,
} from 'lucide-react';
import { SERVICE_ICONS, hexToRgb } from '../lib/serviceVisuals.js';

function ServicesSkeleton() {
  return (
    <div className="services__grid" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <div className="service-card service-card--skeleton" key={index}>
          <span className="skeleton skeleton--tile" />
          <span className="skeleton skeleton--title" />
          <span className="skeleton skeleton--line" />
          <span className="skeleton skeleton--line skeleton--short" />
          <span className="skeleton skeleton--line skeleton--shorter" />
          <span className="skeleton skeleton--button" />
        </div>
      ))}
    </div>
  );
}

export default function ServiceGrid({ t, services, loading, error, onRetry, onOpenService, onAskService }) {
  const [filter, setFilter] = useState('all');

  const popularCount = useMemo(() => services.filter((service) => service.popular).length, [services]);
  const visible = useMemo(
    () => (filter === 'popular' ? services.filter((service) => service.popular) : services),
    [filter, services],
  );

  return (
    <section className="section services" id="services">
      <div className="container">
        <header className="section__head">
          <span className="eyebrow">
            <Sparkles size={14} strokeWidth={2.3} aria-hidden="true" />
            {t.services.eyebrow}
          </span>
          <h2 className="section__title">{t.services.title}</h2>
          <p className="section__subtitle">{t.services.subtitle}</p>
        </header>

        <div className="services__tabs" role="tablist" aria-label={t.services.title}>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`filter-tab ${filter === 'all' ? 'is-active' : ''}`}
            onClick={() => setFilter('all')}
          >
            {t.services.all}
            {!loading && !error && <span className="filter-tab__count">{services.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'popular'}
            className={`filter-tab ${filter === 'popular' ? 'is-active' : ''}`}
            onClick={() => setFilter('popular')}
          >
            <Star size={14} strokeWidth={2.2} aria-hidden="true" />
            {t.services.popular}
            {!loading && !error && <span className="filter-tab__count">{popularCount}</span>}
          </button>
        </div>

        <div className="services__body" role="tabpanel">
          {loading && <ServicesSkeleton />}

          {!loading && error && (
            <div className="state-card" role="alert">
              <span className="state-card__icon state-card__icon--error">
                <AlertCircle size={26} strokeWidth={2} aria-hidden="true" />
              </span>
              <p>{t.services.error}</p>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry}>
                <RotateCcw size={15} strokeWidth={2.3} aria-hidden="true" />
                {t.services.retry}
              </button>
            </div>
          )}

          {!loading && !error && (
            <div className="services__grid">
              {visible.map((service, index) => {
                const Icon = SERVICE_ICONS[service.icon] || Sparkles;
                const rgb = hexToRgb(service.accent);
                return (
                  <article
                    key={service.id}
                    className="service-card"
                    style={{ '--accent-rgb': rgb, '--delay': `${Math.min(index, 9) * 45}ms` }}
                  >
                    <div className="service-card__top">
                      <span className="service-card__icon" aria-hidden="true">
                        <Icon size={24} strokeWidth={2} />
                      </span>
                      {service.popular && (
                        <span className="service-card__tag">
                          <Star size={12} strokeWidth={2.4} fill="currentColor" aria-hidden="true" />
                          {t.services.popular}
                        </span>
                      )}
                    </div>
                    <h3 className="service-card__title">{service.name}</h3>
                    <p className="service-card__tagline">{service.tagline}</p>
                    <p className="service-card__summary">{service.summary}</p>
                    <div className="service-card__actions">
                      <button
                        type="button"
                        className="btn btn--soft btn--sm service-card__details"
                        onClick={() => onOpenService(service.id)}
                      >
                        {t.services.details}
                        <ArrowRight size={15} strokeWidth={2.3} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm service-card__ask"
                        onClick={() => onAskService(service)}
                      >
                        <MessageSquareText size={15} strokeWidth={2.2} aria-hidden="true" />
                        {t.services.ask}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
