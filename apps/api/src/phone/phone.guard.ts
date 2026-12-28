import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { getPhone } from './phone-request';

const NOT_FROM_PHONE = 'notFromPhone';

/**
 * Closes a route to connected phones. It sits on the handler, not on a path:
 * Express matches paths loosely (case, trailing slash), a list of them would not.
 */
export const NotFromPhone = () => SetMetadata(NOT_FROM_PHONE, true);

/** Applied to every route; see PhoneAccessModule. */
@Injectable()
export class PhoneGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const closed = this.reflector.getAllAndOverride<boolean>(NOT_FROM_PHONE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (closed && getPhone(context.switchToHttp().getRequest())) {
      throw new ForbiddenException(
        'You cannot do this from a connected phone. Open PriPerFin on your computer instead.',
      );
    }
    return true;
  }
}
