// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { composeStories } from '@storybook/react-vite';
import * as stories from './ProfilePage.stories';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Página de perfil: histórias do Storybook', () => {
  it('mostra o perfil sintético com o email e um título de página', async () => {
    const { Predefinido } = composeStories(stories);
    render(<Predefinido />);

    expect(await screen.findByText('perfil.exemplo@exemplo.local')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('não chama a API real: os dados vêm da cache da história', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { Predefinido } = composeStories(stories);
    render(<Predefinido />);

    await screen.findByText('perfil.exemplo@exemplo.local');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('não usa cores fixas: a página herda o tema global', async () => {
    const { Predefinido } = composeStories(stories);
    const { container } = render(<Predefinido />);

    await screen.findByText('perfil.exemplo@exemplo.local');
    expect(container.querySelectorAll('[style*="color:"]').length).toBe(0);
  });
});
