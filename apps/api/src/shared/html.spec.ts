import { describe, expect, it } from 'vitest';
import { decodeEntities, scanHtml, type HtmlToken } from './html';

const tokens = (html: string): HtmlToken[] => [...scanHtml(html)];
const tags = (html: string) => tokens(html).flatMap((t) => (t.type === 'tag' ? [t] : []));

describe('scanHtml', () => {
  it('reads tags, attributes and text in order', () => {
    expect(tokens('<p class=a data-x="1 > 0">Olá</p>')).toEqual([
      { type: 'tag', name: 'p', closing: false, attrs: { class: 'a', 'data-x': '1 > 0' } },
      { type: 'text', text: 'Olá' },
      { type: 'tag', name: 'p', closing: true, attrs: {} },
    ]);
  });

  it('gives the content of script and style as raw text, never as tags', () => {
    const [script, after] = tokens('<SCRIPT type="application/ld+json">{"a":"<b>"}</script >x');
    expect(script).toEqual({ type: 'raw', name: 'script', attrs: { type: 'application/ld+json' }, content: '{"a":"<b>"}' });
    expect(after).toEqual({ type: 'text', text: 'x' });
  });

  it('skips comments and declarations, and keeps a lone "<" as text', () => {
    expect(tokens('<!doctype html><!-- <p> -->a < b')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'text', text: '< b' },
    ]);
  });

  it('keeps the first value of a repeated attribute', () => {
    expect(tags('<meta content="1" content="2">')[0]?.attrs.content).toBe('1');
  });

  // Text from outside is hostile: the time must grow with the size, not with its square.
  it.each(['<', '<a', '<a a="', '<!--', '<script>', '<script ', '<style', '</', '& ', '&#'])(
    'reads 1 MB of repeated %j in linear time',
    (unit) => {
      const html = unit.repeat(Math.ceil(1_000_000 / unit.length));
      const started = performance.now();
      tokens(html);
      decodeEntities(html);
      expect(performance.now() - started).toBeLessThan(1500);
    },
  );
});

describe('decodeEntities', () => {
  it('decodes numeric and named entities, including accents', () => {
    expect(decodeEntities('Black &amp; Decker &#233;&#x41;&#X42; &eacute;&Ccedil;&euro;&hellip;')).toBe('Black & Decker éAB éÇ€…');
  });

  it('leaves what is not a character as it was written', () => {
    expect(decodeEntities('&#99999999; &#0; &#xD800; &nada;')).toBe('&#99999999; &#0; &#xD800; &nada;');
  });
});
