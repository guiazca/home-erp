import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, DEFAULT_NS, resources } from '@home-erp/i18n';

// The resources are bundled, so i18next starts synchronously and the first render already has
// its texts. React escapes values, so no HTML escape here. Every bundled language is supported:
// each person picks theirs, and the installation's is the default (ADR-0064).
void i18next.use(initReactI18next).init({
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: Object.keys(resources),
  defaultNS: DEFAULT_NS,
  resources,
  interpolation: { escapeValue: false },
});

export default i18next;
