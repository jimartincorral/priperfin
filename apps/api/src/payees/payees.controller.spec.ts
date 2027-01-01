import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PayeeFiguresService } from './payee-figures.service';
import { PayeesController } from './payees.controller';
import { PayeesService } from './payees.service';

// Over HTTP: what is in an address is always text, which calling the
// controller directly would not show.
describe('PayeesController', () => {
  let app: INestApplication;
  const spending = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PayeesController],
      providers: [
        { provide: PayeesService, useValue: {} },
        { provide: PayeeFiguresService, useValue: { spending } },
        {
          provide: PrismaService,
          useValue: {
            untilChanged: (_: string, work: () => unknown) => work(),
          },
        },
      ],
    })
      .overrideGuard(SessionAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const asker = context
            .switchToHttp()
            .getRequest<{ profile: unknown }>();
          asker.profile = { id: 'profile' };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(() => {
    spending.mockReset().mockResolvedValue({ total: 0, count: 0, items: [] });
  });
  afterAll(() => app.close());

  const asked = async (query: string) => {
    await request(app.getHttpServer())
      .get(`/payees/spending?${query}`)
      .expect(200);
    return (spending.mock.calls[0] as unknown[])[0];
  };

  it('reads the year of a report as a number', async () => {
    expect(await asked('filterMode=year&year=2026')).toEqual({
      filterMode: 'year',
      year: 2026,
    });
  });

  it('reads the month and the monthly average too', async () => {
    expect(
      await asked('filterMode=month&month=12&year=2026&averageMonthly=true'),
    ).toEqual({
      filterMode: 'month',
      month: 12,
      year: 2026,
      averageMonthly: true,
    });
  });

  it('refuses a year that is none', async () => {
    await request(app.getHttpServer())
      .get('/payees/spending?filterMode=year&year=soon')
      .expect(400);
    expect(spending).not.toHaveBeenCalled();
  });
});
