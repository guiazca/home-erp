import { EventEmitter } from 'node:events';
import type { LookupFunction } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { postToPublicHttps } from './public-request';

/**
 * The network is replaced at the edge (DNS and the https module), so these tests see what the
 * application would really open. Hosts are synthetic and nothing leaves the machine.
 */
const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
const https = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('node:dns/promises', () => dns);
vi.mock('node:https', () => https);

const LINK = 'https://news.example.test/u?token=synthetic';
const PUBLIC_A = '93.184.216.34';
const PUBLIC_B = '2606:2800:220:1:248:1893:25c8:1946';

interface SentOptions {
  method: string;
  agent: unknown;
  lookup: LookupFunction;
  headers: Record<string, unknown>;
}

/** Answers the next connection with this status, or breaks it with this error. */
function answerWith(outcome: number | Error) {
  const response = { statusCode: typeof outcome === 'number' ? outcome : undefined, destroy: vi.fn() };
  const sent = Object.assign(new EventEmitter(), { end: vi.fn() });
  https.request.mockImplementation((_url: URL, _options: SentOptions, onResponse: (res: typeof response) => void) => {
    sent.end.mockImplementation(() => {
      if (outcome instanceof Error) sent.emit('error', outcome);
      else onResponse(response);
    });
    return sent;
  });
  return { response, sent };
}

const sentOptions = () => https.request.mock.calls[0]![1] as SentOptions;

const lookUp = (lookup: LookupFunction, options: { all?: boolean }) =>
  new Promise<{ address: unknown; family: unknown }>((resolve, reject) => {
    lookup('news.example.test', options, (error, address, family) => (error ? reject(error) : resolve({ address, family })));
  });

afterEach(() => {
  vi.resetAllMocks();
});

describe('postToPublicHttps', () => {
  it('connects only to the addresses it checked, whatever the name answers later', async () => {
    dns.lookup.mockResolvedValueOnce([{ address: PUBLIC_A }, { address: PUBLIC_B }]);
    dns.lookup.mockResolvedValue([{ address: '127.0.0.1' }]);
    answerWith(200);

    await postToPublicHttps(LINK, 'a=1', 'text/plain', { timeoutMs: 1000 });

    const { lookup } = sentOptions();
    await expect(lookUp(lookup, {})).resolves.toEqual({ address: PUBLIC_A, family: 4 });
    await expect(lookUp(lookup, { all: true })).resolves.toMatchObject({
      address: [
        { address: PUBLIC_A, family: 4 },
        { address: PUBLIC_B, family: 6 },
      ],
    });
    expect(dns.lookup).toHaveBeenCalledTimes(1);
  });

  it('does not reuse a connection opened earlier, which would skip the checked addresses', async () => {
    dns.lookup.mockResolvedValue([{ address: PUBLIC_A }]);
    answerWith(200);
    await postToPublicHttps(LINK, 'a=1', 'text/plain', { timeoutMs: 1000 });
    expect(sentOptions().agent).toBe(false);
  });

  it('asks for every address of the name, so that one private address is enough to refuse', async () => {
    dns.lookup.mockImplementation((_host: string, options?: { all?: boolean }) =>
      Promise.resolve(options?.all ? [{ address: PUBLIC_A }, { address: '10.0.0.5' }] : { address: PUBLIC_A }),
    );
    await expect(postToPublicHttps(LINK, '', 'text/plain', { timeoutMs: 1000 })).rejects.toThrow('refused: not a public address');
    expect(https.request).not.toHaveBeenCalled();
  });

  it('refuses a name that has no address', async () => {
    dns.lookup.mockResolvedValue([]);
    await expect(postToPublicHttps(LINK, '', 'text/plain', { timeoutMs: 1000 })).rejects.toThrow('refused: not a public address');
    expect(https.request).not.toHaveBeenCalled();
  });

  it.each(['https://127.0.0.1/u', 'https://[::1]/u', 'https://[::ffff:10.0.0.1]/u', 'https://2130706433/u'])(
    'refuses a private address written in the link itself: %s',
    async (link) => {
      await expect(postToPublicHttps(link, '', 'text/plain', { timeoutMs: 1000 })).rejects.toThrow('refused: not a public address');
      expect(dns.lookup).not.toHaveBeenCalled();
      expect(https.request).not.toHaveBeenCalled();
    },
  );

  it.each(['http://news.example.test/u', 'https://user@news.example.test/u', 'https://:dummy-secret@news.example.test/u'])(
    'refuses a link that is not plain https, before looking up the name: %s',
    async (link) => {
      await expect(postToPublicHttps(link, '', 'text/plain', { timeoutMs: 1000 })).rejects.toThrow('refused: not a plain https address');
      expect(dns.lookup).not.toHaveBeenCalled();
    },
  );

  it('posts the body with its size in bytes and returns a redirect as it is, without following it', async () => {
    dns.lookup.mockResolvedValue([{ address: PUBLIC_A }]);
    const { response, sent } = answerWith(302);

    await expect(postToPublicHttps(LINK, 'nome=João', 'application/x-www-form-urlencoded', { timeoutMs: 1000 })).resolves.toEqual({
      status: 302,
    });

    expect(sentOptions()).toMatchObject({
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': 10 },
    });
    expect(sent.end).toHaveBeenCalledWith('nome=João');
    expect(https.request).toHaveBeenCalledTimes(1);
    expect(response.destroy).toHaveBeenCalled();
  });

  it('fails when the connection breaks, instead of reporting an answer', async () => {
    dns.lookup.mockResolvedValue([{ address: PUBLIC_A }]);
    answerWith(new Error('synthetic connection reset'));
    await expect(postToPublicHttps(LINK, '', 'text/plain', { timeoutMs: 1000 })).rejects.toThrow('synthetic connection reset');
  });
});
