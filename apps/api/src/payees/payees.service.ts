import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Payee, Prisma } from '../generated/client';
import { dayOf } from '../investments/payments';
import type { Day } from '../monthly-balances/ledger';
import { PrismaService } from '../prisma/prisma.service';
import { profileSettingKey } from '../settings/setting-keys';
import {
  bankWording,
  Named,
  PayeeBook,
  plainText,
  type Source,
  SOURCE_SELECT,
  sourceOf,
} from './payee-names';
import {
  isOf,
  nameKey,
  NameSuggestion,
  suggestNames,
  TextUse,
} from './payee-suggestions';
import { PreviewPayeeDto, RecogniseDto, SavePayeeDto } from './payees.dto';

export const TIDY_KEY = 'tidy_names';
/** Prisma turns `in` lists into query parameters, and SQLite limits those. */
const CHUNK = 500;
/** How many texts a preview shows. */
const TEXTS = 8;
/** How many that have no name yet the list has. */
const UNNAMED = 500;

const PAYMENT_SELECT = {
  ...SOURCE_SELECT,
  id: true,
  date: true,
  amount: true,
  debtPart: true,
  isTransfer: true,
  investmentId: true,
  loanId: true,
  pending: true,
  notes: true,
  categoryId: true,
  account: { select: { name: true } },
  splits: { select: { amount: true, categoryId: true } },
} satisfies Prisma.TransactionSelect;
export type PayeePayment = Prisma.TransactionGetPayload<{
  select: typeof PAYMENT_SELECT;
}>;

interface Text extends TextUse {
  last: Day;
}

/** A name as the screens get it. */
export interface PayeeView {
  id: string;
  name: string;
  words: string[];
  ibans: string[];
  categoryId: string | null;
}

export interface PayeeList {
  /** Whether what has no name is shown tidied. */
  tidy: boolean;
  payees: (PayeeView & { payments: number; last: Day | null })[];
  /** Those without a name, as they are shown, the most used first. */
  unnamed: { key: string; name: string; payments: number; last: Day }[];
}

type WithCategory = Payee & { category: { id: string; type: string } | null };

const listIn = (json: string): string[] => {
  try {
    const list: unknown = JSON.parse(json);
    return Array.isArray(list)
      ? list.filter((s): s is string => typeof s === 'string')
      : [];
  } catch {
    return [];
  }
};

const viewOf = (p: Payee): PayeeView => ({
  id: p.id,
  name: p.name,
  words: listIn(p.words),
  ibans: listIn(p.ibans),
  categoryId: p.categoryId,
});
const namedOf = (p: WithCategory): Named => ({
  ...viewOf(p),
  category: p.category,
});

const same = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;
const once = (list: string[]) => [...new Set(list.filter(Boolean))];

/** As it is matched: words without accents, accounts without spaces. */
const recognised = ({ words = [], ibans = [] }: RecogniseDto) => ({
  words: once(words.map(plainText)),
  ibans: once(ibans.map((i) => i.replace(/\s+/g, '').toUpperCase())),
});

@Injectable()
export class PayeesService {
  constructor(private prisma: PrismaService) {}

  /** What every payment of this profile is called. */
  async book(profileId: string): Promise<PayeeBook> {
    return (await this.read(profileId)).book;
  }

  /** Only the names the user gave, for what does not show any. */
  async names(profileId: string): Promise<PayeeBook> {
    return new PayeeBook(await this.given(profileId));
  }

  private async given(profileId: string): Promise<Named[]> {
    const payees = await this.prisma.payee.findMany({
      where: { profileId },
      include: { category: { select: { id: true, type: true } } },
      orderBy: { name: 'asc' },
    });
    return payees.map(namedOf);
  }

  /** Every list of payments needs it, so it is kept while it holds. */
  private read(profileId: string) {
    return this.prisma.untilChanged(`payees|${profileId}`, () =>
      this.readNow(profileId),
    );
  }

  private async readNow(profileId: string) {
    const [payees, texts, setting] = await Promise.all([
      this.given(profileId),
      this.texts(profileId),
      this.prisma.setting.findUnique({
        where: { key: profileSettingKey(profileId, TIDY_KEY) },
      }),
    ]);
    const wording = bankWording(texts);
    const tidy = setting?.value !== 'off';
    return {
      payees,
      texts,
      wording,
      book: new PayeeBook(payees, wording, tidy),
    };
  }

  /** The different texts of the bank, each with how often it was used. */
  private async texts(profileId: string): Promise<Text[]> {
    const groups = await this.prisma.transaction.groupBy({
      by: ['description', 'counterpartyIban', 'categoryId'],
      where: {
        profileId,
        externalId: { not: null },
        transferId: null,
        cashKey: null,
      },
      _count: { _all: true },
      _max: { date: true },
    });
    const texts = new Map<string, Text & { most: number }>();
    for (const g of groups) {
      const at = `${g.counterpartyIban ?? ''}|${g.description}`;
      const uses = g._count._all;
      const last = dayOf(g._max.date!);
      const text = texts.get(at);
      if (!text) {
        texts.set(at, {
          description: g.description,
          iban: g.counterpartyIban,
          payments: uses,
          category: g.categoryId,
          last,
          most: g.categoryId ? uses : 0,
        });
        continue;
      }
      text.payments += uses;
      if (last > text.last) text.last = last;
      if (g.categoryId && uses > text.most) {
        text.category = g.categoryId;
        text.most = uses;
      }
    }
    return [...texts.values()];
  }

  async findAll(profileId: string): Promise<PayeeList> {
    const { payees, texts, book } = await this.read(profileId);
    const uses = new Map<string, { payments: number; last: Day }>();
    const unnamed = new Map<string, PayeeList['unnamed'][number]>();
    for (const text of texts) {
      const { id, key, name } = book.shown(text);
      const known = id ? uses.get(id) : unnamed.get(key);
      if (known) {
        known.payments += text.payments;
        if (text.last > known.last) known.last = text.last;
      } else if (id) {
        uses.set(id, { payments: text.payments, last: text.last });
      } else {
        const { payments, last } = text;
        unnamed.set(key, { key, name, payments, last });
      }
    }
    return {
      tidy: book.tidy,
      payees: payees.map(({ category, ...p }) => ({
        ...p,
        categoryId: category?.id ?? null,
        payments: uses.get(p.id)?.payments ?? 0,
        last: uses.get(p.id)?.last ?? null,
      })),
      unnamed: [...unnamed.values()]
        .sort((a, b) => b.payments - a.payments || (a.last < b.last ? 1 : -1))
        .slice(0, UNNAMED),
    };
  }

  /** What naming the one a payment was with starts from. */
  async propose(transactionId: string, profileId: string) {
    const row = await this.prisma.transaction.findFirst({
      where: { id: transactionId, profileId },
      select: SOURCE_SELECT,
    });
    if (!row) throw new NotFoundException('Transaction not found');
    const { book, payees, texts } = await this.read(profileId);
    const source = sourceOf(row);
    if (source.own) {
      throw new BadRequestException(
        'This went to one of your own accounts, so it has no name',
      );
    }
    const known = book.named(source);
    if (known) {
      const { category, ...payee } = payees.find((p) => p.id === known.id)!;
      return {
        payee: { ...payee, categoryId: category?.id ?? null } as PayeeView,
        name: payee.name,
        words: payee.words,
        ibans: payee.ibans,
        description: row.description,
      };
    }
    // Probably more than what this one says: the same shop in another town
    const wider = suggestNames(
      texts,
      book,
      await this.turnedDown(profileId),
      Infinity,
    ).find((s) => isOf(s, source));
    const name = wider?.name ?? book.tidied(source);
    return {
      payee: null,
      name,
      words: wider?.words ?? once([plainText(name)]),
      ibans: source.iban && this.isOne(source.iban, texts) ? [source.iban] : [],
      description: row.description,
    };
  }

  /** The suggested names the user did not want. */
  private async turnedDown(profileId: string) {
    const rows = await this.prisma.dismissedSuggestion.findMany({
      where: { profileId, key: { startsWith: 'payee-new|' } },
      select: { key: true },
    });
    const keys = new Set(rows.map((r) => r.key));
    return (key: string) => keys.has(key);
  }

  /** A payment service has one account for many shops: no word is in all. */
  private isOne(iban: string, texts: Text[]): boolean {
    const lists = texts
      .filter((t) => t.iban === iban)
      .map((t) => plainText(t.description).split(' '));
    if (lists.length < 2) return true;
    const everywhere = (word: string) =>
      lists.every((words) => words.includes(word));
    const others = new Set(
      texts
        .filter((t) => t.iban && t.iban !== iban)
        .flatMap((t) => plainText(t.description).split(' ')),
    );
    // "Transferencia de" is in all, but in those of other accounts as well
    return lists[0].some(
      (w) => w.length > 2 && !others.has(w) && everywhere(w),
    );
  }

  /** Which payments these words and accounts would stand for. */
  async preview({ id, ...dto }: PreviewPayeeDto, profileId: string) {
    const { words, ibans } = recognised(dto);
    const { payees, texts } = await this.read(profileId);
    const others = payees.filter((p) => p.id !== id);
    const tried = '?';
    const book = new PayeeBook([
      ...others,
      { id: tried, name: '', words, ibans, category: null },
    ]);
    const found = texts
      .filter((t) => book.named(t)?.id === tried)
      .sort((a, b) => b.payments - a.payments);
    const open = await this.withoutCategory(book, tried, profileId);
    return {
      words,
      ibans,
      payments: found.reduce((n, t) => n + t.payments, 0),
      withoutCategory: open.length,
      texts: found
        .slice(0, TEXTS)
        .map(({ description, payments }) => ({ description, payments })),
      /** Another name that goes by the same already. */
      taken: this.taken(others, { words, ibans })?.name ?? null,
    };
  }

  private taken(
    payees: Named[],
    { words, ibans }: { words: string[]; ibans: string[] },
  ) {
    return payees.find(
      (p) =>
        p.words.some((w) => words.includes(w)) ||
        p.ibans.some((i) => ibans.includes(i)),
    );
  }

  /** Its payments that nobody gave a category yet. */
  private async withoutCategory(
    book: PayeeBook,
    id: string,
    profileId: string,
  ) {
    const open = await this.prisma.transaction.findMany({
      where: {
        profileId,
        categoryId: null,
        isTransfer: false,
        cashKey: null,
        splits: { none: {} },
      },
      select: { ...SOURCE_SELECT, id: true, amount: true },
    });
    return open
      .map((t) => ({ ...t, amount: t.amount.toNumber() }))
      .filter((t) => book.named(sourceOf(t))?.id === id);
  }

  /** With a name that is there already, this adds to what it goes by. */
  async create(dto: SavePayeeDto, profileId: string) {
    const payees = await this.given(profileId);
    const known = payees.find((p) => same(p.name, dto.name));
    const { words, ibans } = recognised(dto);
    if (known) {
      return this.save(
        known.id,
        {
          ...dto,
          name: known.name,
          words: [...known.words, ...words],
          ibans: [...known.ibans, ...ibans],
          categoryId: dto.categoryId ?? known.category?.id ?? null,
        },
        payees,
        profileId,
      );
    }
    return this.save(null, { ...dto, words, ibans }, payees, profileId);
  }

  async update(id: string, dto: SavePayeeDto, profileId: string) {
    const payees = await this.given(profileId);
    if (!payees.some((p) => p.id === id)) {
      throw new NotFoundException('This name no longer exists');
    }
    if (payees.some((p) => p.id !== id && same(p.name, dto.name))) {
      throw new ConflictException('There is another one with this name');
    }
    return this.save(id, dto, payees, profileId);
  }

  private async save(
    id: string | null,
    dto: SavePayeeDto,
    payees: Named[],
    profileId: string,
  ) {
    const { words, ibans } = recognised(dto);
    if (!words.length && !ibans.length) {
      throw new BadRequestException(
        'Say by which words or account its payments are recognised',
      );
    }
    if (
      this.taken(
        payees.filter((p) => p.id !== id),
        { words, ibans },
      )
    ) {
      throw new ConflictException(
        'Another name already goes by these words or this account',
      );
    }
    const categoryId = dto.categoryId ?? null;
    if (
      categoryId &&
      !(await this.prisma.category.findFirst({
        where: { id: categoryId, profileId },
        select: { id: true },
      }))
    ) {
      throw new BadRequestException('Category not found');
    }
    const data = {
      name: dto.name,
      words: JSON.stringify(words),
      ibans: JSON.stringify(ibans),
      categoryId,
    };
    const saved = id
      ? await this.prisma.payee.update({ where: { id }, data })
      : await this.prisma.payee.create({ data: { ...data, profileId } });
    return {
      payee: viewOf(saved),
      categorised:
        dto.categorise && categoryId
          ? await this.categorise(saved.id, categoryId, profileId)
          : null,
    };
  }

  /** The answer is what `POST /suggestions/undo` takes. */
  private async categorise(id: string, categoryId: string, profileId: string) {
    const book = await this.names(profileId);
    const ids = (await this.withoutCategory(book, id, profileId))
      .filter((t) => book.categoryFor(sourceOf(t), t.amount) === categoryId)
      .map((t) => t.id);
    for (let i = 0; i < ids.length; i += CHUNK) {
      await this.prisma.transaction.updateMany({
        where: {
          id: { in: ids.slice(i, i + CHUNK) },
          profileId,
          categoryId: null,
        },
        data: { categoryId },
      });
    }
    return { categoryId, transactionIds: ids };
  }

  /** Its payments show the bank's text again, and keep their categories. */
  async remove(id: string, profileId: string) {
    const { count } = await this.prisma.payee.deleteMany({
      where: { id, profileId },
    });
    if (!count) throw new NotFoundException('This name no longer exists');
    return { deleted: true };
  }

  /** What each of these transactions is called; other ids are left out. */
  async titles(ids: string[], profileId: string): Promise<Map<string, string>> {
    const wanted = once(ids);
    const titles = new Map<string, string>();
    if (!wanted.length) return titles;
    const book = await this.book(profileId);
    for (let i = 0; i < wanted.length; i += CHUNK) {
      const rows = await this.prisma.transaction.findMany({
        where: { profileId, id: { in: wanted.slice(i, i + CHUNK) } },
        select: { ...SOURCE_SELECT, id: true },
      });
      for (const row of rows) {
        titles.set(row.id, book.shown(sourceOf(row)).name);
      }
    }
    return titles;
  }

  /** Names that would put several texts of the bank together. */
  async suggestions(
    profileId: string,
    turnedDown: (key: string) => boolean,
  ): Promise<(NameSuggestion & { key: string })[]> {
    const { book, texts } = await this.read(profileId);
    return suggestNames(texts, book, turnedDown).map((s) => ({
      ...s,
      key: nameKey(s),
    }));
  }

  /** The transactions of one, whether or not it has a name, newest first. */
  async transactions(wanted: { id?: string; key?: string }, profileId: string) {
    const { book, payees } = await this.read(profileId);
    const isIt = (source: Source) => {
      const shown = book.shown(source);
      return wanted.id
        ? shown.id === wanted.id
        : !shown.id && shown.key !== '' && shown.key === wanted.key;
    };
    // Few of all the texts are its, so the rows are only read for those
    const texts = await this.prisma.transaction.groupBy({
      by: ['description', 'counterpartyIban'],
      where: { profileId, transferId: null, cashKey: null },
    });
    const descriptions = once(
      texts
        .filter(({ description, counterpartyIban: iban }) =>
          [true, false].some((byHand) => isIt({ description, iban, byHand })),
        )
        .map((t) => t.description),
    );
    const rows: PayeePayment[] = [];
    for (let i = 0; i < descriptions.length; i += CHUNK) {
      rows.push(
        ...(await this.prisma.transaction.findMany({
          where: {
            profileId,
            transferId: null,
            cashKey: null,
            description: { in: descriptions.slice(i, i + CHUNK) },
          },
          select: PAYMENT_SELECT,
        })),
      );
    }
    return {
      book,
      payee: payees.find((p) => p.id === wanted.id) ?? null,
      rows: rows
        .filter((r) => isIt(sourceOf(r)))
        .sort((a, b) => b.date.getTime() - a.date.getTime()),
    };
  }
}
