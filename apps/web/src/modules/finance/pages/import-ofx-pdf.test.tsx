// @vitest-environment jsdom
// OFX and PDF statements are sent as their bytes and read on the server (issue #282).
// Entirely synthetic data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };

const OFX =
  'OFXHEADER:100\r\nDATA:OFXSGML\r\n\r\n<OFX><CURDEF>EUR<STMTTRN><DTPOSTED>20261105<TRNAMT>-12.50<FITID>FIT-A1<NAME>Loja Ficticia</STMTTRN></OFX>';

// A PDF signature and binary bytes, as a compressed PDF has them: NULs included.
const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x00, 0xff, 0x00, 0x13, 0x00]);

const openPage = () => {
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { status: 400, body: { title: 'Recusado', status: 400 } },
  });
  renderWithClient(<ImportPage me={ME} />);
  return calls;
};

const pickAccountAndFile = async (bytes: Uint8Array<ArrayBuffer>, name: string) => {
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([bytes], name)] } });
};

const sentBody = async (calls: FetchCall[]) => {
  fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);
  await waitFor(() => expect(calls.filter((c) => c.method === 'POST' && c.path === '/finance/imports').length).toBe(1));
  return calls.find((c) => c.method === 'POST' && c.path === '/finance/imports')!.body as Record<string, unknown>;
};

describe('import screen: OFX and PDF statements', () => {
  it('accepts an OFX file, recognises it, and sends its bytes for the server to read', async () => {
    const calls = openPage();
    await pickAccountAndFile(new TextEncoder().encode(OFX), 'extrato.ofx');

    expect(await screen.findByText(/OFX/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    const body = await sentBody(calls);
    expect(typeof body.contentBase64).toBe('string');
    expect(body).not.toHaveProperty('content');
  });

  it('accepts a PDF even though its bytes hold NULs, and sends them unchanged as base64', async () => {
    const calls = openPage();
    await pickAccountAndFile(PDF, 'extrato.pdf');

    expect(await screen.findByText(/PDF/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    const body = await sentBody(calls);
    expect(body.contentBase64).toBe(Buffer.from(PDF).toString('base64'));
    expect(body).not.toHaveProperty('content');
  });

  it('keeps refusing a plain binary file that is neither OFX nor PDF', async () => {
    openPage();
    await pickAccountAndFile(Uint8Array.from([0x89, 0x50, 0x00, 0x47]), 'imagem.csv');
    expect((await screen.findByRole('alert')).textContent).toMatch(/UTF-16 ou contém caracteres nulos/);
  });
});
