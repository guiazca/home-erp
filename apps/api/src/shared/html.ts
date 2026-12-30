/**
 * A small reader of HTML that came from outside (e-mails and store pages). It walks the text once,
 * so its time grows with the size: regular expressions such as `<[^>]+>` grow with the square of it,
 * and one hostile message or page then holds the whole API. It is not a full HTML parser: it gives
 * tags, attributes and text, which is all the callers need.
 */

export type HtmlToken =
  | { type: 'text'; text: string }
  | { type: 'tag'; name: string; closing: boolean; attrs: Record<string, string> }
  /** `script` and `style`: the content is not HTML, so it comes whole. */
  | { type: 'raw'; name: 'script' | 'style'; attrs: Record<string, string>; content: string };

const LETTER = /^[A-Za-z]$/;
const SPACE = /^\s$/;
const RAW_END = { script: /<\/script(?=[\s/>]|$)/gi, style: /<\/style(?=[\s/>]|$)/gi } as const;

/** Index of the ">" that ends the tag opened at `from`, outside quoted values; -1 when it never ends. */
function tagEnd(html: string, from: number): number {
  let afterEquals = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i]!;
    if (c === '>') return i;
    if (afterEquals && (c === '"' || c === "'")) {
      const close = html.indexOf(c, i + 1);
      if (close === -1) return -1;
      i = close;
      afterEquals = false;
    } else if (c === '=') afterEquals = true;
    else if (!SPACE.test(c)) afterEquals = false;
  }
  return -1;
}

function readAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
  let i = 0;
  const skip = () => {
    while (i < source.length && (SPACE.test(source[i]!) || source[i] === '/')) i++;
  };
  for (skip(); i < source.length; skip()) {
    const start = i;
    // A "=" at the start belongs to the name, so the loop always moves.
    do i++;
    while (i < source.length && !SPACE.test(source[i]!) && source[i] !== '=' && source[i] !== '/');
    const name = source.slice(start, i).toLowerCase();
    while (i < source.length && SPACE.test(source[i]!)) i++;
    let value = '';
    if (source[i] === '=') {
      i++;
      while (i < source.length && SPACE.test(source[i]!)) i++;
      const quote = source[i];
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, i + 1);
        value = source.slice(i + 1, close === -1 ? source.length : close);
        i = close === -1 ? source.length : close + 1;
      } else {
        const from = i;
        while (i < source.length && !SPACE.test(source[i]!)) i++;
        value = source.slice(from, i);
      }
    }
    if (!(name in attrs)) attrs[name] = value;
  }
  return { ...attrs };
}

/** Tags, text and raw blocks in order. A construct that never ends is dropped with what follows, as a browser does. */
export function* scanHtml(html: string): Generator<HtmlToken> {
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open === -1) {
      yield { type: 'text', text: html.slice(i) };
      return;
    }
    if (open > i) yield { type: 'text', text: html.slice(i, open) };
    const next = html[open + 1] ?? '';
    if (next === '!' || next === '?') {
      const comment = html.startsWith('<!--', open);
      const end = html.indexOf(comment ? '-->' : '>', open + 2);
      if (end === -1) return;
      i = end + (comment ? 3 : 1);
      continue;
    }
    const closing = next === '/';
    if (!LETTER.test(html[open + (closing ? 2 : 1)] ?? '')) {
      // Not a tag: the "<" is text, together with what follows up to the next one.
      const following = html.indexOf('<', open + 1);
      const stop = following === -1 ? html.length : following;
      yield { type: 'text', text: html.slice(open, stop) };
      i = stop;
      continue;
    }
    const end = tagEnd(html, open + 1);
    if (end === -1) return;
    const inside = html.slice(open + (closing ? 2 : 1), end);
    const name = /^[^\s/]*/.exec(inside)![0].toLowerCase();
    const attrs = closing ? {} : readAttributes(inside.slice(name.length));
    i = end + 1;
    if (!closing && (name === 'script' || name === 'style')) {
      const finder = new RegExp(RAW_END[name]);
      finder.lastIndex = i;
      const close = finder.exec(html);
      yield { type: 'raw', name, attrs, content: html.slice(i, close ? close.index : html.length) };
      if (!close) return;
      const after = html.indexOf('>', close.index);
      if (after === -1) return;
      i = after + 1;
      continue;
    }
    yield { type: 'tag', name, closing, attrs };
  }
}

/** Names of the characters U+00A0 to U+00FF, in order: the accented letters of Portuguese are here. */
const LATIN_1 = (
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot ' +
  'cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml ' +
  'Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ' +
  'ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');

const NAMED = new Map<string, string>([
  ...LATIN_1.map((name, index): [string, string] => [name, String.fromCharCode(0xa0 + index)]),
  ['nbsp', ' '],
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['euro', '€'],
  ['hellip', '…'],
  ['ndash', '–'],
  ['mdash', '—'],
  ['lsquo', '‘'],
  ['rsquo', '’'],
  ['ldquo', '“'],
  ['rdquo', '”'],
  ['bull', '•'],
  ['trade', '™'],
]);

/** Replaces character references. One that names no character stays as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#[xX][0-9a-fA-F]{1,8}|#\d{1,8}|[A-Za-z][A-Za-z0-9]{1,31});/g, (match, code: string) => {
    if (code[0] !== '#') return NAMED.get(code) ?? match;
    const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    const isCharacter = point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff);
    return isCharacter ? String.fromCodePoint(point) : match;
  });
}
