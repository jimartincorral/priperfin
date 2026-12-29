import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { from, Observable, switchMap } from 'rxjs';
import { PayeesService } from './payees.service';

interface Titled {
  id: string;
  description: string;
  title?: string;
}

const isPlain = (value: object) =>
  Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype;

/** Everything in an answer that has an id and a text: it may be a payment. */
function described(value: unknown, found: Titled[] = []): Titled[] {
  if (!value || typeof value !== 'object' || !isPlain(value)) return found;
  const { id, description } = value as Partial<Titled>;
  if (typeof id === 'string' && typeof description === 'string') {
    found.push(value as Titled);
  }
  for (const inner of Object.values(value)) described(inner, found);
  return found;
}

/**
 * Gives each payment in an answer the name it is shown by, as `title`, next
 * to the bank's text. The services behind these routes do not need to know
 * about names. Lists of all transactions do it themselves: they have what it
 * takes at hand.
 */
@Injectable()
export class PayeeTitlesInterceptor implements NestInterceptor {
  constructor(private payees: PayeesService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { profile } = context
      .switchToHttp()
      .getRequest<{ profile?: { id: string } }>();
    return next.handle().pipe(
      switchMap((answer: unknown) => {
        const found = profile ? described(answer) : [];
        return found.length
          ? from(
              this.payees
                .titles(
                  found.map((f) => f.id),
                  profile!.id,
                )
                .then((titles) => {
                  for (const one of found) {
                    const title = titles.get(one.id);
                    if (title !== undefined) one.title = title;
                  }
                  return answer;
                }),
            )
          : from([answer]);
      }),
    );
  }
}
