/**
 * Temas nomeados disponíveis (ADR-0042). O tema central é o padrão e não aparece aqui.
 * Cada id tem de ter um bloco `:root[data-theme='<id>']` em src/themes.css.
 */
export const NAMED_THEMES = [{ id: 'alto-contraste', label: 'Alto contraste' }] as const;

export type NamedThemeId = (typeof NAMED_THEMES)[number]['id'];

/** Estes valores têm significado próprio em data-theme e não podem ser ids de tema. */
export const RESERVED_THEME_IDS = ['light', 'dark', 'auto'] as const;
