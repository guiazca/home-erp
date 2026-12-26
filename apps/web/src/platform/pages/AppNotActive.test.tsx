// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { AppNotActive } from './AppNotActive';
import { renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

describe('AppNotActive', () => {
  it('names the application and says its data is kept', () => {
    renderWithClient(<AppNotActive app="finance" canManage={false} />);

    expect(screen.getByRole('heading', { name: 'Financeiro não está ativo' })).toBeTruthy();
    expect(screen.getByText(/Os dados dele continuam guardados/)).toBeTruthy();
  });

  it('sends the instance administrator to the applications screen', () => {
    renderWithClient(<AppNotActive app="finance" canManage />);

    expect(screen.getByRole('link', { name: 'Gerir módulos' }).getAttribute('href')).toBe('/modulos');
  });

  it('tells everyone else whom to ask, without a link they could not use', () => {
    renderWithClient(<AppNotActive app="finance" canManage={false} />);

    expect(screen.getByText('Peça ao administrador da instância para o ativar.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Gerir módulos' })).toBeNull();
  });
});
