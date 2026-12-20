// @vitest-environment jsdom
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { composeStories } from '@storybook/react-vite';

// Every story file in stories/ is rendered here, so a broken story fails the suite, not only the Storybook build.
const modules = import.meta.glob<Record<string, unknown>>('./stories/*.stories.tsx', { eager: true });

afterEach(cleanup);

type ComposedStory = ComponentType & { storyName: string };

const cases = Object.entries(modules).flatMap(([file, mod]) =>
  (Object.values(composeStories(mod as never)) as ComposedStory[]).map((story) => [`${file.replace('./stories/', '')} › ${story.storyName}`, story] as const),
);

describe('histórias do Storybook', () => {
  it('há histórias para testar', () => {
    expect(cases.length).toBeGreaterThan(40);
  });

  // Histórias que, por desenho, não mostram nada: ErrorAlert sem erro.
  const EMPTY_BY_DESIGN = new Set(['erro-api.stories.tsx › SemErro']);

  it.each(cases)('%s renderiza sem erros e mostra conteúdo', (name, Story) => {
    const { container } = render(<Story />);
    if (EMPTY_BY_DESIGN.has(name)) {
      expect(container.innerHTML).toBe('');
      return;
    }
    expect(container.textContent?.trim() || container.querySelector('input, select, dialog, button, table')).toBeTruthy();
  });

  it.each(cases)('%s: cada controlo tem nome acessível', (_name, Story) => {
    const { container } = render(<Story />);
    // Só conta o que a história desenha: o `dialog` de ConfirmDialog fica aberto e os controlos dentro dele também contam.
    const controls = container.querySelectorAll<HTMLElement>('input, select, textarea');
    for (const control of controls) {
      const named =
        (control as HTMLInputElement).labels?.length ||
        control.getAttribute('aria-label') ||
        control.getAttribute('aria-labelledby');
      expect(named, `${control.outerHTML.slice(0, 120)}`).toBeTruthy();
    }
  });
});
