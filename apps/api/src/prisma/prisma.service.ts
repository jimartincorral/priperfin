import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '../generated/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import path from 'path';

/** How many answers `untilChanged` keeps at most. */
const KEPT = 100;

/** Counts what was rolled back, which SQLite's own counter does not show. */
class CountingAdapter extends PrismaBetterSqlite3 {
  rolledBack = 0;

  async connect() {
    const db = await super.connect();
    const start = db.startTransaction.bind(db);
    db.startTransaction = async (level) => {
      const tx = await start(level);
      const rollback = tx.rollback.bind(tx);
      tx.rollback = () => {
        this.rolledBack++;
        return rollback();
      };
      return tx;
    };
    return db;
  }
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly adapter: CountingAdapter;
  private kept = { version: '', answers: new Map<string, Promise<unknown>>() };

  constructor() {
    const rawUrl = process.env.DATABASE_URL || 'file:./dev.db';

    let dbPath = rawUrl.replace('file:', '');

    // Resolve relative paths based on CWD
    if (
      !dbPath.includes(':') &&
      !dbPath.startsWith('/') &&
      !dbPath.startsWith('\\')
    ) {
      dbPath = path.join(process.cwd(), dbPath);
    }

    const resolvedUrl = `file:${dbPath}`;

    // Prisma 7.x adapter API - pass URL to factory
    const adapter = new CountingAdapter({ url: resolvedUrl });
    super({ adapter });
    this.adapter = adapter;
  }

  /** Another one than before once anything in the database may have changed. */
  private async version(): Promise<string> {
    const [{ own, others }] = await this.$queryRaw<
      { own: bigint; others: bigint }[]
    >`SELECT total_changes() AS own, (SELECT data_version FROM pragma_data_version) AS others`;
    return `${own}|${others}|${this.adapter.rolledBack}`;
  }

  /**
   * What `work` came to the last time, unless anything was written to the
   * database since: then it is done again. So nothing has to say that an
   * answer no longer holds. `key` has to name all that it depends on besides
   * the database. The answer is shared: never change it.
   */
  async untilChanged<T>(key: string, work: () => Promise<T>): Promise<T> {
    // Before the work, so what changes meanwhile makes it be done again
    const version = await this.version();
    if (version !== this.kept.version) {
      this.kept = { version, answers: new Map() };
    }
    const { answers } = this.kept;
    let answer = answers.get(key) as Promise<T> | undefined;
    if (!answer) {
      if (answers.size >= KEPT) answers.clear();
      answer = work();
      answers.set(key, answer);
      answer.catch(() => answers.delete(key));
    }
    return answer;
  }

  private async validateSchema() {
    try {
      // Validate schema by querying a basic transaction field
      // This ensures the database schema is properly initialized
      await this.transaction.findFirst({
        select: { id: true },
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      if (
        errorMessage.includes('no such table') ||
        errorMessage.includes('no such column')
      ) {
        const logger = new (await import('@nestjs/common')).Logger(
          'PrismaService',
        );
        logger.error('Database schema validation failed!');
        logger.error(
          'The database schema is missing required tables or columns.',
        );
        logger.error(
          'This usually means the database was not properly migrated.',
        );
        logger.error('');
        logger.error(
          'To fix this, run: npx prisma db push --schema=prisma/schema.prisma',
        );
        logger.error('Or restart the add-on to trigger automatic schema sync.');

        throw new Error(
          'Database schema is out of sync. ' +
            'Please run: npx prisma db push --schema=prisma/schema.prisma',
        );
      }

      // Re-throw other errors
      throw error;
    }
  }

  async onModuleInit() {
    await this.$connect();
    try {
      await this.$executeRawUnsafe('PRAGMA journal_mode = WAL;');
      await this.$executeRawUnsafe('PRAGMA busy_timeout = 5000;');
      await this.$executeRawUnsafe('PRAGMA synchronous = NORMAL;');
      await this.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
    } catch {
      // Non-critical if pragma fails on non-sqlite drivers in tests
    }
    await this.validateSchema();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
