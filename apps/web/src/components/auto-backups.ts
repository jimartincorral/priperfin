import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { api, autoBackupApi, type AutoBackups as Automatic } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';

/** Backups listed before "show all". */
const LISTED = 5;

/**
 * The backup PriPerFin makes by itself every day: whether it does, and those it
 * has, to restore or download one. Loads and saves by itself.
 */
@customElement('auto-backups')
export class AutoBackupList extends LitElement {
  @state() private data: Automatic | null = null;
  @state() private error = '';
  @state() private busy = false;
  @state() private all = false;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    void this.act(() => autoBackupApi.get(), 'auto_backup.load_failed');
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`auto_backup.${key}`, params);
  }

  /** Runs one request; what goes wrong is said here, in words. */
  private async act(request: () => Promise<Automatic | void>, failed: string) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      this.data = (await request()) ?? this.data;
    } catch (e: any) {
      this.error = `${i18n.t(failed)}: ${e?.message ?? e}`;
      // The switch goes back to what it is on the server.
      this.requestUpdate();
    } finally {
      this.busy = false;
    }
  }

  private when(at: string) {
    return new Date(at).toLocaleString(i18n.getLocale(), {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  private restore(filename: string, at: string) {
    if (!window.confirm(this.t('confirm', { date: this.when(at) }))) return;
    void this.act(async () => {
      await autoBackupApi.restore(filename);
      window.location.reload();
    }, 'settings.restore_failed');
  }

  private download(filename: string) {
    void this.act(async () => {
      const url = URL.createObjectURL(await api.download(`/backup/download/${filename}`));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }, 'settings.backup_failed');
  }

  render() {
    const { data } = this;
    const backups = data?.backups ?? [];
    return html`
      <h2>${icon('history', 22)} ${this.t('title')}</h2>
      ${data ? html`
        <label class="switch">
          <span>${this.t('toggle')}</span>
          <input
            type="checkbox"
            role="switch"
            .checked="${live(data.enabled)}"
            ?disabled="${this.busy}"
            @change="${(e: Event) => {
              const enabled = (e.target as HTMLInputElement).checked;
              void this.act(() => autoBackupApi.setEnabled(enabled), 'auto_backup.failed');
            }}" />
        </label>
        <p class="hint">${this.t('hint', { count: data.kept })}</p>
      ` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${data?.enabled && !backups.length ? html`<p class="hint">${this.t('none')}</p>` : nothing}
      ${backups.length ? html`
        <ul>
          ${(this.all ? backups : backups.slice(0, LISTED)).map((b) => html`
            <li>
              <span class="when">${this.when(b.at)}</span>
              ${b.size ? html`<span class="size">${Math.max(1, Math.round(b.size / 1024)).toLocaleString(i18n.getLocale())} KB</span>` : nothing}
              <button class="d-btn-text" ?disabled="${this.busy}" aria-label="${this.t('restore')}: ${this.when(b.at)}"
                @click="${() => this.restore(b.filename, b.at)}">${this.t('restore')}</button>
              <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('download')}" aria-label="${this.t('download')}: ${this.when(b.at)}"
                @click="${() => this.download(b.filename)}">${icon('download', 18)}</button>
            </li>
          `)}
        </ul>
        ${backups.length > LISTED && !this.all ? html`
          <button class="d-btn-text all" @click="${() => { this.all = true; }}">${this.t('show_all', { count: backups.length })}</button>
        ` : nothing}
      ` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; color: var(--md-sys-color-on-surface); font: 400 14px/20px 'Roboto', sans-serif; }
    button { border: none; }
    h2 .m-icon { color: var(--md-sys-color-primary); }
    h2 { display: flex; align-items: center; gap: 8px; margin: 0; font: 500 15px/20px 'Roboto', sans-serif; }
    .switch { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; cursor: pointer; }
    .switch input { width: 20px; height: 20px; margin: 0; accent-color: var(--md-sys-color-primary); }
    .hint { margin: 0; font-size: 13px; line-height: 18px; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .error { margin: 8px 0 0; color: var(--md-sys-color-error); white-space: pre-line; }
    ul { list-style: none; margin: 12px 0 0; padding: 0; }
    li { display: flex; align-items: center; gap: 8px; min-height: 44px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .when { flex: 1; min-width: 0; }
    .size { font: 400 12px/16px 'Roboto Mono', ui-monospace, monospace; color: var(--md-sys-color-on-surface-variant); white-space: nowrap; }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'auto-backups': AutoBackupList;
  }
}
