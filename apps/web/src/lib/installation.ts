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
/** The language the signed-in person chose (ADR-0064), or null: the installation's applies. */
let personal: string | null = null;

function applyCurrent(): void {
  void i18next.changeLanguage(personal ?? state.language);
  // Screen readers and the browser's translator follow the page language.
  if (typeof document !== 'undefined') document.documentElement.lang = personal ?? state.language;
}

/** Tempo máximo que o arranque espera pela API antes de desenhar com o idioma por omissão. */
export const STARTUP_TIMEOUT_MS = 3000;

/**
 * Lê o idioma da instalação antes do primeiro desenho, com tempo limite. Se a API não
 * responder a tempo, falhar ou não existir, devolve null e fica o idioma por omissão.
 * O limite é uma corrida explícita: não depende de o pedido respeitar o cancelamento.
 */
export async function loadInstallation(
  fetchPublic: (signal: AbortSignal) => Promise<PublicInstance>,
  timeoutMs = STARTUP_TIMEOUT_MS,
): Promise<PublicInstance | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('installation read timed out'));
    }, timeoutMs);
  });
  try {
    const pub = await Promise.race([fetchPublic(controller.signal), timeout]);
    applyInstallation(pub);
    return pub;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Aplica o idioma da instalação: textos (i18next) e formatação (`format.ts`). */
export function applyInstallation(pub: Pick<PublicInstance, 'language' | 'supportedLanguages'>): void {
  state = { language: pub.language, supportedLanguages: pub.supportedLanguages };
  applyCurrent();
}

/**
 * Aplica o idioma escolhido pela pessoa com sessão (ADR-0064). `null` (sem sessão ou sem
 * escolha) volta ao idioma da instalação. Os textos da API já chegam nesse idioma.
 */
export function applyPersonLanguage(language: string | null): void {
  personal = language;
  applyCurrent();
}

/** Idioma da instalação: o que a entrada mostra antes de haver sessão. */
export function installationLocale(): string {
  return state.language;
}

/** Locale da formatação de datas, montantes e percentagens: o da pessoa, ou o da instalação. */
export function currentLocale(): string {
  return personal ?? state.language;
}

/** Os idiomas que a instalação pode ter: o seletor só mostra estes. */
export function supportedLanguages(): readonly string[] {
  return state.supportedLanguages;
}
