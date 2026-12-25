import { describe, expect, it } from 'vitest';
import { isPathAllowed } from './robots';

const UA = 'HomeERPPriceTracker';

describe('isPathAllowed (robots.txt for our user agent)', () => {
  it('allows everything when there is no matching rule', () => {
    expect(isPathAllowed('', UA, '/produto/1')).toBe(true);
    expect(isPathAllowed('User-agent: Googlebot\nDisallow: /\n', UA, '/produto/1')).toBe(true);
  });

  it('applies the wildcard group', () => {
    expect(isPathAllowed('User-agent: *\nDisallow: /checkout', UA, '/checkout/1')).toBe(false);
    expect(isPathAllowed('User-agent: *\nDisallow: /checkout', UA, '/produto/1')).toBe(true);
  });

  it('prefers our own group over the wildcard', () => {
    const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: HomeERPPriceTracker\nDisallow:\n';
    expect(isPathAllowed(robots, UA, '/produto/1')).toBe(true);
  });

  it('lets the longest matching rule win, Allow included', () => {
    const robots = 'User-agent: *\nDisallow: /produto\nAllow: /produto/publico';
    expect(isPathAllowed(robots, UA, '/produto/publico/1')).toBe(true);
    expect(isPathAllowed(robots, UA, '/produto/outro')).toBe(false);
  });

  it('ignores comments and blank lines', () => {
    const robots = '# comentário\nUser-agent: * # todos\n\nDisallow: /privado # fim\n';
    expect(isPathAllowed(robots, UA, '/privado')).toBe(false);
  });

  it('honours wildcards in rules, as crawlers do', () => {
    expect(isPathAllowed('User-agent: *\nDisallow: /*/checkout', UA, '/loja/checkout')).toBe(false);
    expect(isPathAllowed('User-agent: *\nDisallow: /*/checkout', UA, '/loja/produto')).toBe(true);
    expect(isPathAllowed('User-agent: *\nDisallow: /*?sort=', UA, '/categoria?sort=preco')).toBe(false);
  });

  it('honours the $ end anchor', () => {
    expect(isPathAllowed('User-agent: *\nDisallow: /*.pdf$', UA, '/ficha.pdf')).toBe(false);
    expect(isPathAllowed('User-agent: *\nDisallow: /*.pdf$', UA, '/ficha.pdf?v=2')).toBe(true);
  });
});
