/// <reference types="vite/client" />
import type { CSSProperties } from 'react';
import styles from '../../../styles.css?raw';

// Lê os tokens diretamente de styles.css, para que a página nunca fique desatualizada.
// Os valores de claro e escuro vêm das regras :root[data-theme]; sem override, vale a base.
type Decl = Record<string, string>;

function declarations(body: string): Decl {
  const out: Decl = {};
  for (const m of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const name = m[1] ?? '';
    if (name) out[name] = (m[2] ?? '').trim();
  }
  return out;
}

function block(pattern: RegExp): Decl {
  const m = styles.match(pattern);
  return m?.[1] ? declarations(m[1]) : {};
}

const base = block(/:root\s*\{([^}]*)\}/);
const light = block(/:root\[data-theme='light'\]\s*\{([^}]*)\}/);
const dark = block(/:root\[data-theme='dark'\]\s*\{([^}]*)\}/);

const GROUPS: Array<{ title: string; prefix: string }> = [
  { title: 'Cores', prefix: 'color-' },
  { title: 'Espaçamentos', prefix: 'space-' },
  { title: 'Texto', prefix: 'text-' },
  { title: 'Raios', prefix: 'radius-' },
];

const cell: CSSProperties = {
  padding: '0.4rem 0.6rem',
  borderBottom: '1px solid var(--color-border)',
  verticalAlign: 'middle',
  textAlign: 'left',
};

function Sample({ name, prefix }: { name: string; prefix: string }) {
  if (prefix === 'color-')
    return (
      <span
        style={{
          display: 'inline-block',
          width: '3rem',
          height: '1.5rem',
          borderRadius: 'var(--radius-sm)',
          background: `var(--${name})`,
          border: '1px solid var(--color-border)',
        }}
      />
    );
  if (prefix === 'space-')
    return (
      <span
        style={{
          display: 'inline-block',
          height: '0.75rem',
          width: `var(--${name})`,
          background: 'var(--color-accent, currentColor)',
          borderRadius: 2,
        }}
      />
    );
  if (prefix === 'text-') return <span style={{ fontSize: `var(--${name})` }}>Aa Exemplo</span>;
  return (
    <span
      style={{
        display: 'inline-block',
        width: '3rem',
        height: '1.5rem',
        borderRadius: `var(--${name})`,
        border: '2px solid var(--color-text)',
      }}
    />
  );
}

export function TokensTable() {
  return (
    <div>
      {GROUPS.map((group) => {
        const names = [...new Set([...Object.keys(base), ...Object.keys(light), ...Object.keys(dark)])]
          .filter((n) => n.startsWith(group.prefix))
          .sort();
        if (names.length === 0) return null;
        return (
          <section key={group.title} style={{ marginBottom: '2rem' }}>
            <h3>{group.title}</h3>
            <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '0.875rem' }}>
              <thead>
                <tr>
                  <th style={cell}>Token</th>
                  <th style={cell}>Claro</th>
                  <th style={cell}>Escuro</th>
                  <th style={cell}>Exemplo (tema atual)</th>
                </tr>
              </thead>
              <tbody>
                {names.map((name) => (
                  <tr key={name}>
                    <td style={cell}>
                      <code>--{name}</code>
                    </td>
                    <td style={cell}>
                      <code>{light[name] ?? base[name] ?? '-'}</code>
                    </td>
                    <td style={cell}>
                      <code>{dark[name] ?? base[name] ?? '-'}</code>
                    </td>
                    <td style={cell}>
                      <Sample name={name} prefix={group.prefix} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
