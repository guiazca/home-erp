/** Bytes of UTF-8 in one RFC 2047 encoded word, so that the word stays under its 75 characters. */
const ENCODED_WORD_BYTES = 45;

/** ASCII goes as it is; anything else as RFC 2047 encoded words, cut between characters and folded. */
const encodeSubject = (subject: string): string => {
  if (/^[\x20-\x7e]*$/.test(subject)) return subject;
  const words: string[] = [];
  let current = '';
  for (const character of subject) {
    if (Buffer.byteLength(current + character) > ENCODED_WORD_BYTES) {
      words.push(current);
      current = '';
    }
    current += character;
  }
  words.push(current);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word, 'utf8').toString('base64')}?=`).join('\r\n ');
};

/**
 * An RFC 5322 message with one recipient and a plain-text body. Pure. A line break in the address or
 * in the subject would add headers, so both are refused, whatever checked them before.
 */
export const buildPlainTextMessage = (message: { to: string; subject: string; body: string }): string => {
  if (/[\r\n]/.test(message.to) || /[\r\n]/.test(message.subject)) throw new Error('a message header cannot hold a line break');
  const body = Buffer.from(message.body.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64');
  return [
    `To: ${message.to}`,
    `Subject: ${encodeSubject(message.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    ...(body.match(/.{1,76}/g) ?? []),
  ].join('\r\n');
};
