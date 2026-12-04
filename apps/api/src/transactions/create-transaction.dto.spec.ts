import {
  ArgumentMetadata,
  BadRequestException,
  ValidationPipe,
} from '@nestjs/common';
import { CreateTransactionDto } from './create-transaction.dto';

// The same pipe POST /transactions runs.
const pipe = new ValidationPipe({ transform: true });
const metadata: ArgumentMetadata = {
  type: 'body',
  metatype: CreateTransactionDto,
};

const validate = (body: Record<string, unknown>) =>
  pipe.transform(body, metadata);

const errorsFor = async (body: Record<string, unknown>): Promise<string[]> => {
  try {
    await validate(body);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return (e as BadRequestException).getResponse()['message'];
  }
};

const UUID = '6f1c2b1e-8d4a-4b8e-9a5e-2f3c4d5e6f70';

// What the Expenses "add" form sends: no transfer fields at all.
const manualEntry = {
  date: '2026-12-04T00:00:00.000Z',
  description: 'Salary',
  amount: 1500,
  categoryId: null,
  costObjectId: null,
  accountId: null,
  notes: '',
};

describe('CreateTransactionDto', () => {
  it('accepts a manual income entry without transfer fields', async () => {
    await expect(errorsFor(manualEntry)).resolves.toEqual([]);
  });

  it('accepts a manual expense entry without transfer fields', async () => {
    await expect(errorsFor({ ...manualEntry, amount: -20 })).resolves.toEqual(
      [],
    );
  });

  it('accepts the nullable IDs left out entirely', async () => {
    await expect(
      errorsFor({ date: manualEntry.date, description: 'Cash', amount: 5 }),
    ).resolves.toEqual([]);
  });

  it('accepts the nullable IDs as null', async () => {
    await expect(
      errorsFor({ ...manualEntry, transferAccountId: null }),
    ).resolves.toEqual([]);
  });

  it('accepts UUIDs for the nullable IDs', async () => {
    await expect(
      errorsFor({
        ...manualEntry,
        categoryId: UUID,
        costObjectId: UUID,
        accountId: UUID,
        transferAccountId: UUID,
      }),
    ).resolves.toEqual([]);
  });

  it.each(['categoryId', 'costObjectId', 'accountId', 'transferAccountId'])(
    'still rejects a %s that is not a UUID',
    async (field) => {
      await expect(
        errorsFor({ ...manualEntry, [field]: 'not-a-uuid' }),
      ).resolves.toEqual([`${field} must be a UUID`]);
    },
  );
});
