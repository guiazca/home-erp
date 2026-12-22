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
