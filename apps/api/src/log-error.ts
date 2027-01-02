/**
 * What of an error may go in the log. People share the log when they ask for
 * help, and a message can hold what they typed in or what the bank sent: the
 * database puts the whole query in it, and whatever could not be read is
 * quoted. What is left is enough to find where it went wrong.
 */
export function forLog(error: unknown): string {
  if (!(error instanceof Error)) return withoutQuotes(String(error));
  const code = (error as { code?: unknown }).code;
  const message = error.name.startsWith('PrismaClient')
    ? lastParagraph(error.message)
    : error.message;
  return [
    error.name,
    typeof code === 'string' ? ` ${code}` : '',
    message ? `: ${withoutQuotes(message)}` : '',
  ].join('');
}

/** Where it went wrong. The stack starts with the message, so not that. */
export const framesOf = (error: unknown): string =>
  error instanceof Error
    ? (error.stack ?? '')
        .replace(error.message, '')
        .split('\n')
        .filter((line) => /^\s+at /.test(line))
        .join('\n')
    : '';

/** From the first quote to the last: what is quoted can have quotes in it. */
const withoutQuotes = (text: string) => text.replace(/".*"/s, '"…"');

/** The query comes first, then what is wrong with it. */
const lastParagraph = (text: string) =>
  text
    .trim()
    .split(/\n\s*\n/)
    .pop()!
    .trim();
