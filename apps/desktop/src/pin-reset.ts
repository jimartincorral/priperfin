import { BrowserWindow, dialog } from 'electron';
import { log, logError } from './logger';
import { localAdminSecret } from './paths';

/**
 * "Reset a Profile's PIN…": for a forgotten PIN. Whoever can open the app on
 * this computer can already reach its data folder, so the menu is the desktop
 * equivalent of the add-on's reset_pin_profile option. The server ends the
 * profile's sessions and the login screen asks for a new PIN.
 */
export async function resetProfilePin(
  serverUrl: string | undefined,
  window: BrowserWindow | null,
): Promise<void> {
  if (!serverUrl) return;
  const parent = window && !window.isDestroyed() ? window : undefined;
  const show = (options: Electron.MessageBoxOptions) =>
    parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);

  let names: string[];
  try {
    const response = await fetch(`${serverUrl}/api/auth/profiles`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const profiles = (await response.json()) as { name: string }[];
    names = profiles.map((p) => p.name);
  } catch (error) {
    logError('Could not list profiles for a PIN reset', error);
    await show({ type: 'error', message: 'Could not read the list of profiles.', detail: String(error) });
    return;
  }

  if (names.length === 0) {
    await show({ type: 'info', message: 'There are no profiles yet.' });
    return;
  }

  const pick = await show({
    type: 'question',
    title: 'Reset a Profile’s PIN',
    message: 'Which profile’s PIN do you want to reset?',
    buttons: [...names, 'Cancel'],
    cancelId: names.length,
    defaultId: names.length,
    noLink: true,
  });
  if (pick.response >= names.length) return;
  const name = names[pick.response];

  const confirm = await show({
    type: 'warning',
    title: 'Reset a Profile’s PIN',
    message: `Reset the PIN of “${name}”?`,
    detail:
      'Its current PIN stops working and anyone signed in to it is signed out. ' +
      'The login screen then asks for a new PIN. Its data is kept.',
    buttons: ['Reset PIN', 'Cancel'],
    cancelId: 1,
    defaultId: 1,
    noLink: true,
  });
  if (confirm.response !== 0) return;

  try {
    const response = await fetch(`${serverUrl}/api/auth/local-admin/reset-pin`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-priperfin-local-admin': localAdminSecret,
      },
      body: JSON.stringify({ name }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  } catch (error) {
    logError(`PIN reset failed for profile ${name}`, error);
    await show({ type: 'error', message: 'The PIN could not be reset.', detail: String(error) });
    return;
  }

  log(`PIN reset started for profile ${name}`);
  // Back to the login screen, which now asks this profile for a new PIN.
  if (parent) await parent.loadURL(serverUrl);
  await show({
    type: 'info',
    message: `Choose a new PIN for “${name}” on the login screen.`,
  });
}
