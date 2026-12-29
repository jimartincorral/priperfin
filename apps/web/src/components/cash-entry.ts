import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { api, cashApi, type CashEntry, type CashHabit, type CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import {
  categoryChoices, categoryIcon, categoryName, lastWallet, rememberWallet, toCents, type CashCategory,
} from '../utils/cash';
import { money, todayHere } from '../utils/recurring';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

interface Form {
  walletId: string;
  amount: string;
  categoryId: string;
  description: string;
  day: string;
}

/**
 * Something paid in cash: an amount and a category, and what is paid often
 * with one tap. A bottom sheet on phones. Open while `open` is `new` or an
 * entry to change. Saves by itself, then fires `saved`; fires `close` when
 * dismissed.
 */
@customElement('cash-entry')
export class CashEntryDialog extends LitElement {
  @property({ attribute: false }) open: CashEntry | 'new' | null = null;
  @property({ attribute: false }) wallets: CashWallet[] = [];
  @property({ attribute: false }) categories: CashCategory[] = [];
  /** The wallet on screen; else the one used last on this device. */
  @property() walletId = '';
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
    if (!changed.has('open')) return;
    const { open } = this;
    const walletId = this.walletId || lastWallet(this.wallets)?.id || '';
    this.form = open && {
      walletId,
      amount: open === 'new' ? '' : String(open.amount),
      categoryId: open === 'new' ? '' : open.categoryId ?? '',
      // The name of its category is only there for want of anything better
      description: open === 'new' || open.description === categoryName(this.categories, open.categoryId) ? '' : open.description,
      day: open === 'new' ? todayHere() : open.day,
    };
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('open') && this.open) {
      (this.renderRoot.querySelector('input[name="amount"]') as HTMLInputElement | null)?.focus();
    }
  }

  private patch(patch: Partial<Form>) {
    if (this.form) this.form = { ...this.form, ...patch };
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  private get wallet() {
    return this.wallets.find((w) => w.id === this.form?.walletId);
  }

  private use(h: CashHabit) {
    this.patch({
      amount: String(h.amount),
      categoryId: h.categoryId ?? '',
      description: h.description === categoryName(this.categories, h.categoryId) ? '' : h.description,
    });
  }

  private async send(work: () => Promise<unknown>, toast: ToastDetail) {
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      await work();
      this.notify(toast);
      this.dispatchEvent(new CustomEvent('saved'));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private async save() {
    const { form, open } = this;
    const amount = toCents(form?.amount ?? '') / 100;
    if (!form || !open || amount <= 0 || !form.categoryId || !form.walletId || !form.day) return;
    const category = categoryName(this.categories, form.categoryId);
    const description = form.description.trim();
    await this.send(async () => {
      if (open === 'new') {
        await cashApi.spend(form.walletId, {
          amount, categoryId: form.categoryId, day: form.day, ...(description ? { description } : {}),
        });
        rememberWallet(form.walletId);
      } else {
        await api.patch(`/transactions/${open.id}`, {
          amount: -amount, categoryId: form.categoryId, description: description || category, date: form.day,
        });
      }
    }, { message: this.t('pay_saved', { amount: money(amount), category }) });
  }

  private async delete(entry: CashEntry) {
    const { walletId } = this.form!;
    await this.send(() => api.delete(`/transactions/${entry.id}`), {
      message: this.t('pay_removed'),
      action: { label: this.t('undo'), run: () => void this.putBack(walletId, entry) },
    });
  }

  private async putBack(walletId: string, { lot, day, amount, categoryId, description }: CashEntry) {
    try {
      const part = { amount, categoryId, description };
      await (lot ? cashApi.explain(walletId, lot, [part]) : cashApi.spend(walletId, { ...part, day }));
      this.dispatchEvent(new CustomEvent('saved'));
    } catch (e: any) {
      this.notify({ message: `${this.t('save_failed')}: ${e?.message ?? e}` });
    }
  }

  render() {
    const { form: f, open } = this;
    if (!f || !open) return nothing;
    const set = (key: keyof Form) => (e: Event) => this.patch({ [key]: (e.target as HTMLInputElement).value });
    const isNew = open === 'new';
    const often = isNew ? this.wallet?.often ?? [] : [];

    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${this.t(isNew ? 'pay' : 'pay_edit')}</h2>

        ${often.length ? html`
          <div class="often" role="group" aria-label="${this.t('pay_often')}">
            ${often.map((h) => {
              const name = h.description || categoryName(this.categories, h.categoryId);
              return html`
                <button type="button" @click="${() => this.use(h)}">
                  <span aria-hidden="true">${categoryIcon(this.categories, h.categoryId)}</span>
                  <span class="name">${name}</span>
                  <span>${money(h.amount)}</span>
                </button>
              `;
            })}
          </div>
        ` : nothing}

        <div class="pair">
          <label class="field">
            <span>${this.t('part_amount')}</span>
            <input name="amount" type="number" inputmode="decimal" step="any" min="0" required .value="${f.amount}" @input="${set('amount')}" />
          </label>
          <label class="field">
            <span>${this.t('part_category')}</span>
            <select name="category" required @change="${set('categoryId')}">
              <option value="" ?selected="${!f.categoryId}">${this.t('choose_category')}</option>
              ${categoryChoices(this.categories).map((c) => html`<option value="${c.id}" ?selected="${c.id === f.categoryId}">${c.label}</option>`)}
            </select>
          </label>
        </div>
        <label class="field">
          <span>${this.t('part_note')}</span>
          <input name="note" type="text" maxlength="200" .value="${f.description}" @input="${set('description')}" />
        </label>
        <div class="pair">
          ${isNew && this.wallets.length > 1 ? html`
            <label class="field">
              <span>${this.t('pay_wallet')}</span>
              <select name="wallet" @change="${set('walletId')}">
                ${this.wallets.map((w) => html`<option value="${w.id}" ?selected="${w.id === f.walletId}">${w.name}</option>`)}
              </select>
            </label>
          ` : nothing}
          ${!isNew && open.lot ? nothing : html`
            <label class="field">
              <span>${this.t('pay_day')}</span>
              <input name="day" type="date" required max="${todayHere()}" .value="${f.day}" @change="${set('day')}" />
            </label>
          `}
        </div>

        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}

        <div class="actions">
          ${isNew ? nothing : html`
            <button type="button" class="btn text delete" ?disabled="${this.saving}" @click="${() => this.delete(open)}">${this.t('pay_remove')}</button>
          `}
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled"
            ?disabled="${this.saving || toCents(f.amount) <= 0 || !f.categoryId}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, css`
    .often { display: flex; gap: 8px; margin: 0 -24px; padding: 2px 24px; overflow-x: auto; scrollbar-width: none; flex-shrink: 0; }
    .often button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 40px;
      padding: 0 14px;
      flex-shrink: 0;
      max-width: 240px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 20px;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 500 13px/16px 'Roboto', sans-serif;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .often .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pair:not(:has(> :nth-child(2))) { grid-template-columns: 1fr; }
    .pair:empty { display: none; }
    .delete { margin-inline-end: auto; color: var(--md-sys-color-error); }
    @media (max-width: 600px) {
      .often { margin: 0 -20px; padding: 2px 20px; }
      .often button { height: 44px; border-radius: 22px; }
      .btn { padding: 0 16px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'cash-entry': CashEntryDialog;
  }
}
