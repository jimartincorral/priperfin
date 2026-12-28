import { ChildProcess, spawn } from 'child_process';
import { createInterface } from 'readline';

/** What the connection helper (apps/phone-link) reports, one JSON line each. */
export interface LinkStatus {
  state:
    | 'starting'
    | 'sign-in'
    | 'approve'
    | 'preparing'
    | 'ready'
    | 'error'
    | 'off';
  /** sign-in and approve: the page to open. */
  url?: string;
  /** ready: where phones find PriPerFin. */
  address?: string;
  /** ready: when Tailscale will ask to sign in again. */
  expires?: string;
  message?: string;
}

/** What the helper needs from our environment; the rest is none of its business. */
const PASSED_ON =
  /^(PATH|HOME|TMP|TEMP|TMPDIR|SYSTEMROOT|WINDIR|USERPROFILE|USERNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|HTTPS?_PROXY|NO_PROXY|SSL_CERT_(FILE|DIR)|PRIPERFIN_PHONE_LINK_DEBUG)$/i;

/** Runs the helper, and starts it again when it stops by itself. */
export class PhoneLink {
  private child: ChildProcess | null = null;
  private retry: NodeJS.Timeout | null = null;
  private failures = 0;
  private stopped = false;

  constructor(
    private readonly command: string,
    private readonly args: string[],
    private readonly onStatus: (status: LinkStatus) => void,
    private readonly onDebug: (line: string) => void = () => {},
    private readonly firstRetryMs = 5000,
  ) {}

  start() {
    this.onStatus({ state: 'starting' });
    this.run();
  }

  async stop() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    const child = this.child;
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => child.kill('SIGKILL'), 5000);
      child.once('close', () => {
        clearTimeout(force);
        resolve();
      });
      // How it is told to stop; see the helper's main().
      child.stdin?.end();
    });
  }

  private run() {
    let lastError: string | undefined;
    const child = spawn(this.command, this.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env: Object.fromEntries(
        Object.entries(process.env).filter(([name]) => PASSED_ON.test(name)),
      ),
    });
    this.child = child;
    child.stdin.on('error', () => {}); // it is gone; 'close' deals with that

    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.stopped) return;
      let status: LinkStatus;
      try {
        status = JSON.parse(line) as LinkStatus;
      } catch {
        return;
      }
      if (status.state === 'ready') this.failures = 0;
      lastError = status.state === 'error' ? status.message : undefined;
      this.onStatus(status);
    });
    createInterface({ input: child.stderr }).on('line', this.onDebug);

    child.once('error', (error) => {
      lastError = error.message;
      // Without a process there is no 'close' to wait for.
      if (child.pid === undefined) this.ended(child, lastError);
    });
    child.once('close', () => this.ended(child, lastError));
  }

  private ended(child: ChildProcess, message?: string) {
    if (this.stopped || this.child !== child) return;
    this.child = null;
    this.onStatus({ state: 'error', message });
    const wait = Math.min(this.firstRetryMs * 2 ** this.failures++, 60_000);
    this.retry = setTimeout(() => this.run(), wait);
  }
}
