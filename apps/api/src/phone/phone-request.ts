import { IncomingMessage } from 'http';

/** A phone that passed the gate. */
export interface ConnectedPhone {
  id: string;
  profileId: string;
  profileName: string;
}

/**
 * Which requests came in through the phone entrance. Kept outside the request
 * so that nothing a caller sends can set or clear it.
 */
const phones = new WeakMap<IncomingMessage, ConnectedPhone>();

export function markFromPhone(req: IncomingMessage, phone: ConnectedPhone) {
  phones.set(req, phone);
}

/** The phone behind a request, or null when it came in any other way. */
export function getPhone(req: IncomingMessage): ConnectedPhone | null {
  return phones.get(req) ?? null;
}
