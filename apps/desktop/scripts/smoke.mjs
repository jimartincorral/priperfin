import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { desktopDir } from './paths.mjs';

/**
 * Start the app that pack.mjs has just packaged, as somebody opening it for the
 * first time does, and wait until its window has loaded. A build can be green
 * and still show "PriPerFin could not start" to every new user.
 *
 * Usage: node scripts/smoke.mjs [executable and its arguments]
 */

const TIMEOUT_MS = 90_000;
const isWindows = process.platform === 'win32';
const releaseDir = path.join(desktopDir, 'release');

function fail(message) {
  console.error(`[smoke] ERROR: ${message}`);
  process.exit(1);
}

/** The unpacked app electron-builder leaves next to the installer. */
function findPackagedApp() {
  const candidates = existsSync(releaseDir)
    ? readdirSync(releaseDir).flatMap((dir) => {
        const app = path.join(releaseDir, dir);
        const contents = path.join(app, 'PriPerFin.app', 'Contents');
        return [
          { executable: path.join(app, 'PriPerFin.exe'), resources: path.join(app, 'resources') },
          { executable: path.join(contents, 'MacOS', 'PriPerFin'), resources: path.join(contents, 'Resources') },
        ];
      })
    : [];
  return candidates.find(({ executable }) => existsSync(executable));
}

let [executable, ...args] = process.argv.slice(2);
if (!executable) {
  const packaged = findPackagedApp();
  if (!packaged) fail(`No packaged app in ${releaseDir}. Run scripts/pack.mjs first.`);
  executable = packaged.executable;

  // Without this program the app starts, but doesn't offer "Use on your phone".
  const helper = path.join(packaged.resources, 'server', 'bin', isWindows ? 'priperfin-phone.exe' : 'priperfin-phone');
  if (!existsSync(helper)) fail(`The phone connection helper is not in the package: ${helper}`);
  execFileSync(helper, ['-help'], { stdio: 'pipe', timeout: 30_000 });
  console.log('[smoke] The phone connection helper is in the package and runs');
}

// An empty folder, so this is a first launch even where the app has been used.
const userData = mkdtempSync(path.join(os.tmpdir(), 'priperfin-smoke-'));
const logFile = path.join(userData, 'logs', 'main.log');
const readLog = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8') : '');

console.log(`[smoke] Starting ${executable}`);
const app = spawn(executable, [...args, `--user-data-dir=${userData}`], {
  stdio: 'inherit',
  // Its own process group, so that everything it started can be ended with it.
  detached: !isWindows,
});
let ended;
app.on('error', (error) => (ended = error.message));
app.on('exit', (code, signal) => (ended = `it exited with ${code ?? signal}`));

const deadline = Date.now() + TIMEOUT_MS;
let problem = `its window did not load within ${TIMEOUT_MS / 1000} seconds`;
while (Date.now() < deadline) {
  const log = readLog();
  if (log.includes('Application window loaded')) {
    problem = undefined;
    break;
  }
  if (log.includes('Startup failed') || ended) {
    problem = ended ?? 'it reported a startup failure';
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}

console.log(readLog());

// End the server with the app. After a failure the app is waiting for an answer
// to its error dialog, so asking it to quit would not work.
if (ended === undefined) {
  if (isWindows) execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(-app.pid, 'SIGKILL');
}

if (problem) fail(`The app did not start: ${problem}`);
console.log('[smoke] The app starts');
process.exit(0);
