import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { cashApi, type CashOverview, type CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { categoryChoices, countText, foundText, SINCE, sinceDay, type CashCategory, type Since } from '../utils/cash';
import { NOTIFY_EVENT } from './app-toast';

interface Form {
  name: string;
  accountIds: Set<string>;
  since: Since;
  categoryId: string;
}

/**
 * Dialog to set up a wallet, change it or remove it; a bottom sheet on phones.
 * Open while `editing` is a wallet or `new`. Saves by itself, then fires
 * `saved` with the id of the wallet, null once it is removed; fires `close`
 * when dismissed.
 */
@customElement('wallet-editor')
export class WalletEditor extends LitElement {
  @property({ attribute: false }) editing: CashWallet | 'new' | null = null;
  @property({ attribute: false }) overview: CashOverview | null = null;
  @property({ attribute: false }) categories: CashCategory[] = [];
  /** An account to start a new one with; else those with withdrawals. */
  @property() accountId = '';
  @state() private form: Form | null = null;
  @state() private saving = false;
  @state() private error = '';

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`cash.${key}`, params);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('editing')) return;
    const { editing: from, overview } = this;
    const free = (id: string) => !overview?.accounts.find((a) => a.id === id)?.walletId;
    this.form = from && {
      name: from === 'new' ? (overview?.wallets.length ? '' : this.t('name_default')) : from.name,
      accountIds: new Set(
        from !== 'new' ? from.accountIds
          : this.accountId ? [this.accountId]
          : overview?.found.filter((f) => free(f.accountId)).map((f) => f.accountId),
      ),
      since: 'year',
      categoryId: from === 'new' ? '' : from.categoryId ?? '',
    };
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('editing') && this.editing) {
      const name = this.renderRoot.querySelector('input[name="name"]') as HTMLInputElement | null;
      name?.focus();
      name?.select();
    }
  }

  private patch(patch: Partial<Form>) {
    if (this.form) this.form = { ...this.form, ...patch };
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private async send(work: () => Promise<{ id: string | null; message: string }>) {
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      const { id, message } = await work();
      window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message } }));
      this.dispatchEvent(new CustomEvent('saved', { detail: id }));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private save() {
    const { form, editing } = this;
    if (!form || !editing || !form.name.trim()) return;
    const name = form.name.trim();
    const wallet = { name, accountIds: [...form.accountIds], categoryId: form.categoryId || null };
    return this.send(async () => {
      if (editing !== 'new') {
        await cashApi.update(editing.id, wallet);
        return { id: editing.id, message: i18n.t('common.saved') };
      }
      const { id, added } = await cashApi.create({ ...wallet, from: sinceDay(form.since) });
      return { id, message: added ? countText('created', added, { name }) : this.t('created_none', { name }) };
    });
  }

  private removeWallet(wallet: CashWallet) {
    const { name } = wallet;
    if (!window.confirm(this.t('remove_confirm', { name }))) return;
    return this.send(async () => {
      await cashApi.remove(wallet.id);
      return { id: null, message: this.t('removed', { name }) };
    });
  }

  private renderAccounts(form: Form) {
    const { overview, editing } = this;
    if (!overview?.accounts.length) return html`<span class="hint">${this.t('no_accounts')}</span>`;
    const isNew = editing === 'new';
    const since = isNew ? sinceDay(form.since) : '';
    return overview.accounts.map((a) => {
      const other = a.walletId && (isNew || a.walletId !== (editing as CashWallet).id)
        ? overview.wallets.find((w) => w.id === a.walletId) : undefined;
      const about = other ? this.t('account_other', { name: other.name })
        : isNew ? foundText(overview.found.find((f) => f.accountId === a.id), since) : '';
      return html`
        <label class="check">
          <input type="checkbox" name="account" value="${a.id}" .checked="${form.accountIds.has(a.id)}"
            @change="${(e: Event) => {
              const accountIds = new Set(form.accountIds);
              if ((e.target as HTMLInputElement).checked) accountIds.add(a.id);
              else accountIds.delete(a.id);
              this.patch({ accountIds });
            }}" />
          <span class="account">${a.name}${about ? html`<span class="hint">${about}</span>` : nothing}</span>
        </label>
      `;
    });
  }

  render() {
    const { form: f, editing } = this;
    if (!f || !editing) return nothing;
    const isNew = editing === 'new';
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${this.t(isNew ? 'editor_new' : 'editor_edit')}</h2>

        <label class="field">
          <span>${this.t('name')}</span>
          <input name="name" type="text" maxlength="60" required .value="${f.name}"
            @input="${(e: Event) => this.patch({ name: (e.target as HTMLInputElement).value })}" />
          <span class="hint">${this.t('name_hint')}</span>
        </label>

        ${isNew ? html`
          <label class="field">
            <span>${this.t('since')}</span>
            <select name="since" @change="${(e: Event) => this.patch({ since: (e.target as HTMLSelectElement).value as Since })}">
              ${SINCE.map((s) => html`<option value="${s}" ?selected="${s === f.since}">${this.t(`since_${s}`)}</option>`)}
            </select>
            <span class="hint">${this.t('since_hint')}</span>
          </label>
        ` : nothing}

        <div class="field" role="group" aria-labelledby="accounts">
          <span id="accounts">${this.t('accounts')}</span>
          <div class="options">${this.renderAccounts(f)}</div>
          <span class="hint">${this.t('automatic')}</span>
        </div>

        <label class="field">
          <span>${this.t('category')}</span>
          <select name="category" @change="${(e: Event) => this.patch({ categoryId: (e.target as HTMLSelectElement).value })}">
            <option value="" ?selected="${!f.categoryId}">${this.t('category_empty')}</option>
            ${categoryChoices(this.categories).map((c) => html`<option value="${c.id}" ?selected="${c.id === f.categoryId}">${c.label}</option>`)}
          </select>
          <span class="hint">${this.t('category_hint')}</span>
        </label>

        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}

        <div class="actions">
          ${isNew ? nothing : html`
            <button type="button" class="btn text delete" ?disabled="${this.saving}" @click="${() => this.removeWallet(editing)}">${this.t('remove')}</button>
          `}
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || !f.name.trim()}">${isNew ? this.t('create') : i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, css`
    .account { min-width: 0; overflow-wrap: anywhere; }
    .actions { flex-wrap: wrap; }
    .delete { margin-inline-end: auto; padding: 0 8px; color: var(--md-sys-color-error); }
    @media (max-width: 600px) {
      .check { min-height: 40px; }
      .check input { width: 22px; height: 22px; margin: 0; }
      .btn { padding: 0 14px; }
      .delete { padding: 0 4px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'wallet-editor': WalletEditor;
  }
}
