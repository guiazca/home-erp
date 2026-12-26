import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyTheme, currentTheme, installedThemes, storeTheme, RESERVED_THEMES, themeGaps } from './theme';
import { api } from '../lib/api';

/** The system modes have their own names; an installed theme shows its id. */
const MODE_KEYS: Record<string, string> = { auto: 'theme.auto', light: 'theme.light', dark: 'theme.dark' };

/** Seletor de tema da pessoa: modos do sistema e os temas que a instalação montou. */
export function ThemeSelect() {
  const { t } = useTranslation('shell');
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
      <span>{t('theme.label')}</span>
      <select
        value={theme}
        onChange={(event) => {
          const next = event.target.value;
          storeTheme(next);
          applyTheme(next);
          setTheme(next);
          // Saved on the account so the choice follows the person to other devices. If the
          // save fails the device keeps the choice, and the next change tries again.
          void api.patch('/profile', { preferences: { theme: next } }).catch(() => undefined);
        }}
      >
        {options.map((id) => (
          <option key={id} value={id}>
            {MODE_KEYS[id] ? t(MODE_KEYS[id]) : id}
          </option>
        ))}
      </select>
      {gaps.length > 0 ? (
        <small role="status" className="theme-select__warning">
          {t('theme.incomplete', { total: gaps.length, list: gaps.join(', ') })}
        </small>
      ) : null}
    </label>
  );
}
