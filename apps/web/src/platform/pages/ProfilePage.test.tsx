// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ProfilePage } from './ProfilePage';
import { applyInstallation } from '../../lib/installation';
import { ME, mockApi, renderWithDataRouter } from '../../test-utils';
import type { Me } from '../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MENU = [
  { id: 'transactions', label: 'Transações' },
  { id: 'cards', label: 'Cartões de crédito' },
];

const emptyPreferences = { country: null, language: null, currency: null, timezone: null, startPage: null };

const allStartPages = [
  '/',
  '/atencao',
  '/calendario',
  '/transacoes',
  '/contas',
  '/beneficios',
  '/orcamento',
  '/relatorio',
  '/contratos',
  '/importar',
];

const profile = {
  user: { email: 'teste@exemplo.local', displayName: 'Teste' },
  preferences: emptyPreferences,
  hasAvatar: false,
  startPages: allStartPages,
};

function profileRoutes(extra: Record<string, unknown> = {}) {
  return { 'GET /profile': { body: profile }, ...extra };
}

function fieldByLabel(label: string) {
  return screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(label);
}

describe('ProfilePage', () => {
  it('oferece como página inicial só as que o servidor devolve para o papel do utilizador', async () => {
    mockApi(profileRoutes({ 'GET /profile': { body: { ...profile, startPages: allStartPages.filter((p) => p !== '/importar') } } }));
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByText('teste@exemplo.local');
    const select = screen.getByLabelText<HTMLSelectElement>('Página inicial');
    const options = Array.from(select.options, (o: HTMLOptionElement) => o.value);
    expect(options).not.toContain('/importar');
    expect(options).toContain('/transacoes');
  });

  it('mostra o email de entrada e as preferências vazias com a referência do agregado', async () => {
    mockApi(profileRoutes());
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    expect(await screen.findByText('teste@exemplo.local')).toBeTruthy();
    expect(fieldByLabel('Nome de apresentação').value).toBe('Teste');
    expect(fieldByLabel('País').value).toBe('');
    expect(fieldByLabel('Idioma').value).toBe('');
    expect(screen.getByRole('option', { name: 'O da instalação (pt-PT)' })).toBeTruthy();
    expect(fieldByLabel('Página inicial').value).toBe('');
  });

  it('repõe as preferências já guardadas, em vez de as ignorar', async () => {
    mockApi({
      'GET /profile': {
        body: {
          ...profile,
          preferences: { country: 'BR', language: 'pt-BR', currency: 'BRL', timezone: 'America/Sao_Paulo', startPage: '/orcamento' },
        },
      },
    });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    expect(fieldByLabel('País').value).toBe('BR');
    // A language the installation has no catalog for is not offered, so it shows as the installation's.
    expect(fieldByLabel('Idioma').value).toBe('');
    expect(fieldByLabel('Moeda preferida').value).toBe('BRL');
    expect(fieldByLabel('Fuso horário').value).toBe('America/Sao_Paulo');
    expect(fieldByLabel('Página inicial').value).toBe('/orcamento');
  });

  it('envia o idioma só quando muda, para uma escolha antiga sem catálogo não recusar o resto', async () => {
    applyInstallation({ language: 'pt-PT', supportedLanguages: ['pt-PT', 'en'] });
    const old = { ...profile, preferences: { ...profile.preferences, language: 'en-GB' } };
    const calls = mockApi({ 'GET /profile': { body: old }, 'PATCH /profile': { body: old } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH')?.body).not.toHaveProperty('preferences.language');

    await screen.findByText('Guardado.');
    fireEvent.change(fieldByLabel('Idioma'), { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'PATCH')[1]?.body).toHaveProperty('preferences.language', 'en');
    applyInstallation({ language: 'pt-PT', supportedLanguages: ['pt-PT'] });
  });

  it('grava campos vazios como null, para que a API os limpe em vez de guardar texto vazio', async () => {
    const calls = mockApi({ ...profileRoutes(), 'PATCH /profile': { body: profile } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe('/profile');
    expect(patch?.body).toEqual({
      displayName: 'Teste',
      preferences: { country: null, currency: null, timezone: null, startPage: null },
    });
  });

  it('envia a página inicial escolhida e o país e a moeda escritos', async () => {
    const calls = mockApi({ ...profileRoutes(), 'PATCH /profile': { body: profile } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    fireEvent.change(fieldByLabel('País'), { target: { value: 'PT' } });
    fireEvent.change(fieldByLabel('Moeda preferida'), { target: { value: 'EUR' } });
    fireEvent.change(fieldByLabel('Página inicial'), { target: { value: '/transacoes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
      preferences: { country: 'PT', currency: 'EUR', startPage: '/transacoes' },
    });
  });

  it('o ecrã inicial é a opção vazia, aparece uma só vez, e o painel do Financeiro é uma escolha como as outras', async () => {
    mockApi(profileRoutes({ 'GET /profile': { body: { ...profile, startPages: [...allStartPages, '/financeiro'] } } }));
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    const home = screen.getAllByRole<HTMLOptionElement>('option', { name: 'Ecrã inicial, para escolher o módulo' });
    expect(home).toHaveLength(1);
    expect(home[0]?.value).toBe('');
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Dashboard' }).value).toBe('/financeiro');
    expect(screen.getByRole('option', { name: 'Precisa de atenção' })).toBeTruthy();
  });

  it('com acesso só de leitura, o nome fica bloqueado e explicado', async () => {
    mockApi(profileRoutes());
    const readOnly: Me = { ...ME, readOnly: true };
    renderWithDataRouter(<ProfilePage me={readOnly} menuModules={MENU} />);

    const name = await screen.findByLabelText<HTMLInputElement>('Nome de apresentação');
    expect(name.disabled).toBe(true);
    expect(screen.getByText('Com acesso só de leitura, o nome é alterado por quem gere a casa.')).toBeTruthy();
  });

  it('confirma o guardar com sucesso', async () => {
    mockApi({ ...profileRoutes(), 'PATCH /profile': { body: profile } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    expect(screen.queryByText('Guardado.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Guardado.')).toBeTruthy();
  });

  it('mostra o erro da API quando o guardar é recusado e não confirma', async () => {
    mockApi({
      ...profileRoutes(),
      'PATCH /profile': { status: 422, body: { type: 'x', title: 'Erro de validação', status: 422, detail: 'Fuso horário inválido' } },
    });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Guardado.')).toBeNull();
  });

  it('falha ao carregar o perfil mostra um alerta e não mostra o formulário', async () => {
    mockApi({ 'GET /profile': { status: 500, body: { type: 'x', title: 'Erro no servidor', status: 500 } } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByLabelText('Nome de apresentação')).toBeNull();
  });
});

describe('ProfilePage: alterações não guardadas (UI-022)', () => {
  /** Dispatches beforeunload and tells whether the page asked the browser to confirm. */
  function wouldAskBeforeClosing() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('pede confirmação ao fechar só enquanto há alterações por guardar', async () => {
    mockApi({ ...profileRoutes(), 'PATCH /profile': { body: profile } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);
    await screen.findByLabelText('País');

    expect(wouldAskBeforeClosing()).toBe(false);

    fireEvent.change(fieldByLabel('Nome de apresentação'), { target: { value: 'Novo nome' } });
    expect(wouldAskBeforeClosing()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByText('Guardado.');
    expect(wouldAskBeforeClosing()).toBe(false);
  });

  it('mantém o aviso se a gravação for recusada, para não perder o que foi escrito', async () => {
    mockApi({
      ...profileRoutes(),
      'PATCH /profile': { status: 422, body: { title: 'Dados inválidos', status: 422 } },
    });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);
    await screen.findByLabelText('País');

    fireEvent.change(fieldByLabel('Nome de apresentação'), { target: { value: 'Novo nome' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByText('Guardado.')).toBeNull());

    expect(wouldAskBeforeClosing()).toBe(true);
    expect(fieldByLabel('Nome de apresentação').value).toBe('Novo nome');
  });
});

describe('ProfilePage menu modules', () => {
  it('mostra um interruptor por módulo do menu, marcado quando visível', async () => {
    mockApi({
      ...profileRoutes(),
      'GET /profile': { body: { ...profile, preferences: { ...emptyPreferences, hiddenModules: ['cards'] } } },
    });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Transações' })).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Cartões de crédito' }).checked).toBe(false);
  });

  it('grava só os módulos escondidos, pela ordem do menu, e confirma', async () => {
    const calls = mockApi({ ...profileRoutes(), 'PATCH /profile': { body: profile } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Transações' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cartões de crédito' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar menu' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ preferences: { hiddenModules: ['transactions', 'cards'] } });
    expect(await screen.findByText('Menu guardado.')).toBeTruthy();
  });

  it('o menu não é enviado com o formulário principal', async () => {
    const calls = mockApi({ ...profileRoutes(), 'PATCH /profile': { body: profile } });
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByLabelText('País');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).not.toHaveProperty('preferences.hiddenModules');
  });
});

describe('ProfilePage for a read-only member and unmapped start pages (WEB-13-13, WEB-13-16)', () => {
  it('disables every preference field, not only the display name', async () => {
    mockApi(profileRoutes());
    renderWithDataRouter(<ProfilePage me={{ ...ME, readOnly: true }} menuModules={MENU} />);

    await screen.findByText('teste@exemplo.local');
    expect(fieldByLabel('Nome de apresentação').disabled).toBe(true);
    expect(fieldByLabel('País').disabled).toBe(true);
    expect(fieldByLabel('Idioma').disabled).toBe(true);
    expect(fieldByLabel('Página inicial').disabled).toBe(true);
  });

  it('shows the path itself for a start page without a name, not the dashboard name', async () => {
    mockApi(profileRoutes({ 'GET /profile': { body: { ...profile, startPages: ['/', '/pagina-nova'] } } }));
    renderWithDataRouter(<ProfilePage me={ME} menuModules={MENU} />);

    await screen.findByText('teste@exemplo.local');
    const select = screen.getByLabelText<HTMLSelectElement>('Página inicial');
    const labels = Array.from(select.options, (o: HTMLOptionElement) => o.textContent);
    expect(labels).toContain('/pagina-nova');
  });
});
