import { DEFAULT_LOCALE } from '@home-erp/i18n';
import i18next from '../i18n';

/**
 * Idioma da instalação (ADR-0048). É uma definição da instância, não de cada pessoa:
 * lida uma vez, no arranque, de `GET /instance/public`, e usada pelos textos e pela formatação.
 */
export interface PublicInstance {
  registrationOpen: boolean;
  /** Sem utilizadores: quem se cadastra é o administrador e escolhe o idioma. */
  firstAccess: boolean;
  language: string;
  supportedLanguages: readonly string[];
}

let state: { language: string; supportedLanguages: readonly string[] } = {
  language: DEFAULT_LOCALE,
  supportedLanguages: [DEFAULT_LOCALE],
};

/** Aplica o idioma da instalação: textos (i18next) e formatação (`format.ts`). */
export function applyInstallation(pub: Pick<PublicInstance, 'language' | 'supportedLanguages'>): void {
  state = { language: pub.language, supportedLanguages: pub.supportedLanguages };
  void i18next.changeLanguage(pub.language);
}

/** Locale da formatação de datas, montantes e percentagens. */
export function installationLocale(): string {
  return state.language;
}

/** Os idiomas que a instalação pode ter: o seletor só mostra estes. */
export function supportedLanguages(): readonly string[] {
  return state.supportedLanguages;
}
