import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { LANGUAGES, getLanguage } from '../i18n/languages.js';

/**
 * Accessible custom language dropdown (button + listbox, roving highlight,
 * outside-click/Escape close, full keyboard support).
 */
export default function LanguageSelect({ language, onChange, t, compact = false }) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const optionRefs = useRef({});
  const listboxId = useId().replace(/:/g, '');
  const current = getLanguage(language);
  const currentIndex = useMemo(
    () => Math.max(0, LANGUAGES.findIndex((item) => item.code === language)),
    [language],
  );

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  const openMenu = useCallback(
    (startIndex = currentIndex) => {
      setHighlighted(startIndex);
      setOpen(true);
    },
    [currentIndex],
  );

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const code = LANGUAGES[highlighted]?.code;
    if (code) optionRefs.current[code]?.scrollIntoView({ block: 'nearest' });
  }, [open, highlighted]);

  const choose = (code) => {
    close(true);
    if (code !== language) onChange(code);
  };

  const move = (delta) => {
    setHighlighted((prev) => (prev + delta + LANGUAGES.length) % LANGUAGES.length);
  };

  const onButtonKeyDown = (event) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (open) move(1);
        else openMenu();
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (open) move(-1);
        else openMenu();
        break;
      case 'Home':
        if (open) {
          event.preventDefault();
          setHighlighted(0);
        }
        break;
      case 'End':
        if (open) {
          event.preventDefault();
          setHighlighted(LANGUAGES.length - 1);
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (open) choose(LANGUAGES[highlighted].code);
        else openMenu();
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          close(true);
        }
        break;
      case 'Tab':
        if (open) close(false);
        break;
      default:
        break;
    }
  };

  return (
    <div className={`lang-select ${open ? 'is-open' : ''} ${compact ? 'lang-select--compact' : ''}`} ref={rootRef}>
      <button
        type="button"
        ref={buttonRef}
        className="lang-select__button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open ? `${listboxId}-opt-${LANGUAGES[highlighted]?.code}` : undefined}
        aria-label={`${t.common.selectLanguage}: ${current.native} (${current.name})`}
        title={t.common.selectLanguage}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={onButtonKeyDown}
      >
        <Globe size={17} strokeWidth={2.1} aria-hidden="true" />
        <span className="lang-select__current">
          <span className="lang-select__native">{current.native}</span>
          {!compact && <span className="lang-select__name">{current.name}</span>}
        </span>
        <ChevronDown size={16} className="lang-select__chevron" aria-hidden="true" />
      </button>

      {open && (
        <ul
          className="lang-select__menu"
          id={listboxId}
          role="listbox"
          tabIndex={-1}
          aria-label={t.common.selectLanguage}
          onMouseDown={(event) => event.preventDefault()}
        >
          {LANGUAGES.map((item, index) => {
            const selected = item.code === language;
            const active = index === highlighted;
            return (
              <li
                key={item.code}
                id={`${listboxId}-opt-${item.code}`}
                ref={(node) => {
                  optionRefs.current[item.code] = node;
                }}
                role="option"
                aria-selected={selected}
                className={`lang-select__option ${selected ? 'is-selected' : ''} ${active ? 'is-active' : ''}`}
                onMouseEnter={() => setHighlighted(index)}
                onClick={() => choose(item.code)}
              >
                <span className="lang-select__short" aria-hidden="true">
                  {item.short}
                </span>
                <span className="lang-select__labels">
                  <span className="lang-select__option-native">{item.native}</span>
                  <span className="lang-select__option-name">{item.name}</span>
                </span>
                {selected && <Check size={17} strokeWidth={2.6} aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
