import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, DEFAULT_NS, resources } from '@home-erp/i18n';

// One language for now (pt-PT). The resources are bundled, so i18next starts
// synchronously and the first render already has its texts. React escapes values, so no HTML escape here.
// Only the default language is supported: the en, es and pl catalogues are translated
// (`@home-erp/i18n/catalogs`) but not bundled until the owner enables them, so changing
// the installation language to one of them keeps showing pt-PT.
void i18next.use(initReactI18next).init({
  lng: DEFAULT_LOCALE,
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: [DEFAULT_LOCALE],
  defaultNS: DEFAULT_NS,
  resources,
  interpolation: { escapeValue: false },
});

export default i18next;
