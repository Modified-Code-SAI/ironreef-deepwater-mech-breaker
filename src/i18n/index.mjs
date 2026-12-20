// Day-1 Internationalization, Pseudo-Localization (+35% expansion) & RTL Direction Runtime.
import enUS from './en-US.json' with { type: 'json' };
import pseudo from './pseudo.json' with { type: 'json' };

const TABLES = Object.freeze({
  'en-US': enUS,
  en: enUS,
  pseudo,
});

let activeLocale = 'en-US';
let activeDir = 'ltr';

export function getLocale() {
  return activeLocale;
}

export function getTextDir() {
  return activeDir;
}

export function setLocale(locale) {
  const key = String(locale || 'en-US').trim();
  if (key.toLowerCase() === 'pseudo') {
    activeLocale = 'pseudo';
  } else if (TABLES[key]) {
    activeLocale = key === 'en' ? 'en-US' : key;
  } else {
    activeLocale = 'en-US';
  }
  return activeLocale;
}

export function setTextDir(dir) {
  activeDir = String(dir || '').trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
  return activeDir;
}

export function initI18n(searchStr = null) {
  let raw = '';
  if (typeof searchStr === 'string') {
    raw = searchStr;
  } else if (typeof window !== 'undefined' && window.location) {
    raw = window.location.search || '';
  }
  const params = new URLSearchParams(raw);
  const langParam = params.get('lang');
  const dirParam = params.get('dir');
  setLocale(langParam || 'en-US');
  setTextDir(dirParam || 'ltr');
  return { locale: activeLocale, dir: activeDir };
}

export function applyDocumentDirection(doc = typeof document !== 'undefined' ? document : null) {
  const html = doc?.documentElement;
  if (!html) return false;
  html.lang = activeLocale === 'pseudo' ? 'en-XA' : activeLocale;
  html.dir = activeDir;
  if (html.dataset) {
    html.dataset.i18nLocale = activeLocale;
    html.dataset.textDir = activeDir;
  }
  return true;
}

export function t(key, vars = null) {
  const table = TABLES[activeLocale] || enUS;
  let out = table[key] ?? enUS[key] ?? String(key);
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}

export function getAllLocaleKeys(locale = 'en-US') {
  return Object.keys(TABLES[locale] || enUS);
}

export function getLocaleTable(locale = 'en-US') {
  return TABLES[locale] || enUS;
}
