import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { api, divisionsApi, type PaymentDivision, type RulePartKind, type SplitPart } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { icon, mobileUI } from '../styles/mobile-ui';
import { toCents, type CashCategory } from '../utils/cash';
import {
  MOST_PARTS, canBeRule, categoryGroups, conditionsFor, emptyRow, fill, isComplete, kindsOf, leftOver, openRow,
  partsOf, percentOf, percentText, ruleName, splitsOf, startRows, type Row,
} from '../utils/divisions';
import { formatDay, money, todayHere } from '../utils/recurring';
import { bankText, titleOf } from '../utils/titles';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

/** The payment to divide, as the server sends it. */
export interface PaymentToDivide {
  id: string;
  date: string;
  /** Text, as the server sends amounts. */
  amount: number | string;
  description: string;
  title?: string | null;
  categoryId?: string | null;
  costObjectId?: string | null;
  exceptional?: boolean;
  splits?: (Omit<SplitPart, 'amount'> & { amount: number | string })[] | null;
  dividedByRuleId?: string | null;
}

/**
 * Dialog to divide one payment over several categories, and to have such
 * payments always divided like that; a bottom sheet on phones. Saves by
 * itself, then fires `save` with `{ transactionId, ruleId }`, the latter when a
 * rule was made or changed; fires `close` when dismissed. `changed` tells that
 * an undo was pressed afterwards.
 */
@customElement('split-transaction-modal')
export class SplitTransactionModal extends LitElement {
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) transaction: PaymentToDivide | null = null;
  @property({ attribute: false }) categories: CashCategory[] = [];
  @property({ attribute: false }) costObjects: { id: string; name: string; icon?: string | null }[] = [];

  @state() private rows: Row[] | null = null;
  @state() private said: PaymentDivision | null = null;
  /** Notes, cost objects and the mark for exceptional parts are shown. */
  @state() private more = false;
  @state() private always = false;
  @state() private words = '';
  @state() private saving = false;
  @state() private error = '';
  /** A rule made just now, when dividing itself then failed. */
  private madeRule: string | null = null;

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
    if (!changed.has('open') && !changed.has('transaction')) return;
    this.rows = null;
    this.said = null;
    this.always = false;
    this.more = false;
    this.saving = false;
    this.error = '';
    this.madeRule = null;
    if (this.open && this.transaction) void this.start(this.transaction);
  }

  private async start(payment: PaymentToDivide) {
    let said: PaymentDivision | null = null;
    try {
      said = await divisionsApi.forPayment(payment.id);
    } catch (e) {
      // It can be divided by hand all the same
      console.error('[Divide] what a rule says could not be loaded', e);
    }
    if (!this.open || this.transaction !== payment) return;
    this.said = said;
    this.words = said?.words ?? '';
    const rows = startRows(payment, said?.rule ? { parts: said.rule.parts, splits: said.splits } : null);
    this.rows = rows;
    this.more = rows.some((r) => r.description || r.costObjectId || r.exceptional);
    await this.updateComplete;
    const inputs = [...this.renderRoot.querySelectorAll<HTMLInputElement>('input[name="amount"]')];
    (inputs.find((x) => !x.value) ?? inputs[0])?.focus();
  }

  private get total() {
    return Number(this.transaction?.amount ?? 0);
  }

  private get isDivided() {
    return !!this.transaction?.splits?.length;
  }

  private patch(at: number, patch: Partial<Row>) {
    if (this.rows) this.rows = fill(this.rows.map((r, i) => (i === at ? { ...r, ...patch } : r)), this.total);
  }

  private async add() {
    this.rows = fill([...this.rows!, emptyRow()], this.total);
    await this.updateComplete;
    [...this.renderRoot.querySelectorAll<HTMLInputElement>('input[name="amount"]')].pop()?.focus();
  }

  private drop(at: number) {
    this.rows = fill(this.rows!.filter((_, i) => i !== at), this.total);
  }

  private setKind(at: number, kind: RulePartKind) {
    this.rows = this.rows!.map((r, i) => {
      if (i === at) return { ...r, kind };
      // Only one can take what is left
      return kind === 'REST' && r.kind === 'REST' ? { ...r, kind: null } : r;
    });
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  /** What keeps it from being saved, when that is not plain to see. */
  private get problem(): string {
    if (!this.rows || !this.always) return '';
    if (this.rows.length > MOST_PARTS) return this.t('problem_many', { n: MOST_PARTS });
    if (isComplete(this.rows, this.total) && !canBeRule(this.rows)) return this.t('problem_sign');
    return '';
  }

  private get canSave() {
    return !!this.rows && isComplete(this.rows, this.total) &&
      (!this.always || (canBeRule(this.rows) && (!!this.said?.rule || !!this.words.trim())));
  }

  /** The rule first: when that is refused, nothing was changed yet. */
  private async saveRule(rows: Row[]): Promise<string> {
    const known = this.said?.rule;
    const parts = partsOf(rows, this.total, kindsOf(rows, known?.parts));
    const id = known?.id ?? this.madeRule;
    if (id) {
      await api.patch(`/rules/${id}`, { parts });
      return id;
    }
    const rule = await api.post('/rules', {
      name: ruleName(this.words, parts, this.categories),
      mode: 'AUTO_APPLY',
      conditionsJson: conditionsFor(this.words),
      parts,
    });
    this.madeRule = rule.id;
    return rule.id;
  }

  private async save() {
    const { rows, transaction, always } = this;
    if (!rows || !transaction || !this.canSave || this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      const ruleId = always ? await this.saveRule(rows) : null;
      const url = `/transactions/${transaction.id}/splits`;
      const body = { splits: splitsOf(rows, this.total) };
      await (this.isDivided ? api.put(url, body) : api.post(url, body));
      this.notify({ message: this.t(ruleId ? (this.said?.rule ? 'saved_rule_change' : 'saved_rule') : 'saved') });
      this.dispatchEvent(new CustomEvent('save', { detail: { transactionId: transaction.id, ruleId } }));
    } catch (e: any) {
      this.error = `${i18n.t('splits.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private async makeWhole() {
    const { transaction } = this;
    if (!transaction || this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      await api.delete(`/transactions/${transaction.id}/splits`);
      this.notify({
        message: this.t('whole_again'),
        action: { label: i18n.t('suggestions.undo'), run: () => void this.putBack(transaction) },
      });
      this.dispatchEvent(new CustomEvent('save', { detail: { transactionId: transaction.id, ruleId: null } }));
    } catch (e: any) {
      this.error = `${i18n.t('splits.remove_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private async putBack({ id, splits }: PaymentToDivide) {
    try {
      await api.post(`/transactions/${id}/splits`, {
        splits: splits!.map(({ amount, categoryId, costObjectId, description, exceptional }) => ({
          amount: Number(amount), categoryId, costObjectId, description, exceptional: !!exceptional,
        })),
      });
      this.dispatchEvent(new CustomEvent('changed'));
    } catch (e: any) {
      this.notify({ message: `${i18n.t('splits.save_failed')}: ${e?.message ?? e}` });
    }
  }

  private renderRow(row: Row, at: number, rows: Row[], kinds: RulePartKind[] | null) {
    const n = at + 1;
    const value = (e: Event) => (e.target as HTMLInputElement).value;
    const cents = toCents(row.amount);
    const whole = toCents(Math.abs(this.total));
    const share = cents > 0 ? percentText(percentOf(cents, whole)) : '%';
    const option = (kind: RulePartKind, label: string) =>
      html`<option value="${kind}" .selected="${kinds?.[at] === kind}">${label}</option>`;
    return html`
      <div class="part" role="group" aria-label="${this.t('part', { n })}">
        <div class="line">
          <label class="field">
            <span>${i18n.t('common.amount')}</span>
            <input name="amount" type="number" inputmode="decimal" step="any" .value="${row.amount}"
              @input="${(e: Event) => this.patch(at, { amount: value(e), typed: true })}"
              @change="${(e: Event) => { if (!value(e)) this.patch(at, { typed: false }); }}" />
          </label>
          <label class="field">
            <span>${i18n.t('common.category')}</span>
            <select name="category" @change="${(e: Event) => this.patch(at, { categoryId: value(e) })}">
              <option value="" .selected="${!row.categoryId}">${i18n.t('common.uncategorized')}</option>
              ${categoryGroups(this.categories, this.total > 0, [row.categoryId]).map(({ label, choices }) => {
                const options = choices.map((c) => html`<option value="${c.id}" .selected="${c.id === row.categoryId}">${c.label}</option>`);
                return label ? html`<optgroup label="${label}">${options}</optgroup>` : options;
              })}
            </select>
          </label>
          ${rows.length > 2 ? html`
            <button type="button" class="icon" title="${i18n.t('splits.remove')}" aria-label="${i18n.t('splits.remove')} ${n}"
              @click="${() => this.drop(at)}">${icon('close', 18)}</button>
          ` : nothing}
        </div>
        ${this.more ? html`
          <div class="${this.costObjects.length ? 'pair' : ''}">
            <label class="field">
              <span>${i18n.t('common.notes')}</span>
              <input name="note" type="text" maxlength="200" .value="${row.description}"
                @input="${(e: Event) => this.patch(at, { description: value(e) })}" />
            </label>
            ${this.costObjects.length ? html`
              <label class="field">
                <span>${i18n.t('splits.cost_object')}</span>
                <select name="cost-object" @change="${(e: Event) => this.patch(at, { costObjectId: value(e) })}">
                  <option value="" .selected="${!row.costObjectId}">${i18n.t('cost_objects.unassigned')}</option>
                  ${this.costObjects.map((c) => html`<option value="${c.id}" .selected="${c.id === row.costObjectId}">${[c.icon, c.name].filter(Boolean).join(' ')}</option>`)}
                </select>
              </label>
            ` : nothing}
          </div>
          <label class="check">
            <input type="checkbox" name="exceptional" .checked="${row.exceptional}"
              @change="${(e: Event) => this.patch(at, { exceptional: (e.target as HTMLInputElement).checked })}" />
            <span>${i18n.t('exceptional.mark')}</span>
          </label>
        ` : nothing}
        ${kinds ? html`
          <label class="share">
            <span>${this.t('next_time')}</span>
            <select name="kind" @change="${(e: Event) => this.setKind(at, value(e) as RulePartKind)}">
              ${kinds[at] === 'REST' ? nothing : html`
                ${option('AMOUNT', this.t('kind_amount', { amount: money(cents / 100) }))}
                ${option('PERCENT', this.t('kind_percent', { percent: share }))}
              `}
              ${option('REST', this.t('kind_rest'))}
            </select>
          </label>
        ` : openRow(rows) === at ? html`<span class="hint">${this.t('takes_rest')}</span>` : nothing}
      </div>
    `;
  }

  private renderAlways(payment: PaymentToDivide) {
    const rule = this.said?.rule;
    const text = bankText(payment);
    return html`
      <div class="always">
        <label class="check">
          <input type="checkbox" name="always" .checked="${this.always}"
            @change="${(e: Event) => { this.always = (e.target as HTMLInputElement).checked; }}" />
          <span>
            ${rule ? this.t('always_change', { rule: rule.name }) : this.t('always')}
            ${this.always ? nothing : html`<span class="hint">${this.t(rule ? 'always_change_hint' : 'always_hint', { rule: rule?.name ?? '' })}</span>`}
          </span>
        </label>
        ${this.always && !rule ? html`
          <label class="field">
            <span>${this.t('words')}</span>
            <input name="words" type="text" maxlength="200" required autocomplete="off" autocapitalize="off" spellcheck="false"
              .value="${this.words}" @input="${(e: Event) => { this.words = (e.target as HTMLInputElement).value; }}" />
            <span class="hint">${this.t('words_hint', { text: text ?? payment.description })}</span>
          </label>
        ` : nothing}
      </div>
    `;
  }

  private renderForm(payment: PaymentToDivide, rows: Row[]) {
    const rule = this.said?.rule;
    const left = leftOver(rows, this.total);
    const kinds = this.always ? kindsOf(rows, rule?.parts) : null;
    const note = !rule ? ''
      : this.isDivided ? (payment.dividedByRuleId === rule.id ? this.t('by_rule', { rule: rule.name }) : '')
      : this.t(this.said!.splits ? 'as_rule' : 'rule_short', { rule: rule.name });
    return html`
      ${note ? html`<p class="hint">${note}</p>` : nothing}
      <div class="parts">${rows.map((r, i) => this.renderRow(r, i, rows, kinds))}</div>
      <div class="below">
        <button type="button" class="add" @click="${this.add}">${icon('add', 18)}<span>${i18n.t('splits.add')}</span></button>
        ${this.more ? nothing : html`
          <button type="button" class="add" @click="${() => { this.more = true; }}">
            ${icon('notes', 18)}<span>${this.t(this.costObjects.length ? 'more' : 'more_notes')}</span>
          </button>
        `}
      </div>
      <p class="left ${left ? 'off' : ''}" role="status">
        ${left ? this.t(left > 0 ? 'left' : 'too_much', { amount: money(left / 100) }) : nothing}
      </p>
      ${this.renderAlways(payment)}
      ${this.problem ? html`<p class="error" role="alert">${this.problem}</p>` : nothing}
    `;
  }

  render() {
    const { transaction: payment, rows } = this;
    if (!this.open || !payment) return nothing;
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <div>
          <h2 id="title">${i18n.t('table.split_transaction')}</h2>
          <div class="payment">
            <span>${titleOf(payment)} · ${formatDay(payment.date.slice(0, 10), todayHere())}</span>
            <strong>${this.total > 0 ? '+' : '−'}${money(this.total)}</strong>
          </div>
        </div>
        ${rows ? this.renderForm(payment, rows) : html`<p class="hint">${i18n.t('common.loading')}</p>`}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          ${this.isDivided ? html`
            <button type="button" class="btn text delete" ?disabled="${this.saving}" @click="${this.makeWhole}">${this.t('make_whole')}</button>
          ` : nothing}
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || !this.canSave}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [mobileUI, dialogStyles, css`
    @media (min-width: 601px) {
      .dialog { width: min(560px, calc(100vw - 32px)); }
    }
    p { margin: 0; }
    .payment { display: flex; justify-content: space-between; gap: 12px; margin-top: 4px; color: var(--md-sys-color-on-surface-variant); }
    .payment span { min-width: 0; overflow-wrap: anywhere; }
    .payment strong { font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; color: var(--md-sys-color-on-surface); }
    .parts { display: flex; flex-direction: column; gap: 12px; }
    .part { display: flex; flex-direction: column; gap: 8px; }
    .part + .part { padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .line { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 12px; align-items: end; }
    .line:has(.icon) { grid-template-columns: 120px minmax(0, 1fr) 40px; column-gap: 8px; }
    .field input[name='amount'] { font-variant-numeric: tabular-nums; }
    .share { display: flex; align-items: center; gap: 8px; font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .share select {
      flex: 1;
      min-width: 0;
      height: 36px;
      padding: 0 8px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 8px;
      background: var(--md-sys-color-surface-container-lowest);
      color: var(--md-sys-color-on-surface);
      font: 400 14px/18px 'Roboto', sans-serif;
    }
    .icon, .add { border: none; background: none; cursor: pointer; }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 44px;
      padding: 0;
      border-radius: 20px;
      color: var(--md-sys-color-on-surface-variant);
    }
    .below { display: flex; flex-wrap: wrap; gap: 4px 20px; }
    .add { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0; color: var(--md-sys-color-primary); font: 500 14px/20px 'Roboto', sans-serif; }
    .left:not(.off) { display: none; }
    .left.off { font-weight: 500; color: var(--md-sys-color-error); font-variant-numeric: tabular-nums; }
    .always { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border-radius: 16px; background: var(--md-sys-color-surface-container-low); }
    .check .hint { margin-top: 2px; }
    .delete { margin-inline-end: auto; color: var(--md-sys-color-error); }
    @media (max-width: 600px) {
      .line { grid-template-columns: 104px minmax(0, 1fr); }
      .line:has(.icon) { grid-template-columns: 104px minmax(0, 1fr) 40px; }
      .share select { height: 44px; }
      .btn { padding: 0 16px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'split-transaction-modal': SplitTransactionModal;
  }
}
