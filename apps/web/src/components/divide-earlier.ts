import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { divisionsApi, type EarlierPayments } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import type { CashCategory } from '../utils/cash';
import { countText, splitsText } from '../utils/divisions';
import { formatDay, money, todayHere } from '../utils/recurring';
import { titleOf } from '../utils/titles';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

/**
 * Dialog with the whole payments that a rule could divide, for the user to
 * pick from; a bottom sheet on phones. Open while `rule` is set. Fires `done`
 * once some were divided, `close` when dismissed, and `changed` when an undo
 * was pressed afterwards. With `quiet` it closes by itself when there are none.
 */
@customElement('divide-earlier')
export class DivideEarlier extends LitElement {
  @property({ attribute: false }) rule: string | null = null;
  @property({ type: Boolean }) quiet = false;
  @property({ attribute: false }) categories: CashCategory[] = [];
  @state() private data: EarlierPayments | null = null;
  @state() private picked = new Set<string>();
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
    return i18n.t(`divide.${key}`, params);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('rule')) return;
    this.data = null;
    this.error = '';
    this.saving = false;
    if (this.rule) void this.load(this.rule);
  }

  private async load(rule: string) {
    try {
      const data = await divisionsApi.payments(rule);
      if (this.rule !== rule) return;
      if (this.quiet && !data.transactions.length) {
        this.close();
        return;
      }
      // What is out of the ordinary, the user has to choose
      this.picked = new Set(data.transactions.filter((x) => x.usual && !x.left).map((x) => x.id));
      this.data = data;
    } catch (e: any) {
      if (this.rule === rule) this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  private async divide() {
    const { rule } = this;
    if (!rule || !this.picked.size || this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      const { transactionIds } = await divisionsApi.divide(rule, [...this.picked]);
      this.notify({
        message: countText('divided', transactionIds.length),
        action: { label: i18n.t('suggestions.undo'), run: () => void this.undo(transactionIds) },
      });
      this.dispatchEvent(new CustomEvent('done'));
    } catch (e: any) {
      this.error = `${i18n.t('splits.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private async undo(ids: string[]) {
    try {
      await divisionsApi.undo(ids);
      this.dispatchEvent(new CustomEvent('changed'));
    } catch (e: any) {
      this.notify({ message: `${i18n.t('splits.save_failed')}: ${e?.message ?? e}` });
    }
  }

  private pick(id: string) {
    const picked = new Set(this.picked);
    if (!picked.delete(id)) picked.add(id);
    this.picked = picked;
  }

  private renderList({ transactions }: EarlierPayments) {
    const today = todayHere();
    const all = this.picked.size === transactions.length;
    return html`
      <p>${this.t('earlier_intro')}</p>
      ${transactions.length > 1 ? html`
        <label class="check all">
          <input type="checkbox" name="all" .checked="${all}" .indeterminate="${!all && this.picked.size > 0}"
            @change="${() => { this.picked = new Set(all ? [] : transactions.map((x) => x.id)); }}" />
          <span>${this.t('earlier_all')}</span>
        </label>
      ` : nothing}
      <ul>
        ${transactions.map((x) => html`
          <li>
            <label>
              <input type="checkbox" .checked="${this.picked.has(x.id)}" @change="${() => this.pick(x.id)}" />
              <span class="day">${formatDay(x.date, today)}</span>
              <span class="what" title="${x.description}">${titleOf(x)}</span>
              <span class="amount">${x.amount > 0 ? '+' : '−'}${money(x.amount)}</span>
              <span class="how">
                ${splitsText(x.splits ?? [], this.categories)}
                ${x.left ? html`<em>${this.t('was_left')}</em>` : x.usual ? nothing : html`<em>${this.t('unusual')}</em>`}
              </span>
            </label>
          </li>
        `)}
      </ul>
    `;
  }

  render() {
    const { data } = this;
    if (!this.rule || (this.quiet && !data && !this.error)) return nothing;
    const some = !!data?.transactions.length;
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.divide(); }}">
        <div>
          <h2 id="title">${this.t('earlier_title')}</h2>
          ${data ? html`<p class="hint rule">${data.rule.name}</p>` : nothing}
        </div>
        ${data
          ? some ? this.renderList(data) : html`<p>${this.t('earlier_none')}</p>`
          : this.error ? nothing : html`<p class="hint">${i18n.t('common.loading')}</p>`}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${some ? this.t('not_now') : i18n.t('common.close')}</button>
          ${some ? html`
            <button type="submit" class="btn filled" ?disabled="${this.saving || !this.picked.size}">
              ${countText('divide_n', this.picked.size)}
            </button>
          ` : nothing}
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, css`
    @media (min-width: 601px) {
      .dialog { width: min(600px, calc(100vw - 32px)); }
    }
    p, ul { margin: 0; padding: 0; }
    .rule { margin-top: 4px; overflow-wrap: anywhere; }
    ul { list-style: none; min-height: 96px; overflow-y: auto; border-block: 1px solid var(--md-sys-color-outline-variant); }
    li + li { border-top: 1px solid var(--md-sys-color-outline-variant); }
    li label { display: grid; grid-template-columns: 20px 92px minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; padding: 10px 0; cursor: pointer; }
    li input { width: 18px; height: 18px; margin: 0; accent-color: var(--md-sys-color-primary); }
    .all { padding-inline-end: 4px; font-weight: 500; }
    .day { color: var(--md-sys-color-on-surface-variant); font-size: 13px; }
    .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .amount { font: 500 13px/20px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }
    .how { grid-column: 2 / -1; font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    em { font-style: normal; font-weight: 500; color: var(--md-sys-color-tertiary); white-space: nowrap; }
    em::before { content: '· '; }
    .actions { flex-shrink: 0; }
    @media (max-width: 600px) {
      li label { grid-template-columns: 20px 60px minmax(0, 1fr) auto; min-height: 44px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'divide-earlier': DivideEarlier;
  }
}
