import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { from, lastValueFrom, Observable } from 'rxjs';
import { PrismaService } from './prisma.service';

/**
 * For routes whose answers take long to work out and follow only from the
 * database and the date: keeps each one until something in the database
 * changes. The screens ask for them every time they open, and Home Assistant
 * every minute. An hour at most, because some say what is due or expired.
 *
 * It goes before the other interceptors, so that what they add is kept too.
 */
@Injectable()
export class UntilChangedInterceptor implements NestInterceptor {
  constructor(private prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { method, originalUrl, profile } = context
      .switchToHttp()
      .getRequest<Request & { profile?: { id: string } }>();
    if (method !== 'GET' || !profile) return next.handle();
    const hour = new Date().toISOString().slice(0, 13);
    return from(
      this.prisma.untilChanged(`${profile.id} ${hour} ${originalUrl}`, () =>
        lastValueFrom(next.handle()),
      ),
    );
  }
}
