import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { cashApi, type CashLot, type CashWallet } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { icon, mobileUI } from '../styles/mobile-ui';
import {
  categoryChoices, categoryName, emptyRow, foldLots, lotName, notExplained, partsOf, restOf, restText, sameAsLast,
  type CashCategory, type PartRow,
} from '../utils/cash';
import { formatDay, money, todayHere } from '../utils/recurring';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

/**
 * What of the cash in a wallet is not explained, and the form to say what it
 * went on. Saves by itself, then fires `changed`.
 */
@customElement('cash-lots')
export class CashLots extends LitElement {
  @property({ attribute: false }) wallet!: CashWallet;
  /** All of them: a withdrawal can be put into another one. */
  @property({ attribute: false }) wallets: CashWallet[] = [];
  @property({ attribute: false }) categories: CashCategory[] = [];
  /** The one whose form is open. */
  @property() openId = '';
  @state() private rows: PartRow[] = [];
  @state() private all = false;
  @state() private busy = false;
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
    if (changed.has('openId') && this.openId) this.start(this.openId);
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('openId') && this.openId) this.renderRoot.querySelector('form')?.scrollIntoView?.({ block: 'nearest' });
  }

  /** All of it for one category is most common, so only that is asked. */
  private start(id: string) {
    const { lots } = this.wallet;
    const lot = lots.find((l) => l.id === id);
    this.rows = lot ? [emptyRow(String(lot.left))] : [];
    this.error = '';
    if (foldLots(lots).older.some((l) => l.id === id)) this.all = true;
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  private async change(work: () => Promise<unknown>, toast?: ToastDetail) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try {
      await work();
      this.openId = '';
      if (toast) this.notify(toast);
      this.dispatchEvent(new CustomEvent('changed'));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.busy = false;
    }
  }

  private async save(lot: CashLot) {
    const parts = partsOf(this.rows, lot.left);
    if (!parts) return;
    const amount = parts.reduce((n, p) => n + p.amount, 0);
    await this.change(() => cashApi.explain(this.wallet.id, lot.id, parts), {
      message: this.t('explained', { amount: money(amount) }),
    });
  }

  private takeOut(lot: CashLot, transactionId: string) {
    const { id } = this.wallet;
    const explained = lot.left < lot.amount;
    if (explained && !window.confirm(this.t('take_out_confirm'))) return;
    return this.change(() => cashApi.leaveOut([transactionId]), {
      message: this.t('taken_out'),
      // What it was explained with is gone, so there is no way back from that
      ...(explained ? {} : {
        action: { label: this.t('undo'), run: () => void this.change(() => cashApi.put(id, [transactionId])) },
      }),
    });
  }

  private move(transactionId: string, to: CashWallet) {
    const { id } = this.wallet;
    return this.change(() => cashApi.put(to.id, [transactionId]), {
      message: this.t('moved', { name: to.name }),
      action: { label: this.t('undo'), run: () => void this.change(() => cashApi.put(id, [transactionId])) },
    });
  }

  private useLast(lot: CashLot) {
    this.rows = sameAsLast(this.wallet.lastTime, lot.left).map((r) => ({
      ...r,
      // The name of its category is only there for want of anything better
      description: r.description === categoryName(this.categories, r.categoryId) ? '' : r.description,
    }));
  }

  private set(index: number, patch: Partial<PartRow>) {
    this.rows = this.rows.map((r, i) => (i === index ? { ...r, ...patch } : r));
  }

  // ---- Rendering ----

  private renderRow(r: PartRow, i: number) {
    const value = (e: Event) => (e.target as HTMLInputElement).value;
    const label = (key: string) => `${this.t(key)}${this.rows.length > 1 ? ` ${i + 1}` : ''}`;
    return html`
      <div class="row">
        <input class="d-input amount" type="number" inputmode="decimal" step="any" min="0" required
          aria-label="${label('part_amount')}" placeholder="${this.t('part_amount')}"
          .value="${r.amount}" @input="${(e: Event) => this.set(i, { amount: value(e) })}" />
        <select class="d-input category" required aria-label="${label('part_category')}"
          @change="${(e: Event) => this.set(i, { categoryId: value(e) })}">
          <option value="" ?selected="${!r.categoryId}">${this.t('choose_category')}</option>
          ${categoryChoices(this.categories).map((c) => html`<option value="${c.id}" ?selected="${c.id === r.categoryId}">${c.label}</option>`)}
        </select>
        <input class="d-input note" type="text" maxlength="200"
          aria-label="${label('part_note')}" placeholder="${this.t('part_note')}"
          .value="${r.description}" @input="${(e: Event) => this.set(i, { description: value(e) })}" />
        ${this.rows.length > 1 ? html`
          <button type="button" class="d-icon-btn small" title="${this.t('part_remove')}" aria-label="${label('part_remove')}"
            @click="${() => { this.rows = this.rows.filter((_, j) => j !== i); }}">${icon('close', 18)}</button>
        ` : nothing}
      </div>
    `;
  }

  private renderForm(lot: CashLot) {
    const { rows } = this;
    const rest = restOf(rows, lot.left);
    const { transactionId } = lot;
    const { lastTime } = this.wallet;
    const others = transactionId ? this.wallets.filter((w) => w.id !== this.wallet.id) : [];
    return html`
      <form @submit="${(e: Event) => { e.preventDefault(); void this.save(lot); }}">
        ${lastTime.length ? html`
          <button type="button" class="d-btn-tonal last" @click="${() => this.useLast(lot)}">
            ${icon('history', 18)}<span>${this.t('last_time')}</span>
          </button>
        ` : nothing}
        ${rows.map((r, i) => this.renderRow(r, i))}
        <div class="acts">
          <button type="button" class="d-btn-text add" @click="${() => { this.rows = [...rows, emptyRow(rest > 0 ? String(rest) : '')]; }}">
            ${icon('add', 18)}<span>${this.t('part_add')}</span>
          </button>
          <span class="muted ${rest < 0 ? 'over' : ''}" role="status">${restText(rest)}</span>
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="acts">
          <button class="d-btn small" ?disabled="${this.busy || !partsOf(rows, lot.left)}">${i18n.t('common.save')}</button>
          <button type="button" class="d-btn-text" @click="${() => { this.openId = ''; }}">${i18n.t('common.cancel')}</button>
          <span class="space"></span>
          ${others.map((w) => html`
            <button type="button" class="d-btn-text" ?disabled="${this.busy}" @click="${() => this.move(transactionId!, w)}">${this.t('move', { name: w.name })}</button>
          `)}
          ${transactionId ? html`
            <button type="button" class="d-btn-text" ?disabled="${this.busy}" @click="${() => this.takeOut(lot, transactionId)}">${this.t('take_out')}</button>
          ` : nothing}
        </div>
      </form>
    `;
  }

  private renderLot(lot: CashLot) {
    const open = this.openId === lot.id;
    const about = [
      formatDay(lot.day, todayHere()),
      lot.accountName,
      lot.left < lot.amount ? this.t('lot_part', { left: money(lot.left), amount: money(lot.amount) }) : null,
    ].filter(Boolean).join(' · ');
    return html`
      <li class="${open ? 'open' : ''}">
        <button class="lot" aria-expanded="${open}" @click="${() => { this.openId = open ? '' : lot.id; }}">
          <span class="what">
            <span class="name">${lotName(lot)}</span>
            <span class="muted">${about}</span>
          </span>
          <span class="figure">${money(lot.left)}</span>
          <span class="say">${open ? nothing : html`<span>${this.t('lot_say')}</span>`}${icon(open ? 'expand_less' : 'expand_more', 20)}</span>
        </button>
        ${open ? this.renderForm(lot) : nothing}
      </li>
    `;
  }

  render() {
    const { lots, entries } = this.wallet;
    if (!lots.length) return html`<p class="muted">${this.t(entries.length ? 'all_explained' : 'nothing_yet')}</p>`;
    const { recent, older } = this.all ? { recent: lots, older: [] } : foldLots(lots);
    return html`
      <ul>${recent.map((l) => this.renderLot(l))}</ul>
      ${older.length ? html`
        <button class="d-btn-text more" @click="${() => { this.all = true; }}">
          ${this.t('older', { count: older.length, amount: money(notExplained(older)) })}
        </button>
      ` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    li + li { border-top: 1px solid var(--md-sys-color-outline-variant); }
    .lot {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      min-height: 52px;
      padding: 6px 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .open .name { white-space: normal; overflow-wrap: anywhere; }
    .figure { font: 500 14px/20px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .say { display: inline-flex; align-items: center; gap: 2px; padding-inline-start: 8px; color: var(--md-sys-color-primary); font: 500 13px/16px 'Roboto', sans-serif; white-space: nowrap; }
    form { display: flex; flex-direction: column; gap: 10px; margin: 4px 0 14px; padding: 14px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
    .last { align-self: flex-start; }
    .row { display: grid; grid-template-columns: 104px minmax(0, 1fr) minmax(0, 1fr) auto; gap: 8px; align-items: center; }
    .over { color: var(--md-sys-color-error); }
    .space { flex: 1; }
    .more { margin: 6px -16px 0; }
    .add { margin-inline-start: -16px; }
    @media (max-width: 600px) {
      .say > span:first-child:not(.m-icon) { display: none; }
      .say { padding: 0; }
      form { padding: 12px; }
      .row { grid-template-columns: 104px minmax(0, 1fr) auto; }
      .row .note { grid-column: 1 / 3; grid-row: 2; }
      .row + .row { padding-top: 10px; border-top: 1px solid var(--md-sys-color-outline-variant); }
      .space { display: none; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'cash-lots': CashLots;
  }
}
