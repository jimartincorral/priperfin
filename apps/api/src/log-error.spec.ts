import { Prisma } from './generated/client';
import { forLog, framesOf } from './log-error';

describe('what of an error goes in the log', () => {
  it('leaves out the query the database puts in front', () => {
    const error = new Prisma.PrismaClientValidationError(
      '\nInvalid `prisma.transaction.create()` invocation:\n\n' +
        '{\n  data: {\n    description: "DR SMITH",\n\n    notes: "knee"\n  }\n}\n\n' +
        'Argument `date` is missing.',
      { clientVersion: '7' },
    );
    expect(forLog(error)).toBe(
      'PrismaClientValidationError: Argument `date` is missing.',
    );
  });

  it('says which kind of refusal it was', () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      '\nInvalid `prisma.account.create()` invocation:\n\n\n' +
        'Unique constraint failed on the fields: (`name`)',
      { code: 'P2002', clientVersion: '7' },
    );
    expect(forLog(error)).toBe(
      'PrismaClientKnownRequestError P2002: Unique constraint failed on the fields: (`name`)',
    );
  });

  it('leaves out what is quoted, also when that has quotes in it', () => {
    let error: unknown;
    try {
      JSON.parse('{"notes": "knee" again}');
    } catch (e) {
      error = e;
    }
    expect(forLog(error)).toMatch(/^SyntaxError: /);
    expect(forLog(error)).not.toMatch(/knee|notes/);
    expect(forLog(new Error('value is "say "knee"" on line 2'))).toBe(
      'Error: value is "…" on line 2',
    );
  });

  it('keeps everything else, and takes what is no error', () => {
    expect(forLog(new TypeError('x is not a function'))).toBe(
      'TypeError: x is not a function',
    );
    expect(forLog('no')).toBe('no');
    expect(forLog(undefined)).toBe('undefined');
  });

  it('says where, without the message the stack starts with', () => {
    const frames = framesOf(new Error('DR SMITH\n    at home'));
    expect(frames).toContain('log-error.spec.ts');
    expect(frames).not.toContain('SMITH');
    expect(framesOf('no')).toBe('');
  });
});
