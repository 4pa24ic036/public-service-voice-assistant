import en from './translations/en.js';
import hi from './translations/hi.js';
import kn from './translations/kn.js';
import ta from './translations/ta.js';
import te from './translations/te.js';
import ml from './translations/ml.js';
import { DEFAULT_LANGUAGE, INTL_LOCALES, isSupportedLanguage } from './languages.js';

export const translations = { en, hi, kn, ta, te, ml };

export function getTranslations(lang) {
  return translations[isSupportedLanguage(lang) ? lang : DEFAULT_LANGUAGE];
}

/** Replace {placeholders} in a translated string. */
export function interpolate(template, values = {}) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    values[key] !== undefined ? values[key] : match,
  );
}

/** Pick the plural-free simple strings — translations are intentionally compact. */
export function intlLocale(lang) {
  return INTL_LOCALES[lang] || INTL_LOCALES[DEFAULT_LANGUAGE];
}

export function formatRelativeTime(isoDate, lang) {
  if (!isoDate) return '';
  const then = new Date(isoDate);
  if (Number.isNaN(then.getTime())) return '';
  const diffSeconds = Math.round((then.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSeconds);
  let formatter;
  try {
    formatter = new Intl.RelativeTimeFormat(intlLocale(lang), { numeric: 'auto' });
  } catch {
    formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  }
  if (abs < 45) return formatter.format(0, 'second');
  if (abs < 3600) return formatter.format(Math.round(diffSeconds / 60), 'minute');
  if (abs < 86400) return formatter.format(Math.round(diffSeconds / 3600), 'hour');
  if (abs < 86400 * 30) return formatter.format(Math.round(diffSeconds / 86400), 'day');
  return formatter.format(Math.round(diffSeconds / (86400 * 30)), 'month');
}
