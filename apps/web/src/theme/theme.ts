/**
 * Resolução de tema (ADR-0042). Sem contexto nem biblioteca.
 *
 * O tema central vem no bundle (:root de styles.css). Temas extra são ficheiros CSS
 * montados pela instalação em /themes/<id>.css; a lista chega em /config.js.
 * Precedência: escolha da pessoa (localStorage) > HOME_ERP_THEME > automático.
 */

/** Modos sempre disponíveis. Não são ids de tema da instalação. */
export const RESERVED_THEMES = ['auto', 'light', 'dark'] as const;
const SAFE_ID = /^[a-z][a-z0-9-]*$/;
const STORAGE_KEY = 'home-erp.theme';

type Config = { theme?: unknown; themes?: unknown };
const configOf = (win: Window) => (win as Window & { __HOME_ERP_CONFIG__?: Config }).__HOME_ERP_CONFIG__;

/** Ids de temas da instalação válidos (ignora nomes que não são ids seguros). */
export function installedThemes(win: Window = window): string[] {
  const list = configOf(win)?.themes;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (id): id is string => typeof id === 'string' && SAFE_ID.test(id) && !(RESERVED_THEMES as readonly string[]).includes(id),
  );
}

export function isKnownTheme(value: unknown, themes: readonly string[]): value is string {
  return typeof value === 'string' && ((RESERVED_THEMES as readonly string[]).includes(value) || themes.includes(value));
}

export function resolveTheme(stored: unknown, deployment: unknown, themes: readonly string[]): string {
  if (isKnownTheme(stored, themes)) return stored;
  if (isKnownTheme(deployment, themes)) return deployment;
  return 'auto';
}

export function readStoredTheme(win: Window = window): unknown {
  try {
    return win.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeTheme(choice: string, win: Window = window): void {
  try {
    win.localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Sem armazenamento (modo privado): a escolha vale só nesta sessão.
  }
}

/** Escolha efetiva, sem efeitos colaterais. */
export function currentTheme(win: Window = window): string {
  return resolveTheme(readStoredTheme(win), configOf(win)?.theme, installedThemes(win));
}

/** Aplica o tema: atributo no <html> e, para temas da instalação, a sua folha de estilo. */
export function applyTheme(choice: string, doc: Document = document): void {
  if (choice === 'auto') doc.documentElement.removeAttribute('data-theme');
  else doc.documentElement.setAttribute('data-theme', choice);

  doc.querySelectorAll<HTMLLinkElement>('link[data-home-erp-theme]').forEach((link) => {
    if (link.dataset.homeErpTheme !== choice) link.remove();
  });
  const isInstalled = !(RESERVED_THEMES as readonly string[]).includes(choice) && SAFE_ID.test(choice);
  if (!isInstalled || doc.querySelector(`link[data-home-erp-theme="${choice}"]`)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = `/themes/${choice}.css`;
  link.dataset.homeErpTheme = choice;
  doc.head.appendChild(link);
}

/** Chamado no arranque, antes de React montar. */
export function applyInitialTheme(win: Window = window): string {
  const choice = currentTheme(win);
  applyTheme(choice, win.document);
  return choice;
}
