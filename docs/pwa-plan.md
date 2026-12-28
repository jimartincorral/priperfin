# Plan: PriPerFin as an installable phone app (PWA)

Status: proposal, nothing built yet. Written against v1.37.0.

## Goal

Open PriPerFin on a phone from its own icon, full screen, against the server you
already run: Home Assistant add-on, Docker or desktop app. Android and iPhone.
No app store, no second copy of the data.

**Not in this plan:** entering expenses offline, syncing between servers, push
notifications, a standalone app without a server.

## The two problems to solve

1. **HTTPS.** Phones only install a PWA from an HTTPS address. PriPerFin serves
   plain HTTP.
2. **Reach.** Every version is closed to phones today, on purpose:

| Version | Who can reach it today |
| --- | --- |
| Add-on | Home Assistant Ingress only. Ingress needs a live Home Assistant browser session, so it can't back an installed app |
| Docker | The same computer (`127.0.0.1:3000`) |
| Desktop | The same computer, on a port that changes at each launch |

PriPerFin will **not** handle certificates itself. It keeps serving HTTP, and
something in front adds HTTPS: Home Assistant for the add-on, a tunnel or proxy
for Docker and desktop. The app then works with any of them, and there is no
certificate code to maintain.

## HTTPS for Docker and desktop

Cloudflare Tunnel and Let's Encrypt both work. They solve different halves of the
problem: Let's Encrypt only issues the certificate, while a tunnel also provides
the way in.

| | Tailscale | Cloudflare Tunnel | Let's Encrypt + own proxy |
| --- | --- | --- | --- |
| Who can open the address | Only your own devices | Anyone on the internet, so a sign-in in front is required | Devices on your home network |
| On the phone | Tailscale app, connected | Nothing | Nothing |
| Works away from home | Yes | Yes | No, unless you open a router port |
| You need | Free account | Free account **and a domain on Cloudflare** | A domain; a free DuckDNS name works |
| Who can read the traffic | Nobody in between | Cloudflare, which decrypts it on its servers | Nobody in between |
| Opens a port at home | No | No | Yes, on the home network |
| Setup | Short | Medium | Longest |

- **Recommended: Tailscale.** The address is private and no third party can read
  the data. Its certificates come from Let's Encrypt.
- **Cloudflare Tunnel** if you have a domain and don't want an app on each phone.
  It must have **Cloudflare Access** in front, which asks for a sign-in before
  PriPerFin is reached. Its free "quick tunnels" are no use here: the address is
  random and meant for testing, and an installed app needs one that stays.
- **Let's Encrypt** if nothing may leave your home. The certificate is obtained
  through DNS, so no router port is opened. Some routers refuse public names that
  point to a home address, and need an exception.

Docker gets all three as optional compose profiles, off by default. Desktop gets
Tailscale and Cloudflare, which are installed on the computer and pointed at
PriPerFin's port. Let's Encrypt on desktop would need certificate code inside the
app, so it is left out.

## Phase 1: installable app, safer login, Docker

### Safer login

This comes first, because it must exist before anything is exposed. PINs have 4
to 6 digits, and the only limit is 5 attempts a minute per address. That allows
all 10,000 four-digit PINs in about 33 hours. Behind a tunnel, every visitor also
shares one address.

- Count wrong PINs **per profile**. The fifth in a row locks it for 1 minute, and
  each one after that doubles the wait, up to 1 hour. Trying every four-digit PIN
  then takes over a year.
- Two new `Profile` columns, `failedPins` and `lockedUntil`, so a restart doesn't
  clear the count. Both have safe defaults for `prisma db push`.
- A correct PIN or a PIN reset clears it. Devices already signed in are not
  affected.
- The login screen says when to try again, in English and Spanish
  (`server-errors.ts`).
- Accepted trade-off: someone who can reach the login screen can keep a profile
  locked, for up to an hour at a time. The sign-in in front limits who that is.

### App files (`apps/web`)

- **Manifest and icons.** Relative `start_url` and `scope`, so one file works
  both at `/` and under Home Assistant. Icons at 192, 512, maskable and Apple
  sizes, made from the desktop app's 1024 px icon.
- **Manifest link** with `crossorigin="use-credentials"`. Without it, Cloudflare
  Access answers with its login page instead of the manifest.
- **Service worker**, small and written by hand:
  - keeps the program files (scripts, styles, fonts, icons), never anything from
    the API, so **no financial data is stored by it**;
  - fetches the main page from the network first, so updates arrive and an
    expired Cloudflare sign-in can show its page;
  - without a connection, shows "can't reach the server" and a Retry button.
- It registers only on HTTPS, and never inside Ingress or the desktop window.
- **Bundled fonts.** Text and icons come from Google Fonts today. They move into
  the app, with the icon font cut down to the icons in use, and a test that fails
  when a used icon is missing.
- **Screen edges:** `viewport-fit=cover`, and room for the notch at the top.

### Server (`apps/api`)

- `app.controller.ts` serves only `/assets/*` and answers everything else with
  the main page. Add the manifest, service worker and icons, with the right
  content types, and no long caching for the service worker and main page.

### Docker

- Compose profiles `tailscale`, `cloudflare` and `letsencrypt`, each with its
  settings in `.env`. The port stays on `127.0.0.1`.
- `docker-compose.yml` still defaults to image **1.28.0**, so
  `docker compose pull` never updates anyone. Set it to the current version, and
  have CI check it against `config.yaml`.
- README: "Use it on your phone", with one short guide per option. Each starts
  with creating your profile, because until one exists anyone who reaches the
  server can create it.

**Done when** the app installs on an Android phone and an iPhone through
Tailscale, opens full screen, survives a server update and shows the offline
screen in flight mode.

## Phase 2: Home Assistant

The PriPerFin integration serves the app on Home Assistant's own address:

```
Phone ── HTTPS ──> Home Assistant ──> PriPerFin integration ──> add-on
                   /api/priperfin/app/
```

You sign in to Home Assistant once, then enter your PIN. If Home Assistant already
has an HTTPS address (Nabu Casa or your own), there is nothing else to set up.
Without one, the app can't be installed.

### Integration (`custom_components/priperfin`)

- **Program files:** `/api/priperfin/app/…`, no sign-in. They are the same files
  that are public on GitHub.
- **Data:** `/api/priperfin/app/api/…`, requires a Home Assistant sign-in. It
  forwards the request and streams the answer, as Home Assistant's own Ingress
  does.
- **Off by default.** It is an option on the PriPerFin entry. Only one entry can
  have it on, since each profile has an entry but they share a server.
- The address starts with `/api/` for a reason: Home Assistant's own service
  worker stores most pages it sees, but skips `/api/`.

### Server

- `ingress-security.middleware.ts` refuses everything from Home Assistant except
  `/api/ha/*`. Allow the rest only when **both** hold:
  - the request carries a valid API token, added by the integration;
  - a new setting, "Allow the phone app through Home Assistant", is on.
- The token only lets the request reach PriPerFin. The PIN is still required, so
  existing tokens don't become a way to read more data.
- The Home Assistant user is passed on, so their profile is already selected at
  login, as in Ingress.

### Web

- Sign in through Home Assistant's own login page (OAuth with PKCE). PriPerFin
  never sees that password.
- Renew the Home Assistant access *before* it runs out (30 minutes). Home
  Assistant counts an expired one as a failed login, and can ban the phone's
  address if IP banning is on.
- `router-paths.ts` and `client.ts` each recognise the Ingress path on their own.
  Replace both with one function that also knows the new path.

This also works for a Docker server that Home Assistant can reach, as an
alternative to a tunnel.

**Done when** it installs and works through Nabu Casa and a home HTTPS address,
stays signed in after a day unused, and turning the option off closes it.

## Phase 3: desktop app

- **File → Use on Your Phone…**, off by default. It explains the Tailscale and
  Cloudflare steps and shows the port to point them at.
- When on, the server uses one fixed port, because an installed app is tied to
  its address. If the port is taken, it says so instead of choosing another.
- It keeps listening on `127.0.0.1` only: no firewall prompt, nothing open on the
  network.
- The phone only works while the computer is awake and PriPerFin is open. On
  Windows, closing the window quits it, so add **Keep running in the background**
  with a tray icon.
- Side effect to know about: with a fixed port the desktop window stays signed in
  between launches, for up to 7 days.

**Done when** the checks in `apps/desktop/TESTING.md`, extended for this, pass on
Windows and macOS.

## Testing

| What | How |
| --- | --- |
| Login lock, middleware, file serving | Jest |
| Path handling, token renewal, icon list | Vitest |
| Integration: sign-in required, streaming, option off | pytest |
| Manifest, service worker, offline screen, nothing from the API stored | Playwright in Chromium |
| Installing, iPhone behaviour, tunnels, Nabu Casa | **By hand on real phones**; it can't be automated here |

## Risks

- **iPhone.** Signing in to Home Assistant leaves the app and comes back, which
  iOS handles differently from Android. Test it at the start of phase 2, before
  building the rest.
- **Bank connections.** The bank must return to the exact registered address, so
  a new HTTPS address has to be registered with Enable Banking. On iPhone the bank
  may return to Safari instead of the app. **Paste Callback** covers that.
- **Lost phone.** A signed-in phone stays in for up to 7 days. Changing the PIN
  signs out every device.
- **Shared address.** Custom cards and other scripts on the Home Assistant address
  could read PriPerFin's sign-in. That is already so with Ingress.

## Order and releases

Each phase is its own release and is useful alone. Phase 2 needs phase 1. Phase 3
needs phase 1 but not phase 2.

## Decisions for you

1. **HTTPS options.** Ship all three for Docker, or start with Tailscale and
   Cloudflare? *Suggestion: start with two, and add Let's Encrypt if someone
   asks. It is the most work to support.*
2. **Order.** Docker first, or Home Assistant right after the shared work?
   *Suggestion: as written. Docker needs the least, so it proves the app on real
   phones soonest.*

## What this is based on

Checked in the code: everything said about PriPerFin itself.

Checked in Home Assistant 2026.12.3 and its frontend 20261223.0: the service
worker skipping `/api/`, failed-login counting, 30-minute access, same-address
sign-in without extra registration, and how Ingress forwards requests.

Not tried yet: installing on any phone, and any of the tunnels.

Sources:
[Making PWAs installable (MDN)](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_Installable) ·
[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) ·
[Tailscale HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) ·
[Tailscale pricing](https://tailscale.com/pricing/) ·
[Cloudflare Tunnel: get started](https://developers.cloudflare.com/tunnel/get-started/) ·
[Cloudflare quick tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) ·
[Cloudflare Access and manifests (Chatwoot issue)](https://www.github.com/chatwoot/chatwoot/issues/9281) ·
[Let's Encrypt with DuckDNS, no open ports](https://github.com/jgillula/duckdns-and-letsencrypt)
