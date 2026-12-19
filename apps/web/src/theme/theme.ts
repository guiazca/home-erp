/**
 * Resolução de tema (ADR-0042). Sem contexto nem biblioteca: o tema é o atributo
 * data-theme no <html>, e os valores vêm de styles.css e themes.css.
 *
 * Precedência: escolha da pessoa (localStorage) > tema da instalação (HOME_ERP_THEME,
 * injetado no arranque do contentor em /config.js) > automático (segue o sistema).
 */
import { NAMED_THEMES } from '../themes/registry';

export type ThemeChoice = 'auto' | 'light' | 'dark' | (typeof NAMED_THEMES)[number]['id'];

const STORAGE_KEY = 'home-erp.theme';
export const THEME_CHOICES: readonly string[] = ['auto', 'light', 'dark', ...NAMED_THEMES.map((t) => t.id)];

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return typeof value === 'string' && THEME_CHOICES.includes(value);
}

/** Tema definido pela instalação, se o arranque injetou um valor válido. */
export function deploymentTheme(win: Window = window): ThemeChoice | undefined {
  const config = (win as Window & { __HOME_ERP_CONFIG__?: { theme?: unknown } }).__HOME_ERP_CONFIG__;
  return isThemeChoice(config?.theme) ? config.theme : undefined;
}

export function resolveTheme(stored: unknown, deployment: unknown): ThemeChoice {
  if (isThemeChoice(stored)) return stored;
  if (isThemeChoice(deployment)) return deployment;
  return 'auto';
}

export function readStoredTheme(win: Window = window): unknown {
  try {
    return win.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeTheme(choice: ThemeChoice, win: Window = window): void {
  try {
    win.localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Sem armazenamento (modo privado): a escolha vale só nesta sessão.
  }
}

export function applyTheme(choice: ThemeChoice, doc: Document = document): void {
  if (choice === 'auto') doc.documentElement.removeAttribute('data-theme');
  else doc.documentElement.setAttribute('data-theme', choice);
}

/** Escolha efetiva, sem efeitos colaterais. */
export function currentTheme(win: Window = window): ThemeChoice {
  return resolveTheme(readStoredTheme(win), deploymentTheme(win));
}

/** Chamado no arranque, antes de React montar. */
export function applyInitialTheme(win: Window = window): ThemeChoice {
  const choice = currentTheme(win);
  applyTheme(choice, win.document);
  return choice;
}
