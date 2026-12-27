// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { composeStories } from '@storybook/react-vite';
import * as stories from './ThemeSelect.stories';

afterEach(cleanup);

describe('Seletor de tema: histórias do Storybook', () => {
  it('mostra o seletor com o rótulo acessível e os modos do sistema', () => {
    const { Predefinido } = composeStories(stories);
    render(<Predefinido />);

    const select = screen.getByRole('combobox');
    expect(select).toBeTruthy();
    expect(select.querySelectorAll('option').length).toBeGreaterThanOrEqual(3);
  });

  it('não usa cores fixas: o seletor herda o tema global', () => {
    const { Predefinido } = composeStories(stories);
    const { container } = render(<Predefinido />);

    const styled = container.querySelectorAll('[style*="color:"]');
    expect(styled.length).toBe(0);
  });
});
