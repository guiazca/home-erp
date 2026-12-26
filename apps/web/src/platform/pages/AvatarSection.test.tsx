// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AvatarSection } from './AvatarSection';
import { mockApi, renderWithDataRouter } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const png = (size = 16) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new File([bytes], 'foto.png', { type: 'image/png' });
};

function chooseFile(file: File) {
  fireEvent.change(screen.getByLabelText('Escolher imagem'), { target: { files: [file] } });
}

describe('AvatarSection', () => {
  it('mostra um texto alternativo quando há imagem e um texto quando não há', () => {
    mockApi({});
    const { unmount } = renderWithDataRouter(<AvatarSection hasAvatar={false} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Sem imagem')).toBeTruthy();
    unmount();
    renderWithDataRouter(<AvatarSection hasAvatar />);
    expect(screen.getByRole('img', { name: 'Imagem de perfil' }).getAttribute('src')).toContain('/api/v1/profile/avatar');
  });

  it('recusa, sem chamar o servidor, um ficheiro que não é PNG, JPEG ou WebP', async () => {
    const calls = mockApi({});
    renderWithDataRouter(<AvatarSection hasAvatar={false} />);
    chooseFile(new File(['%PDF-1.4'], 'fatura.pdf', { type: 'application/pdf' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Escolha um ficheiro PNG, JPEG ou WebP.');
    expect(calls).toEqual([]);
  });

  it('recusa, sem chamar o servidor, uma imagem acima de 256 KB', async () => {
    const calls = mockApi({});
    renderWithDataRouter(<AvatarSection hasAvatar={false} />);
    chooseFile(png(256 * 1024 + 1));
    expect((await screen.findByRole('alert')).textContent).toBe('A imagem tem de ter até 256 KB.');
    expect(calls).toEqual([]);
  });

  it('shows the reason the server gives when it refuses the picture', async () => {
    mockApi({
      'PUT /profile/avatar': {
        status: 413,
        body: { title: 'Imagem recusada', status: 413, detail: 'A imagem é grande demais para o servidor.' },
      },
    });
    renderWithDataRouter(<AvatarSection hasAvatar={false} />);
    chooseFile(png());

    expect((await screen.findByRole('alert')).textContent).toContain('A imagem é grande demais para o servidor.');
  });

  it('says the picture is being processed while the upload is pending', async () => {
    let finish: (answer: { body: unknown }) => void = () => undefined;
    mockApi({ 'PUT /profile/avatar': () => new Promise<{ body: unknown }>((resolve) => (finish = resolve)) });
    renderWithDataRouter(<AvatarSection hasAvatar={false} />);
    chooseFile(png());

    expect(await screen.findByText('A processar a imagem…')).toBeTruthy();
    finish({ body: { hasAvatar: true } });
    expect(await screen.findByText('Imagem guardada.')).toBeTruthy();
  });

  it('envia a imagem ao servidor em base64 e remove-a a pedido', async () => {
    const calls = mockApi({
      'PUT /profile/avatar': { body: { hasAvatar: true } },
      'DELETE /profile/avatar': { body: { hasAvatar: false } },
    });
    renderWithDataRouter(<AvatarSection hasAvatar />);
    chooseFile(png());
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/profile/avatar')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe('/profile/avatar');
    expect(typeof (put?.body as { dataBase64?: unknown } | undefined)?.dataBase64).toBe('string');
    fireEvent.click(screen.getByRole('button', { name: 'Remover imagem' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });
});
