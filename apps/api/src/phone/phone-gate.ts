import { randomBytes } from 'crypto';
import { IncomingMessage, RequestListener, ServerResponse } from 'http';
import { Logger } from '@nestjs/common';
import { PhoneDevicesService } from './phone-devices.service';
import { isSecret, PhonePairing } from './phone-pairing';
import {
  connectPage,
  installPage,
  pageLanguage,
  PUBLIC_FILES,
  webManifest,
} from './phone-pages';
import { ConnectedPhone, markFromPhone } from './phone-request';

/** `__Host-`: only over HTTPS, for this address alone, and never from a script. */
export const PHONE_COOKIE = '__Host-priperfin-phone';
/** The longest browsers allow. Renewed whenever PriPerFin is opened. */
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
const MAX_BODY_BYTES = 1024;

/**
 * Headers the rest of the server believes, or might one day: Home Assistant
 * and the desktop app send them, a phone has no business doing so.
 */
const NOT_A_PHONES_TO_SEND =
  /^(x-ingress-path|x-hass-.*|x-hassio-.*|x-remote-.*|x-priperfin-.*|x-forwarded-.*|x-real-ip|forwarded)$/;

type PairingAnswer = { key: string; next: string } | { reason: string };

/**
 * The door for everything that comes in from the internet. It lets a request
 * through to the app only from a connected phone, and marks it as a phone's.
 * Anyone else gets the page to connect one, and nothing about the app.
 */
export class PhoneGate {
  private readonly logger = new Logger(PhoneGate.name);

  constructor(
    private readonly devices: PhoneDevicesService,
    private readonly pairing: PhonePairing,
    private readonly app: RequestListener,
  ) {}

  readonly handle: RequestListener = (req, res) => {
    this.route(req, res).catch((error: unknown) => {
      this.logger.error(`Could not answer a phone: ${String(error)}`);
      if (res.headersSent) res.destroy();
      else json(res, 500, { message: 'Internal server error' });
    });
  };

  private async route(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');

    for (const name of Object.keys(req.headers)) {
      if (NOT_A_PHONES_TO_SEND.test(name)) delete req.headers[name];
    }
    if (!fromOwnPages(req)) {
      return json(res, 403, { message: 'Forbidden' });
    }
    delete req.headers.origin; // checked; the app would only echo it for CORS

    // The key stays here: past this point it could end up in a log.
    const key = readCookie(req.headers.cookie);
    delete req.headers.cookie;
    const phone = key ? await this.devices.validate(key) : null;

    const url = parseUrl(req.url);
    if (!url) return json(res, 400, { message: 'Bad Request' });
    const reading = req.method === 'GET' || req.method === 'HEAD';

    if (url.pathname === '/phone/pair' && req.method === 'POST') {
      return this.pair(req, res, phone);
    }
    if (url.pathname.startsWith('/phone/') && reading) {
      return this.page(req, res, url, phone);
    }
    if (reading && PUBLIC_FILES.has(url.pathname)) {
      // Exactly the file that was checked: the address as sent may hold "../".
      req.url = url.pathname;
      return this.app(req, res);
    }
    if (!phone) return this.refuse(req, res, url);

    markFromPhone(req, phone);
    if (reading && wantsPage(req)) setCookie(res, key as string);
    return this.app(req, res);
  }

  private async page(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
    phone: ConnectedPhone | null,
  ) {
    switch (url.pathname) {
      case '/phone/manifest.webmanifest': {
        // Fetched without cookies, so an iPhone's own code comes in the address.
        const code = url.searchParams.get('i');
        res.setHeader('Content-Type', 'application/manifest+json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          JSON.stringify(
            webManifest(isSecret(code) ? `/phone/start?c=${code}` : '/'),
          ),
        );
        return;
      }
      case '/phone/connect':
        // Also with a phone that is connected: it may be changing profile.
        return this.connect(req, res, 200);
      case '/phone/start':
        // Where an app installed on an iPhone opens every time.
        return phone ? redirect(res, '/') : this.connect(req, res, 200);
      case '/phone/install': {
        if (!phone) return this.connect(req, res, 403);
        const code = url.searchParams.get('i');
        if (!isSecret(code) && mayBeApple(req)) {
          const fresh = await this.devices.createInstallCode(phone.id);
          return redirect(res, `/phone/install?i=${fresh}`);
        }
        const nonce = startPage(res, 200);
        res.end(
          installPage(
            pageLanguage(req.headers['accept-language']),
            nonce,
            isSecret(code)
              ? `/phone/manifest.webmanifest?i=${code}`
              : undefined,
          ),
        );
        return;
      }
      default:
        return phone ? redirect(res, '/') : this.connect(req, res, 403);
    }
  }

  private connect(req: IncomingMessage, res: ServerResponse, status: number) {
    const nonce = startPage(res, status);
    res.end(connectPage(pageLanguage(req.headers['accept-language']), nonce));
  }

  private refuse(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (wantsPage(req) && !/^\/api(\/|$)/i.test(url.pathname)) {
      return this.connect(req, res, 403);
    }
    // Not 401: the web app would take that for an expired PIN session.
    res.setHeader('X-PriPerFin-Phone', 'not-connected');
    json(res, 403, { message: 'This phone is not connected to PriPerFin' });
  }

  private async pair(
    req: IncomingMessage,
    res: ServerResponse,
    phone: ConnectedPhone | null,
  ) {
    const body = await readJson(req);
    if (!body) return json(res, 400, { reason: 'invalid' });
    const answer = await this.redeem(body, phoneName(req), phone);
    if ('reason' in answer) return json(res, 403, answer);
    setCookie(res, answer.key);
    json(res, 200, { next: answer.next });
  }

  private async redeem(
    body: Record<string, unknown>,
    name: string,
    phone: ConnectedPhone | null,
  ): Promise<PairingAnswer> {
    if (typeof body.install === 'string') {
      const key = await this.devices.takeOver(body.install);
      return key ? { key, next: '/' } : { reason: 'invalid' };
    }
    const profileId =
      typeof body.code === 'string'
        ? this.pairing.takeCode(body.code)
        : typeof body.short === 'string'
          ? this.pairing.takeShortCode(body.short)
          : null;
    if (profileId === 'too-many') return { reason: 'too-many' };
    if (!profileId) return { reason: 'invalid' };
    const key = await this.devices.connect(profileId, name, phone ?? undefined);
    return { key, next: '/phone/install' };
  }
}

function parseUrl(url = '/'): URL | null {
  try {
    // A path that starts with // would otherwise be read as another host.
    return new URL(`http://phone${url.startsWith('/') ? url : `/${url}`}`);
  } catch {
    return null;
  }
}

/** Refuses what a page on another site sends in the phone's name. */
function fromOwnPages(req: IncomingMessage): boolean {
  const { origin, host } = req.headers;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false; // "null", from a sandboxed page
  }
}

function readCookie(header?: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [name, value] = part.trim().split('=', 2);
    if (name === PHONE_COOKIE) return value ?? null;
  }
  return null;
}

function setCookie(res: ServerResponse, key: string) {
  res.setHeader(
    'Set-Cookie',
    `${PHONE_COOKIE}=${key}; Path=/; Max-Age=${COOKIE_MAX_AGE_S}; Secure; HttpOnly; SameSite=Lax`,
  );
}

const wantsPage = (req: IncomingMessage) =>
  (req.headers.accept ?? '').includes('text/html');

/** An iPad says it is a Mac; the page itself can tell them apart. */
const mayBeApple = (req: IncomingMessage) =>
  /iPhone|iPad|iPod|Macintosh/.test(req.headers['user-agent'] ?? '');

/** For the list in Settings; '' when there is nothing useful to say. */
function phoneName(req: IncomingMessage): string {
  const agent = req.headers['user-agent'] ?? '';
  if (/iPhone|iPod/.test(agent)) return 'iPhone';
  if (/iPad|Macintosh/.test(agent)) return 'iPad';
  if (/Android/.test(agent)) return 'Android';
  return '';
}

/** Headers for one of our own pages; returns the nonce its script needs. */
function startPage(res: ServerResponse, status: number): string {
  const nonce = randomBytes(16).toString('base64');
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  );
  return nonce;
}

function redirect(res: ServerResponse, to: string) {
  res.statusCode = 302;
  res.setHeader('Location', to);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end();
}

function json(res: ServerResponse, status: number, body: object) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

/** The body as an object, or null when it is anything else. */
async function readJson(
  req: IncomingMessage,
): Promise<Record<string, unknown> | null> {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    return null;
  }
  let text = '';
  for await (const chunk of req) {
    text += String(chunk);
    if (text.length > MAX_BODY_BYTES) return null;
  }
  try {
    const body: unknown = JSON.parse(text);
    return body !== null && typeof body === 'object'
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
