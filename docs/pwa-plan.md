# Plan: PriPerFin on your phone

Status: step 0 is built and waiting to be tried on real phones: see
[phone-test.md](phone-test.md). Written against v1.37.0.

## Goal

Someone who has never opened a terminal can put PriPerFin on their phone in a few
minutes. It gets its own icon, opens full screen and uses the data they already
have. Android and iPhone; Home Assistant, desktop and Docker.

**What the user does**, the same in every version:

1. In PriPerFin: **Settings → Use on your phone → Set up**.
2. A Tailscale page opens. Sign in with Google, Apple or Microsoft and approve.
   Once only.
3. A QR code appears. Scan it with the phone's camera.
4. Add it to the home screen: an **Install** button on Android, two taps shown
   with pictures on iPhone.
5. Enter the PIN.

**What the user never sees:** certificates, domains, ports, routers, terminals,
HACS, or anything else to install on the computer or the phone.

**Not in this plan:** adding expenses offline, push notifications, a standalone
app without a server.

## How it works

Phones only install a web app from an HTTPS address, and PriPerFin is closed to
phones today. Tailscale publishes its connection software as a library, so it can
be **built into PriPerFin**. It gets an HTTPS address and a way in, with a free
account and no domain (a feature called Funnel).

```
Phone ── HTTPS ──> Tailscale relay ── still encrypted ──> PriPerFin
                   (can't read it)                        on your computer
```

The address can be reached from the internet, so PriPerFin adds its own gate:
**only phones that scanned the QR code get in**. Anyone else sees a page saying
the phone isn't connected. They get no login screen, no profile names and no way
to try PINs.

### Why not the others

| Option | Why it isn't the easy one |
| --- | --- |
| Cloudflare Tunnel | Needs a domain, and Cloudflare can read the traffic |
| Let's Encrypt | Needs a domain name and network setup, and only works at home |
| Tailscale's own app | One more app and sign-in on the computer and on every phone, always connected |
| Home Assistant integration | Needs HACS, a token copied by hand, an HTTPS address and two sign-ins |
| Plain address on the home network | Android won't install it, and the PIN would travel unencrypted |

People who already have their own HTTPS address can still use it. The app will
install from there too.

## Step 0: prove it on real phones

Before building the rest, a rough version tried on one Android phone and one
iPhone. It has the manifest and icons from step 1 and all of step 2 except the
warning before Tailscale's sign-in runs out and **Keep PriPerFin running**. It
answers what can't be checked any other way:

- How many Tailscale pages the user really sees, and whether they make sense to
  someone who doesn't know what Tailscale is.
- Whether an iPhone stays connected after adding to the home screen. The installed
  app doesn't share storage with Safari, so it needs its own code (see below).
- Whether Windows or macOS shows a firewall or network prompt.
- Whether the address stays the same after signing in to Tailscale again.
- Whether speed is fine. Tailscale limits it and doesn't say by how much.

**If it fails**, the fallback is Tailscale's own app on the computer and phone,
with PriPerFin doing as much of the setup as it can.

## Step 1: the installable app

### Web (`apps/web`)

- **Manifest and icons**, made from the desktop app's 1024 px icon.
- **Service worker**, small and written by hand. It keeps the program files and
  never anything from the API, so **it stores no financial data**. It doesn't
  register inside Ingress or the desktop window.
- **When the server can't be reached**, a plain message: "Your computer is off,
  asleep, or PriPerFin is closed", with a Retry button.
- **Bundled fonts.** Text and icons come from Google Fonts today. The icon font is
  cut down to the icons in use, with a test that fails if one is missing.
- **Screen edges:** room for the notch and the bottom bar.

### Server (`apps/api`)

- `app.controller.ts` serves only `/assets/*` and answers everything else with
  the main page. Add the manifest, service worker and icons.

### Safer login

A lost phone is already past the gate, and PINs have 4 to 6 digits with a limit of
only 5 tries a minute.

- The fifth wrong PIN in a row locks the profile for 1 minute, and each one after
  that doubles the wait, up to 1 hour. Trying every four-digit PIN then takes over
  a year.
- The login screen says when to try again, in English and Spanish.

## Step 2: "Use on your phone"

### Connection helper

- A small program (Go, using Tailscale's `tsnet` library) shipped inside all
  three versions and started by the server only while the feature is on.
- Checked: it compiles for Windows, macOS (Apple silicon) and both Home Assistant
  architectures, and adds 21 to 23 MB to each.
- It forwards to a **separate, phone-only entrance** on the server. Everything
  that comes in there is treated as a phone, whatever it claims to be. It can
  never pass as Home Assistant or the desktop app, and can't create the first
  profile or reset a PIN.
- Its Tailscale key is kept next to the database and left out of backups.

### Connecting a phone

- The QR code holds a random single-use code, valid for 10 minutes.
- The phone swaps it for its own key, kept in a protected cookie. The server
  stores only a fingerprint of it.
- On iPhone, a second single-use code goes into the installed app's start address,
  because the app can't read what Safari has. On Android this isn't needed.
- If that fails, the app asks for a short code shown on the computer.
- The profile that showed the QR code is already selected, so only the PIN is
  left.

### Settings screen

- One card with one button. Then the steps one at a time, never all at once.
- A list of connected phones with name, last use and **Remove**. Removing cuts it
  off at once, which is the answer to a lost phone.
- **Turn off** closes the address. The phones stay on the list and work again when
  it is turned back on.
- Tailscale asks for a new sign-in every 180 days by default. PriPerFin warns two
  weeks ahead, on the computer and on the phone, with a **Sign in again** button.
- All wording in English and Spanish, without technical terms.

### Per version

| Version | What's specific |
| --- | --- |
| **Home Assistant** | Best experience, because it is always on. No HACS, no Nabu Casa and no change to Ingress |
| **Desktop** | Works while the computer is awake. Turning the feature on also offers **Keep PriPerFin running** (tray icon, starts with the computer) |
| **Docker** | The same button. Also fix `docker-compose.yml`, which is stuck on image 1.28.0, so updating never gets anyone a newer version |

## Testing

| What | How |
| --- | --- |
| The gate: no request without a phone key gets anything but the "not connected" page | Jest, over **every** route, so a new one can't be forgotten |
| Codes: single use, expiry, removal | Jest |
| Login lock | Jest |
| Settings steps, icon list, wording | Vitest |
| Install, offline message, nothing from the API stored | Playwright in Chromium |
| The whole journey | **By hand on real phones, by someone non-technical**, without help |

**Done when** that person finishes on their own in under five minutes, on Android
and on iPhone.

## Risks

- **Depends on Tailscale.** The free plan is for personal use, and Funnel is
  labelled beta. If either changes, phone access stops until there is another way.
  PriPerFin on the computer is not affected.
- **On the public internet.** The gate is the main protection, so it is small,
  comes before everything else and is tested on every route. The address itself
  isn't secret: certificate names are published.
- **Computer off, phone off.** This can't be solved for the desktop version. Only
  Home Assistant or another always-on machine avoids it.
- **Tailscale's own logs.** The library normally sends Tailscale technical logs
  about the connection, not its contents. PriPerFin switches that off, which also
  means Tailscale can't help with a problem.
- **Keeping it current.** The helper faces the internet, so Tailscale's security
  fixes need a prompt PriPerFin release. Automate the update notice.
- **Bank connections.** The bank must return to the exact address registered with
  Enable Banking, so connect banks on the computer, as today.

## Order and releases

Step 0 decides whether to go on. Steps 1 and 2 go out together as one release:
without the button, the app part is no use to the people this is for.

## What this is based on

- **PriPerFin:** its code.
- **Tailscale library:** the source of v1.106.8, for the sign-in link, the approval
  link and encryption ending inside PriPerFin. The helper signs in against
  Tailscale's own test server, but has **never connected to the real one**: that
  needs an account.
- **Not tried yet:** installing on any phone.

Sources:
[Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel) ·
[tsnet](https://pkg.go.dev/tailscale.com/tsnet) ·
[Tailscale pricing](https://tailscale.com/pricing/) ·
[Tailscale key expiry](https://tailscale.com/docs/features/access-control/key-expiry) ·
[Making PWAs installable (MDN)](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_Installable) ·
[Home screen apps don't share storage with Safari (WebKit)](https://bugs.webkit.org/show_bug.cgi?id=181849) ·
[Cloudflare quick tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) ·
[Let's Encrypt with DuckDNS](https://github.com/jgillula/duckdns-and-letsencrypt)
