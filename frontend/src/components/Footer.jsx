import { Phone, ShieldAlert } from 'lucide-react';
import Logo from './Logo.jsx';
import { LANGUAGES } from '../i18n/languages.js';

const HELPLINES = [
  { label: 'Aadhaar', number: '1947' },
  { label: 'Emergency', number: '112' },
  { label: 'Health', number: '108' },
  { label: 'Cyber Crime', number: '1930' },
];

export default function Footer({ t, language, onLanguageChange }) {
  const year = 2026;
  const links = [
    { href: '#home', label: t.nav.home },
    { href: '#services', label: t.nav.services },
    { href: '#how-it-works', label: t.nav.how },
    { href: '#recent', label: t.nav.recent },
    { href: '#assistant', label: t.nav.talk },
  ];

  return (
    <footer className="footer">
      <div className="container footer__grid">
        <div className="footer__brand">
          <Logo size={44} />
          <p className="footer__tagline">{t.footer.tagline}</p>
          <span className="footer__pill">
            <ShieldAlert size={15} strokeWidth={2.2} aria-hidden="true" />
            {t.footer.notOfficial}
          </span>
        </div>

        <div className="footer__col">
          <h3 className="footer__heading">{t.footer.linksTitle}</h3>
          <ul className="footer__list">
            {links.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="footer__link">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="footer__col">
          <h3 className="footer__heading">{t.footer.languagesTitle}</h3>
          <ul className="footer__list footer__list--langs">
            {LANGUAGES.map((item) => (
              <li key={item.code}>
                <button
                  type="button"
                  className={`footer__lang ${item.code === language ? 'is-active' : ''}`}
                  aria-pressed={item.code === language}
                  onClick={() => onLanguageChange(item.code)}
                >
                  <span>{item.native}</span>
                  <small>{item.name}</small>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="footer__col">
          <h3 className="footer__heading">{t.footer.helplinesTitle}</h3>
          <ul className="footer__list footer__helplines">
            {HELPLINES.map((item) => (
              <li key={item.label} className="footer__helpline">
                <span className="footer__helpline-icon">
                  <Phone size={14} strokeWidth={2.3} aria-hidden="true" />
                </span>
                <span>{item.label}</span>
                <a href={`tel:${item.number}`} className="footer__helpline-num">
                  {item.number}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="container footer__bottom">
        <p className="footer__disclaimer">{t.footer.disclaimer}</p>
        <p className="footer__copyright">
          {t.footer.copyright.replace(/©\s*\d{4}/, `© ${year}`)}
        </p>
      </div>
    </footer>
  );
}
