import { useState } from 'react';
import { applyTheme, currentTheme, installedThemes, storeTheme, RESERVED_THEMES } from './theme';

const LABELS: Record<string, string> = { auto: 'Automático', light: 'Claro', dark: 'Escuro' };

/** Seletor de tema da pessoa: modos do sistema e os temas que a instalação montou. */
export function ThemeSelect() {
  const [theme, setTheme] = useState<string>(() => currentTheme());
  const options = [...RESERVED_THEMES, ...installedThemes()];
  return (
    <label className="theme-select">
      <span>Tema</span>
      <select
        value={theme}
        onChange={(event) => {
          const next = event.target.value;
          storeTheme(next);
          applyTheme(next);
          setTheme(next);
        }}
      >
        {options.map((id) => (
          <option key={id} value={id}>
            {LABELS[id] ?? id}
          </option>
        ))}
      </select>
    </label>
  );
}
