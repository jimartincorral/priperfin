/**
 * The few pages a phone sees before PriPerFin itself: connecting, and adding it
 * to the home screen. They stand alone, because a phone that is not connected
 * gets none of the app's files.
 */

export const APP_NAME = 'PriPerFin';

/** Files a phone may load before it is connected: they say nothing about anyone. */
export const PUBLIC_FILES = new Set([
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
]);

/** What makes PriPerFin installable. Only phones get a link to it. */
export function webManifest(startUrl = '/') {
  return {
    id: '/',
    name: APP_NAME,
    short_name: APP_NAME,
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    background_color: '#f8f9ff',
    theme_color: '#006493',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

/** For the head of every page a phone may add to its home screen. */
export const installTags = (manifest = '/manifest.webmanifest') => `
  <link rel="manifest" href="${manifest}">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
  <link rel="icon" type="image/png" href="/icons/icon-192.png">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="${APP_NAME}">`;

const TEXT = {
  en: {
    connecting: 'Connecting…',
    connectTitle: 'Connect this phone',
    connectHow:
      'On your computer, open PriPerFin, go to Settings and choose “Use on your phone”. Then scan the QR code with this phone’s camera, or type the code shown next to it.',
    codeLabel: 'Code',
    connect: 'Connect',
    invalid:
      'That code doesn’t work. It may have been used already or be more than 10 minutes old. Get a new one on your computer.',
    tooMany:
      'Too many wrong codes. Scan the QR code instead, or wait 10 minutes.',
    unreachable:
      'PriPerFin isn’t answering. Check that your computer is on and PriPerFin is open, then try again.',
    almostTitle: 'One last thing',
    almostHow:
      'This phone needs connecting once more. On your computer, open PriPerFin, go to Settings and choose “Use on your phone”. Then type the code shown there.',
    installTitle: 'Phone connected',
    installHow:
      'Add PriPerFin to your home screen to use it like any other app.',
    install: 'Install',
    iosShare: 'Tap the Share button',
    iosShareHint: 'Can’t see it? Tap ••• first.',
    iosAdd: 'Choose “Add to Home Screen”, then “Add”',
    iosOpen: 'Open PriPerFin from your home screen',
    otherMenu: 'Open your browser’s menu (⋮)',
    otherAdd: 'Choose “Add to Home screen” or “Install app”',
    otherOpen: 'Open PriPerFin from your home screen',
    installed: 'Done. Open PriPerFin from your home screen.',
    skip: 'Use it in the browser instead',
  },
  es: {
    connecting: 'Conectando…',
    connectTitle: 'Conecta este móvil',
    connectHow:
      'En el ordenador, abre PriPerFin, ve a Configuración y elige «Usar en el móvil». Después escanea el código QR con la cámara de este móvil o escribe el código que aparece al lado.',
    codeLabel: 'Código',
    connect: 'Conectar',
    invalid:
      'Ese código no funciona. Puede que ya se haya usado o que tenga más de 10 minutos. Pide uno nuevo en el ordenador.',
    tooMany:
      'Demasiados códigos incorrectos. Escanea el código QR o espera 10 minutos.',
    unreachable:
      'PriPerFin no responde. Comprueba que el ordenador está encendido y PriPerFin abierto, y vuelve a intentarlo.',
    almostTitle: 'Solo falta un paso',
    almostHow:
      'Hay que conectar este móvil una vez más. En el ordenador, abre PriPerFin, ve a Configuración y elige «Usar en el móvil». Después escribe aquí el código que aparece.',
    installTitle: 'Móvil conectado',
    installHow:
      'Añade PriPerFin a la pantalla de inicio para usarlo como cualquier otra app.',
    install: 'Instalar',
    iosShare: 'Toca el botón Compartir',
    iosShareHint: '¿No lo ves? Toca antes •••.',
    iosAdd: 'Elige «Añadir a pantalla de inicio» y después «Añadir»',
    iosOpen: 'Abre PriPerFin desde la pantalla de inicio',
    otherMenu: 'Abre el menú del navegador (⋮)',
    otherAdd: 'Elige «Añadir a pantalla de inicio» o «Instalar aplicación»',
    otherOpen: 'Abre PriPerFin desde la pantalla de inicio',
    installed: 'Listo. Abre PriPerFin desde la pantalla de inicio.',
    skip: 'Usarlo en el navegador',
  },
};

export type PageLanguage = keyof typeof TEXT;

/** English unless the phone prefers Spanish. */
export function pageLanguage(acceptLanguage?: string): PageLanguage {
  for (const part of (acceptLanguage ?? '').toLowerCase().split(',')) {
    const language = part.trim().slice(0, 2);
    if (language === 'es' || language === 'en') return language;
  }
  return 'en';
}

const SHARE_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>';

const STYLE = `
  :root { color-scheme: light dark; --bg: #f8f9ff; --fg: #191c20; --soft: #42474e; --main: #006493; --on: #fff; --line: #c2c7cf; --bad: #ba1a1a; }
  @media (prefers-color-scheme: dark) { :root { --bg: #191c20; --fg: #e1e2e6; --soft: #c2c7cf; --main: #9ecaff; --on: #003258; --line: #42474e; --bad: #ffb4ab; } }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 24px; background: var(--bg); color: var(--fg); font: 17px/1.5 system-ui, -apple-system, Roboto, sans-serif; }
  main { width: 100%; max-width: 380px; text-align: center; }
  .icon { width: 76px; height: 76px; }
  h1 { font-size: 1.5rem; line-height: 1.25; margin: 16px 0 8px; }
  p { margin: 0 0 20px; color: var(--soft); }
  .bad { margin: 12px 0 0; color: var(--bad); }
  label { display: block; text-align: left; font-size: .85rem; color: var(--soft); margin-bottom: 4px; }
  input { width: 100%; padding: 14px; font: inherit; font-size: 1.4rem; letter-spacing: .12em; text-align: center; text-transform: uppercase; color: inherit; background: transparent; border: 1px solid var(--line); border-radius: 12px; }
  button { width: 100%; margin-top: 14px; padding: 15px; font: inherit; font-weight: 600; color: var(--on); background: var(--main); border: 0; border-radius: 14px; }
  button:disabled { opacity: .5; }
  ol { list-style: none; counter-reset: step; margin: 0 0 8px; padding: 0; text-align: left; }
  li { counter-increment: step; display: flex; gap: 14px; padding: 14px 0; border-top: 1px solid var(--line); }
  li:first-child { border-top: 0; }
  li::before { content: counter(step); flex: none; width: 28px; height: 28px; line-height: 28px; text-align: center; border-radius: 50%; font-weight: 600; font-size: .9rem; color: var(--on); background: var(--main); }
  li svg { vertical-align: -4px; margin-left: 4px; }
  small { display: block; color: var(--soft); }
  .skip { display: inline-block; margin-top: 24px; color: var(--main); }`;

function page(
  language: PageLanguage,
  nonce: string,
  head: string,
  body: string,
  script: string,
) {
  return `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${APP_NAME}</title>${head}
  <style nonce="${nonce}">${STYLE}
  </style>
</head>
<body>
  <main>
    <img class="icon" src="/icons/icon-192.png" alt="">
    ${body}
  </main>
  <script nonce="${nonce}">${script}
  </script>
</body>
</html>`;
}

/**
 * Connects by itself when the address carries a code (after the QR code, or as
 * the start of an app installed on an iPhone), and asks for one otherwise.
 */
export function connectPage(language: PageLanguage, nonce: string) {
  const t = TEXT[language];
  // This page may itself be added to the home screen, or be what an installed
  // app opens on, so it carries the same tags as the app.
  return page(
    language,
    nonce,
    installTags(),
    `<div id="busy" hidden><h1>${t.connecting}</h1></div>
    <form id="form" hidden>
      <h1 id="title">${t.connectTitle}</h1>
      <p id="how">${t.connectHow}</p>
      <label for="code">${t.codeLabel}</label>
      <input id="code" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="12" placeholder="ABCD-EFGH">
      <p id="problem" class="bad" role="alert" hidden></p>
      <button id="send">${t.connect}</button>
    </form>`,
    `
    const text = ${JSON.stringify({
      invalid: t.invalid,
      'too-many': t.tooMany,
      unreachable: t.unreachable,
      almostTitle: t.almostTitle,
      almostHow: t.almostHow,
    })};
    const el = id => document.getElementById(id);
    const show = busy => { el('busy').hidden = !busy; el('form').hidden = busy; };
    async function connect(body, problem) {
      show(true);
      let reason = 'unreachable';
      try {
        const answer = await fetch('/phone/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const said = await answer.json();
        if (answer.ok) { location.replace(said.next); return; }
        reason = said.reason || reason;
      } catch (e) {}
      problem(reason);
      show(false);
    }
    const complain = reason => {
      el('problem').textContent = text[reason] || text.unreachable;
      el('problem').hidden = false;
    };
    el('form').addEventListener('submit', event => {
      event.preventDefault();
      if (el('code').value.trim()) connect({ short: el('code').value }, complain);
    });
    const code = location.hash.slice(1);
    const install = location.pathname === '/phone/start' ? new URLSearchParams(location.search).get('c') : null;
    if (code) {
      // Used up in a moment; no reason to leave it in the history.
      history.replaceState(null, '', location.pathname);
      connect({ code }, complain);
    } else if (install) {
      connect({ install }, reason => {
        if (reason !== 'invalid') return complain(reason);
        el('title').textContent = text.almostTitle;
        el('how').textContent = text.almostHow;
      });
    } else show(false);`,
  );
}

/** Shown once connected: how to put PriPerFin on the home screen. */
export function installPage(
  language: PageLanguage,
  nonce: string,
  manifest?: string,
) {
  const t = TEXT[language];
  return page(
    language,
    nonce,
    installTags(manifest),
    `<h1>${t.installTitle}</h1>
    <p id="how">${t.installHow}</p>
    <ol id="ios" hidden>
      <li><div>${t.iosShare} ${SHARE_ICON}<small>${t.iosShareHint}</small></div></li>
      <li><div>${t.iosAdd}</div></li>
      <li><div>${t.iosOpen}</div></li>
    </ol>
    <button id="install" hidden>${t.install}</button>
    <ol id="other" hidden>
      <li><div>${t.otherMenu}</div></li>
      <li><div>${t.otherAdd}</div></li>
      <li><div>${t.otherOpen}</div></li>
    </ol>
    <a class="skip" id="skip" href="/">${t.skip}</a>`,
    `
    const el = id => document.getElementById(id);
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) location.replace('/');
    else if (ios) el('ios').hidden = false;
    else {
      // The browser offers this when it is ready, or never.
      const byHand = setTimeout(() => { el('other').hidden = false; }, 4000);
      addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        clearTimeout(byHand);
        el('other').hidden = true;
        el('install').hidden = false;
        el('install').onclick = () => event.prompt();
      });
      addEventListener('appinstalled', () => {
        el('how').textContent = ${JSON.stringify(t.installed)};
        el('install').hidden = el('other').hidden = el('skip').hidden = true;
      });
    }`,
  );
}
