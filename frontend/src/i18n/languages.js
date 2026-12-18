// Supported languages. Keep in sync with backend/data/services_meta.json.
export const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English', bcp47: 'en-IN', short: 'EN' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', bcp47: 'hi-IN', short: 'हि' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', bcp47: 'kn-IN', short: 'ಕ' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', bcp47: 'ta-IN', short: 'த' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', bcp47: 'te-IN', short: 'తె' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', bcp47: 'ml-IN', short: 'മ' },
];

export const LANGUAGE_CODES = LANGUAGES.map((item) => item.code);

export const DEFAULT_LANGUAGE = 'en';

export function getLanguage(code) {
  return LANGUAGES.find((item) => item.code === code) || LANGUAGES[0];
}

export function isSupportedLanguage(code) {
  return LANGUAGE_CODES.includes(code);
}

// BCP-47 locales used for Intl formatting (numbers, relative time).
export const INTL_LOCALES = {
  en: 'en-IN',
  hi: 'hi-IN',
  kn: 'kn-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  ml: 'ml-IN',
};
