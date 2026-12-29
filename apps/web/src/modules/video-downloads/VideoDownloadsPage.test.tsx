// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { VideoDownloadsPage } from './VideoDownloadsPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';
import type { DownloadJobView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function job(over: Partial<DownloadJobView> = {}): DownloadJobView {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    formatId: 'best',
    state: 'queued',
    attempt: 0,
    bytes: '0',
    failureReason: null,
    progress: null,
    createdAt: '2026-12-25T20:00:00.000Z',
    updatedAt: '2026-12-25T20:00:00.000Z',
    ...over,
  };
}

const JOBS = '/video-downloads/jobs';
const CANCEL = `${JOBS}/22222222-2222-4222-8222-222222222222/cancel`;

describe('VideoDownloadsPage', () => {
  it('lists the requested downloads with their state', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job()] } } });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    const row = await screen.findByRole('row', { name: /youtube\.com/ });
    expect(within(row).getByText('Em fila')).toBeTruthy();
  });

  it('shows the percentage of a download that is running', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job({ state: 'running', progress: 42 })] } } });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    const row = await screen.findByRole('row', { name: /youtube\.com/ });
    expect(within(row).getByText('A descarregar')).toBeTruthy();
    expect(within(row).getByText('42%')).toBeTruthy();
  });

  it('shows no percentage while the progress is unknown', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job({ state: 'running', progress: null })] } } });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    const row = await screen.findByRole('row', { name: /youtube\.com/ });
    expect(within(row).queryByText(/%$/)).toBeNull();
  });

  it('says so when no download was requested yet', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [] } } });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    expect(await screen.findByText('Ainda não pediu nenhum descarregamento.')).toBeTruthy();
  });

  it('sends the address and the chosen format when a download is requested', async () => {
    const calls = mockApi({
      [`GET ${JOBS}`]: { body: { jobs: [] } },
      [`POST ${JOBS}`]: { status: 201, body: { job: job() } },
    });
    renderWithClient(<VideoDownloadsPage me={ME} />);
    await screen.findByText('Ainda não pediu nenhum descarregamento.');

    fireEvent.change(screen.getByLabelText('Endereço do vídeo'), { target: { value: 'https://www.youtube.com/watch?v=abcdefghijk' } });
    fireEvent.change(screen.getByLabelText('Formato'), { target: { value: 'audio' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pedir descarregamento' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === JOBS)).toBe(true));
    const post = calls.find((c) => c.method === 'POST' && c.path === JOBS);
    expect(post?.body).toEqual({ sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk', formatId: 'audio' });
  });

  it('shows the refusal when the address is not accepted', async () => {
    mockApi({
      [`GET ${JOBS}`]: { body: { jobs: [] } },
      [`POST ${JOBS}`]: { status: 400, body: { messageCode: 'VIDEO_DOWNLOADS_URL_REJECTED', status: 400 } },
    });
    renderWithClient(<VideoDownloadsPage me={ME} />);
    await screen.findByText('Ainda não pediu nenhum descarregamento.');

    fireEvent.change(screen.getByLabelText('Endereço do vídeo'), { target: { value: 'http://127.0.0.1/video' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pedir descarregamento' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('offers cancel only for downloads still in the queue', async () => {
    const calls = mockApi({
      [`GET ${JOBS}`]: { body: { jobs: [job()] } },
      [`POST ${CANCEL}`]: { body: { job: job({ state: 'cancelled' }) } },
    });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar descarregamento' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === CANCEL)).toBe(true));
  });

  it('does not offer cancel for a finished download', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job({ state: 'completed' })] } } });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    await screen.findByRole('row', { name: /youtube\.com/ });
    expect(screen.queryByRole('button', { name: 'Cancelar descarregamento' })).toBeNull();
  });

  it('offers retry for a failed or cancelled download and sends it back to the queue', async () => {
    const RETRY = `${JOBS}/22222222-2222-4222-8222-222222222222/retry`;
    const calls = mockApi({
      [`GET ${JOBS}`]: { body: { jobs: [job({ state: 'failed', failureReason: 'provider-unavailable' })] } },
      [`POST ${RETRY}`]: { body: { job: job({ state: 'queued' }) } },
    });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Repetir descarregamento' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === RETRY)).toBe(true));
  });

  it('does not offer retry for a download that is still queued or completed', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job({ state: 'completed' })] } } });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    await screen.findByRole('row', { name: /youtube\.com/ });
    expect(screen.queryByRole('button', { name: 'Repetir descarregamento' })).toBeNull();
  });

  it('does not offer retry to a member who can only read', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job({ state: 'failed' })] } } });
    renderWithClient(<VideoDownloadsPage me={{ ...ME, readOnly: true }} />);

    await screen.findByRole('row', { name: /youtube\.com/ });
    expect(screen.queryByRole('button', { name: 'Repetir descarregamento' })).toBeNull();
  });

  it('shows only the list to a member who can only read', async () => {
    mockApi({ [`GET ${JOBS}`]: { body: { jobs: [job()] } } });
    renderWithClient(<VideoDownloadsPage me={{ ...ME, readOnly: true }} />);

    await screen.findByRole('row', { name: /youtube\.com/ });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByLabelText('Endereço do vídeo')).toBeNull();
  });

  it('refreshes the list when the cancel is refused because the download already started', async () => {
    let state: DownloadJobView['state'] = 'queued';
    mockApi({
      [`GET ${JOBS}`]: () => ({ body: { jobs: [job({ state })] } }),
      [`POST ${CANCEL}`]: () => {
        state = 'running';
        return { status: 400, body: { messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', status: 400 } };
      },
    });
    renderWithClient(<VideoDownloadsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar descarregamento' }));

    expect(await screen.findByText('A descarregar')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
