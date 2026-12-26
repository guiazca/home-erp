/**
 * Tests of the smoke client and checker in client.mjs.
 *
 * - The smoke checks compare JSON-serialised values. JSON.stringify maps undefined, NaN and null
 *   to the same outcome, so a check on a missing field must not pass (QA-001 TST-010, senior review L11-23).
 * - The audit client keeps its cookie jar across responses: cookies accumulate and Max-Age=0 removes them.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChecker, createClient } from './client.mjs';

function quietly(fn) {
  const log = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = log;
  }
}

function checkOne(expected, actual) {
  const checker = createChecker('test');
  quietly(() => checker.check('case', expected, actual));
  return checker.failed() === 0;
}

test('equal values pass and different values fail', () => {
  assert.equal(checkOne('abc', 'abc'), true);
  assert.equal(checkOne(3, 3), true);
  assert.equal(checkOne(1, 2), false);
});

test('a missing actual value fails instead of matching a missing expectation', () => {
  assert.equal(checkOne('id-1', undefined), false);
  assert.equal(checkOne(undefined, undefined), false);
});

test('NaN does not pass as null', () => {
  assert.equal(checkOne(null, NaN), false);
  assert.equal(checkOne(NaN, NaN), false);
});

test('an undefined expectation is refused, not compared', () => {
  assert.equal(checkOne(undefined, 'x'), false);
});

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
