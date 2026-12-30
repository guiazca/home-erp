import { describe, expect, it } from 'vitest';
import { extractReadableText, htmlToText, type GmailPayload } from './gmail-message-text';

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');

describe('extractReadableText (ADR-0055, reading on demand)', () => {
  it('returns the plain text part of a multipart message, decoding base64url', () => {
    const payload: GmailPayload = {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64('Olá, fatura sintética de teste.') } },
        { mimeType: 'text/html', body: { data: b64('<p>Olá</p>') } },
      ],
    };
    expect(extractReadableText(payload)).toEqual({ text: 'Olá, fatura sintética de teste.', truncated: false });
  });

  it('falls back to HTML converted to text, without scripts, styles or tags', () => {
    const html = '<style>p{color:red}</style><script>alert(1)</script><p>Pagamento &amp; prazo</p><br>Obrigado';
    const payload: GmailPayload = { mimeType: 'text/html', body: { data: b64(html) } };
    const result = extractReadableText(payload);
    expect(result.text).toBe('Pagamento & prazo\n\nObrigado');
    expect(result.text).not.toMatch(/<|alert|color/);
  });

  it('reads a text part nested under a multipart/mixed container', () => {
    const payload: GmailPayload = {
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64('aninhado') } }] },
        { mimeType: 'application/pdf', filename: 'fatura.pdf', body: { size: 1000 } },
      ],
    };
    expect(extractReadableText(payload).text).toBe('aninhado');
  });

  it('returns an empty text when there is no textual part, and never reads attachments', () => {
    const payload: GmailPayload = { mimeType: 'application/pdf', filename: 'x.pdf', body: { size: 10 } };
    expect(extractReadableText(payload)).toEqual({ text: '', truncated: false });
  });

  it('caps the text and says so', () => {
    const long = 'a'.repeat(60_000);
    const result = extractReadableText({ mimeType: 'text/plain', body: { data: b64(long) } });
    expect(result.text.length).toBe(50_000);
    expect(result.truncated).toBe(true);
  });
});

describe('htmlToText with hostile mail', () => {
  it.each(['<', '<a a="', '<script>', '<style '])('converts 400 KB of repeated %j without holding the process', (unit) => {
    const started = performance.now();
    htmlToText(unit.repeat(Math.ceil(400_000 / unit.length)));
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('reads a message with references that name no character, and with an uppercase X', () => {
    expect(htmlToText('<p>a &#99999999; &#X41; &eacute;</p>')).toBe('a &#99999999; A é');
  });
});
