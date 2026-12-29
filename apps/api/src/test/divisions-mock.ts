import type { DivisionsService } from '../rules/divisions.service';

/** No rule divides anything. */
export const divisionsMock = () =>
  ({
    follow: jest.fn().mockResolvedValue(0),
    amountChanged: jest.fn().mockResolvedValue(undefined),
    leaveWhole: jest.fn().mockResolvedValue(undefined),
    waiting: jest.fn().mockResolvedValue([]),
    divide: jest.fn(),
  }) as unknown as jest.Mocked<DivisionsService>;
