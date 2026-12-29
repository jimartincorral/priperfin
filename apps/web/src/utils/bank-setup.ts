import { getAppBasePath } from './router-paths';

/** Where people register an application and link their accounts to it. */
export const CONTROL_PANEL_URL = 'https://enablebanking.com/cp/applications';

/**
 * Nothing answers there, and nothing has to: the bank sends the browser to it
 * with the code in the address, which is then copied from the address bar. It
 * never leaves the computer, unlike with someone else's page.
 */
const NO_PAGE = 'https://localhost/priperfin';

const settingsPage = (origin: string, baseURI: string) => `${origin}${getAppBasePath(baseURI)}settings`;

/**
 * The address to register so the bank can send people back. Enable Banking
 * only takes HTTPS, so PriPerFin's own page serves when it is opened that way.
 */
export function suggestedRedirectUrl(origin = window.location.origin, baseURI = document.baseURI): string {
  return origin.startsWith('https://') ? settingsPage(origin, baseURI) : NO_PAGE;
}

/** Whether the connection completes by itself when the bank sends people back. */
export function returnsByItself(redirectUrl: string, origin = window.location.origin, baseURI = document.baseURI): boolean {
  return redirectUrl.trim().replace(/\/$/, '') === settingsPage(origin, baseURI);
}

/**
 * The code in what someone pasted: the whole address the bank sent them to, or
 * the code alone. Null when there is none, as when access was refused.
 */
export function codeFromCallback(pasted: string): string | null {
  const text = pasted.trim();
  const found = /[?&#]code=([^&#\s]+)/.exec(text);
  if (found) {
    try {
      return decodeURIComponent(found[1]);
    } catch {
      return found[1];
    }
  }
  return text && !/[\s/?=]/.test(text) ? text : null;
}

/**
 * Enable Banking names the key file it hands out after the application, so the
 * file says the ID too. Browsers add "(1)" to a second download.
 */
export function appIdFromKeyFile(filename: string): string | null {
  return /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\s*\(\d+\))?\.\w+$/i.exec(filename)?.[1].toLowerCase() ?? null;
}
