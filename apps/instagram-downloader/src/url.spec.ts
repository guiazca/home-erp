import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInstagramUrl } from './url.ts';

test('aceita publicações, reels e TV com código alfanumérico', () => {
  assert.deepEqual(parseInstagramUrl('https://www.instagram.com/p/AbC_-123/'), {
    ok: true,
    kind: 'post',
    code: 'AbC_-123',
    canonicalUrl: 'https://www.instagram.com/p/AbC_-123/',
  });
  assert.deepEqual(parseInstagramUrl('https://instagram.com/reel/XyZ9/?igsh=abc'), {
    ok: true,
    kind: 'reel',
    code: 'XyZ9',
    canonicalUrl: 'https://www.instagram.com/reel/XyZ9/',
  });
  assert.deepEqual(parseInstagramUrl('https://www.instagram.com/reels/XyZ9/'), {
    ok: true,
    kind: 'reel',
    code: 'XyZ9',
    canonicalUrl: 'https://www.instagram.com/reel/XyZ9/',
  });
  assert.deepEqual(parseInstagramUrl('https://www.instagram.com/tv/Tv12345/'), {
    ok: true,
    kind: 'video',
    code: 'Tv12345',
    canonicalUrl: 'https://www.instagram.com/tv/Tv12345/',
  });
});

test('aceita stories públicos com utilizador e identificador numérico', () => {
  assert.deepEqual(parseInstagramUrl('https://www.instagram.com/stories/some.user_1/3141592653589/'), {
    ok: true,
    kind: 'story',
    username: 'some.user_1',
    storyId: '3141592653589',
    canonicalUrl: 'https://www.instagram.com/stories/some.user_1/3141592653589/',
  });
});

test('remove espaços exteriores e ignora query string e fragmento', () => {
  const result = parseInstagramUrl('  https://www.instagram.com/p/AbCdE/?utm=x#frag  ');
  assert.equal(result.ok, true);
  assert.equal(result.canonicalUrl, 'https://www.instagram.com/p/AbCdE/');
});

test('rejeita entradas vazias ou longas demais', () => {
  assert.deepEqual(parseInstagramUrl('   '), { ok: false, error: 'empty' });
  assert.deepEqual(parseInstagramUrl('https://www.instagram.com/p/' + 'a'.repeat(3000)), {
    ok: false,
    error: 'too-long',
  });
});

test('rejeita esquemas que não sejam https', () => {
  assert.deepEqual(parseInstagramUrl('http://www.instagram.com/p/AbCdE/'), {
    ok: false,
    error: 'unsupported-scheme',
  });
  assert.deepEqual(parseInstagramUrl('file:///etc/passwd'), {
    ok: false,
    error: 'unsupported-scheme',
  });
  assert.deepEqual(parseInstagramUrl('javascript:alert(1)'), {
    ok: false,
    error: 'unsupported-scheme',
  });
});

test('rejeita hosts que não sejam o Instagram (proteção contra SSRF)', () => {
  const hostsRejeitados = [
    'https://localhost/p/AbCdE/',
    'https://127.0.0.1/p/AbCdE/',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/p/AbCdE/',
    'https://instagram.com.evil.example/p/AbCdE/',
    'https://evil.example/?instagram.com/p/AbCdE/',
    'https://evil.example/p/AbCdE/?next=https://www.instagram.com/p/AbCdE/',
    'https://notinstagram.com/p/AbCdE/',
  ];
  for (const url of hostsRejeitados) {
    assert.deepEqual(parseInstagramUrl(url), { ok: false, error: 'unsupported-host' }, url);
  }
});

test('rejeita credenciais e portas não padrão', () => {
  assert.deepEqual(parseInstagramUrl('https://user:pass@www.instagram.com/p/AbCdE/'), {
    ok: false,
    error: 'unsupported-host',
  });
  assert.deepEqual(parseInstagramUrl('https://www.instagram.com:8443/p/AbCdE/'), {
    ok: false,
    error: 'unsupported-host',
  });
});

test('rejeita caminhos que não sejam conteúdo individual', () => {
  const caminhos = [
    'https://www.instagram.com/',
    'https://www.instagram.com/some.user/',
    'https://www.instagram.com/p/',
    'https://www.instagram.com/p/AbC/extra/',
    'https://www.instagram.com/p/../../accounts/',
    'https://www.instagram.com/p/AbCdE%2F..%2F/',
    'https://www.instagram.com/stories/some.user/abc/',
  ];
  for (const url of caminhos) {
    assert.deepEqual(parseInstagramUrl(url), { ok: false, error: 'unsupported-path' }, url);
  }
});

test('não aceita texto que não seja um URL', () => {
  assert.deepEqual(parseInstagramUrl('instagram.com/p/AbCdE/'), {
    ok: false,
    error: 'invalid-url',
  });
  assert.deepEqual(parseInstagramUrl('not a url'), { ok: false, error: 'invalid-url' });
});

test('recusa nomes herdados de objetos como categoria de conteúdo', () => {
  for (const name of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
    const result = parseInstagramUrl(`https://www.instagram.com/${name}/AbC_-123/`);
    assert.deepEqual(result, { ok: false, error: 'unsupported-path' }, name);
  }
});
