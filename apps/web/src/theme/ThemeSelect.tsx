import { useState } from 'react';
import { NAMED_THEMES } from '../themes/registry';
import { applyTheme, currentTheme, storeTheme, type ThemeChoice } from './theme';

const OPTIONS: Array<{ value: ThemeChoice; label: string }> = [
  { value: 'auto', label: 'Automático' },
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  ...NAMED_THEMES.map((t) => ({ value: t.id, label: t.label })),
];

/** Seletor de tema da pessoa. Lê e grava diretamente; não há contexto. */
export function ThemeSelect() {
  const [theme, setTheme] = useState<ThemeChoice>(() => currentTheme());
  return (
    <label className="theme-select">
      <span>Tema</span>
      <select
        value={theme}
        onChange={(event) => {
          const next = event.target.value as ThemeChoice;
          storeTheme(next);
          applyTheme(next);
          setTheme(next);
        }}
      >
        {OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
