import { useEffect, useRef, useState } from 'react';
import { Menu, MessageSquareText, X } from 'lucide-react';
import Logo from './Logo.jsx';
import LanguageSelect from './LanguageSelect.jsx';

export default function Navbar({ t, language, onLanguageChange, onTalk }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);
  const toggleRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointerDown = (event) => {
      if (
        !panelRef.current?.contains(event.target) &&
        !toggleRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const onResize = () => {
      if (window.innerWidth > 940) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const links = [
    { href: '#home', label: t.nav.home },
    { href: '#services', label: t.nav.services },
    { href: '#how-it-works', label: t.nav.how },
    { href: '#recent', label: t.nav.recent },
  ];

  const handleTalk = () => {
    setOpen(false);
    onTalk();
  };

  return (
    <header className="navbar">
      <div className="container navbar__inner">
        <a className="navbar__brand" href="#home" aria-label="JanVaani AI — home">
          <Logo size={42} />
        </a>

        <nav className="navbar__links" aria-label="Primary">
          {links.map((link) => (
            <a key={link.href} href={link.href} className="navbar__link">
              {link.label}
            </a>
          ))}
        </nav>

        <div className="navbar__actions">
          <div className="navbar__lang">
            <LanguageSelect language={language} onChange={onLanguageChange} t={t} />
          </div>
          <button type="button" className="btn btn--primary btn--sm navbar__cta" onClick={handleTalk}>
            <MessageSquareText size={17} strokeWidth={2.2} aria-hidden="true" />
            <span>{t.nav.talk}</span>
          </button>
          <button
            type="button"
            ref={toggleRef}
            className="navbar__toggle"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? t.nav.close : t.nav.menu}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="navbar__mobile" id="mobile-menu" ref={panelRef}>
          <div className="container navbar__mobile-inner">
            <nav className="navbar__mobile-links" aria-label="Mobile">
              {links.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="navbar__mobile-link"
                  onClick={() => setOpen(false)}
                >
                  {link.label}
                </a>
              ))}
            </nav>
            <button type="button" className="btn btn--primary navbar__mobile-cta" onClick={handleTalk}>
              <MessageSquareText size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>{t.nav.talk}</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
