import { useEffect, useState } from 'react';
import { applyTheme, currentTheme, installedThemes, storeTheme, RESERVED_THEMES, themeGaps } from './theme';

const LABELS: Record<string, string> = { auto: 'Automático', light: 'Claro', dark: 'Escuro' };

/** Seletor de tema da pessoa: modos do sistema e os temas que a instalação montou. */
export function ThemeSelect() {
  const [theme, setTheme] = useState<string>(() => currentTheme());
  const options = [...RESERVED_THEMES, ...installedThemes()];
  const [gaps, setGaps] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void themeGaps(theme).then((missing) => alive && setGaps(missing));
    return () => {
      alive = false;
    };
  }, [theme]);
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
      {gaps.length > 0 ? (
        <small role="status" className="theme-select__warning">
          Tema incompleto: faltam {gaps.length} primitivos ({gaps.join(', ')}). Os valores em falta vêm do tema central.
        </small>
      ) : null}
    </label>
  );
}
