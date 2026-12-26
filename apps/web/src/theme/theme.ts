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
/**
 * The theme saved on the person's account, when this installation can show it. Null keeps the
 * device's own choice: an account has no theme until the person picks one, and a theme the
 * installation no longer mounts does not apply.
 */
export function accountThemeToApply(account: unknown, themes: readonly string[]): string | null {
  return isKnownTheme(account, themes) ? account : null;
}

export function applyInitialTheme(win: Window = window): string {
  const choice = currentTheme(win);
  applyTheme(choice, win.document);
  return choice;
}

/** Primitivos declarados no :root do tema central (o que um tema completo tem de definir). */
export function centralPrimitives(doc: Document = document): Set<string> {
  const names = new Set<string>();
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSStyleRule) || rule.selectorText !== ':root') continue;
      for (const prop of Array.from(rule.style)) if (/^--(brand|slate)-/.test(prop)) names.add(prop);
    }
  }
  return names;
}

/** Primitivos que a folha do tema `id` não define. Espera a folha carregar. */
export function themeGaps(id: string, doc: Document = document): Promise<string[]> {
  const central = centralPrimitives(doc);
  const link = doc.querySelector<HTMLLinkElement>(`link[data-home-erp-theme="${id}"]`);
  const done = (): string[] => {
    const declared = new Set<string>();
    for (const sheet of Array.from(doc.styleSheets)) {
      if (sheet.ownerNode !== link) continue;
      for (const rule of Array.from(sheet.cssRules)) {
        // CSSOM serialises the attribute value with double quotes, whatever quotes the sheet used.
        if (!(rule instanceof CSSStyleRule) || rule.selectorText.replace(/["']/g, '') !== `:root[data-theme=${id}]`) {
          continue;
        }
        for (const prop of Array.from(rule.style)) declared.add(prop);
      }
    }
    return [...central].filter((name) => !declared.has(name)).sort();
  };
  if (!link || (RESERVED_THEMES as readonly string[]).includes(id)) return Promise.resolve([]);
  return new Promise((resolve) => {
    const finish = () => resolve(done());
    if (link.sheet) finish();
    else {
      link.addEventListener('load', finish, { once: true });
      link.addEventListener('error', () => resolve([...central].sort()), { once: true });
    }
  });
}
