import { Prisma } from '../generated/client';

/**
 * Payments that still ask for a category: they have none, or one of the parts
 * they were divided into has none. Money moved between own accounts needs
 * none, and cash nobody explained asks for that instead.
 */
export const WITHOUT_CATEGORY = {
  isTransfer: false,
  cashKey: null,
  OR: [
    { categoryId: null, splits: { none: {} } },
    { splits: { some: { categoryId: null } } },
  ],
} satisfies Prisma.TransactionWhereInput;
