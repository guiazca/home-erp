import { describe, expect, it } from 'vitest';
import { manifestProblems, type AppManifest } from './app-manifest';

const app = (key: string, dependsOn: string[] = []): AppManifest => ({ key, dependsOn });

describe('manifestProblems', () => {
  it('accepts applications with valid keys and satisfied dependencies', () => {
    expect(manifestProblems([app('finance'), app('mail'), app('price-tracking', ['finance'])])).toEqual([]);
  });

  it.each(['Finance', 'price_tracking', '-mail', 'mail-', '1mail', '', 'a'.repeat(41), 'price--tracking'])('refuses the key %j', (key) => {
    expect(manifestProblems([app(key)])).toEqual([`invalid key: ${JSON.stringify(key)}`]);
  });

  it('refuses two applications with the same key', () => {
    expect(manifestProblems([app('mail'), app('mail')])).toEqual(['duplicate key: mail']);
  });

  it('refuses a dependency on an application that does not exist', () => {
    expect(manifestProblems([app('mail', ['finance'])])).toEqual(['mail depends on unknown application: finance']);
  });

  it('refuses an application that depends on itself', () => {
    expect(manifestProblems([app('mail', ['mail'])])).toEqual(['dependency cycle: mail -> mail']);
  });

  it('refuses a cycle through several applications, naming the path', () => {
    const problems = manifestProblems([app('a', ['b']), app('b', ['c']), app('c', ['a'])]);
    expect(problems).toEqual(['dependency cycle: a -> b -> c -> a']);
  });

  it('accepts a diamond: two applications sharing a dependency is not a cycle', () => {
    expect(manifestProblems([app('base'), app('left', ['base']), app('right', ['base']), app('top', ['left', 'right'])])).toEqual([]);
  });
});
