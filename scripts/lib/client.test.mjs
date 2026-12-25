// Cookie jar of the audit client: cookies accumulate and Max-Age=0 removes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from './client.mjs';

// Replaces fetch with a stub that answers from a list and records the cookie header of each request.
function stubFetch(responses) {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    sent.push(init.headers.cookie ?? '');
    const { setCookie } = responses.shift();
    return {
      status: 200,
      headers: { getSetCookie: () => setCookie },
      text: async () => '{}',
    };
  };
  return { sent, restore: () => (globalThis.fetch = original) };
}

test('cookies set by earlier responses are kept, not replaced by the last response', async () => {
  const stub = stubFetch([
    { setCookie: ['sessao=abc; Path=/; HttpOnly', 'idioma=pt; Path=/'] },
    { setCookie: ['outra=1; Path=/'] },
    { setCookie: [] },
  ]);
  try {
    const client = createClient('http://127.0.0.1:1');
    await client.get('/a');
    await client.get('/b');
    await client.get('/c');
    assert.equal(stub.sent[0], '');
    assert.equal(stub.sent[1], 'sessao=abc; idioma=pt');
    assert.equal(stub.sent[2], 'sessao=abc; idioma=pt; outra=1');
  } finally {
    stub.restore();
  }
});

test('a Set-Cookie with Max-Age=0 removes the cookie from the jar', async () => {
  const stub = stubFetch([{ setCookie: ['sessao=abc; Path=/'] }, { setCookie: ['sessao=; Path=/; Max-Age=0'] }, { setCookie: [] }]);
  try {
    const client = createClient('http://127.0.0.1:1');
    await client.get('/a');
    await client.get('/b');
    await client.get('/c');
    assert.equal(stub.sent[2], '');
  } finally {
    stub.restore();
  }
});
