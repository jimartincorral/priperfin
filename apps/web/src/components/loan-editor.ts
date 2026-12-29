import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { loansApi, type Asset, type Loan, type LoanInput } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { monthsLater, monthText, rateText, termText } from '../utils/loans';
import { monthlyPayment } from '../utils/mortgage';
import { money } from '../utils/recurring';

/** The fields, as text while they are being typed. */
interface Form {
  name: string;
  /** From when it was signed, or from what is owed now. */
  from: 'start' | 'now';
  amount: string;
  firstPayment: string;
  term: string;
  unit: 'years' | 'months';
  /** The last payment is a larger one. */
  hasFinal: boolean;
  final: string;
  rate: string;
  variable: boolean;
  reviewMonths: string;
  firstReview: string;
  assetId: string;
}

const whole = (text: string) => Math.round(Number(text) || 0);

const formOf = (loan: Loan | 'new', assets: Asset[], loans: Loan[]): Form => {
  if (loan === 'new') {
    // The home, unless a loan already paid for it
    const home = assets.find((a) => a.kind === 'HOME' && !loans.some((l) => l.assetId === a.id));
    return {
      name: '', from: 'start', amount: '', firstPayment: '', term: '', unit: 'years', hasFinal: false, final: '', rate: '',
      variable: false, reviewMonths: '12', firstReview: '', assetId: home?.id ?? '',
    };
  }
  const years = loan.months % 12 === 0;
  return {
    name: loan.name,
    from: 'start',
    amount: String(loan.amount),
    firstPayment: loan.firstPayment,
    term: String(years ? loan.months / 12 : loan.months),
    unit: years ? 'years' : 'months',
    hasFinal: loan.finalPayment !== null,
    final: String(loan.finalPayment ?? ''),
    rate: String(loan.firstRate),
    variable: loan.reviewMonths !== null,
    reviewMonths: String(loan.reviewMonths ?? 12),
    firstReview: loan.firstReview ?? '',
    assetId: loan.assetId ?? '',
  };
};

/**
 * Dialog to add a loan or change its terms; a bottom sheet on phones. Open
 * while `editing` is a loan or `new`. Saves by itself, then fires `saved` with
 * its id; fires `close` when dismissed.
 */
@customElement('loan-editor')
export class LoanEditor extends LitElement {
  @property({ attribute: false }) editing: Loan | 'new' | null = null;
  @property({ attribute: false }) assets: Asset[] = [];
  @property({ attribute: false }) loans: Loan[] = [];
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

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('editing')) return;
    this.form = this.editing && formOf(this.editing, this.assets, this.loans);
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('editing') && this.editing) {
      (this.renderRoot.querySelector('input[name="name"]') as HTMLInputElement | null)?.focus();
    }
  }

  private patch(patch: Partial<Form>) {
    if (this.form) this.form = { ...this.form, ...patch };
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private get months(): number {
    const f = this.form;
    return f ? whole(f.term) * (f.unit === 'years' ? 12 : 1) : 0;
  }

  private async save() {
    const { form: f, editing } = this;
    if (!f || !editing || this.saving) return;
    this.saving = true;
    this.error = '';
    const input: LoanInput = {
      name: f.name.trim(),
      assetId: f.assetId || null,
      amount: Number(f.amount),
      firstPayment: f.firstPayment,
      months: this.months,
      rate: Number(f.rate),
      finalPayment: f.hasFinal ? Number(f.final) : null,
      reviewMonths: f.variable ? whole(f.reviewMonths) : null,
      firstReview: f.variable ? f.firstReview : null,
      followPayments: editing === 'new' ? false : editing.followPayments,
    };
    try {
      const { id } = editing === 'new'
        ? await loansApi.create(input)
        : (await loansApi.update(editing.id, input), editing);
      this.dispatchEvent(new CustomEvent('saved', { detail: id }));
    } catch (e: any) {
      this.error = `${i18n.t('loans.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  /** What these terms come to, so a typing mistake shows before it is saved. */
  private renderSum(f: Form) {
    const amount = Number(f.amount);
    const { months } = this;
    const final = f.hasFinal ? Number(f.final) : 0;
    if (!(amount > 0) || months < 1 || months > 600 || f.rate === '' || !f.firstPayment || final > amount) return nothing;
    const larger = final > 0 && months > 1;
    return html`<p class="hint" role="status">${i18n.t(larger ? 'loans.sum_final' : 'loans.sum', {
      payment: money(monthlyPayment(amount, Number(f.rate), months, final)),
      rate: rateText(Number(f.rate)),
      term: termText(larger ? months - 1 : months),
      final: money(final),
      end: monthText(monthsLater(f.firstPayment, months - 1)),
    })}</p>`;
  }

  render() {
    const f = this.form;
    if (!f) return nothing;
    const t = (k: string) => i18n.t(`loans.${k}`);
    const set = (key: keyof Form) => (e: Event) => this.patch({ [key]: (e.target as HTMLInputElement).value });
    const isNew = this.editing === 'new';
    const now = f.from === 'now';

    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${t(isNew ? 'add' : 'edit')}</h2>

        <label class="field">
          <span>${t('field_name')}</span>
          <input name="name" type="text" maxlength="120" required .value="${f.name}" @input="${set('name')}" />
          ${isNew ? html`<span class="hint">${t('field_name_hint')}</span>` : nothing}
        </label>

        ${isNew ? html`
          <div class="options" role="radiogroup" aria-label="${t('field_from')}">
            ${(['start', 'now'] as const).map((from) => html`
              <label class="check">
                <input type="radio" name="from" .checked="${f.from === from}"
                  @change="${() => this.patch({ from, unit: from === 'now' ? 'months' : 'years', term: '' })}" />
                <span>${t(`from_${from}`)}<span class="hint">${t(`from_${from}_hint`)}</span></span>
              </label>
            `)}
          </div>
        ` : nothing}

        <div class="pair">
          <label class="field">
            <span>${t(now ? 'field_owed_now' : 'field_amount')}</span>
            <input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required .value="${f.amount}" @input="${set('amount')}" />
          </label>
          <label class="field">
            <span>${t(now ? 'field_next_payment' : 'field_first_payment')}</span>
            <input name="firstPayment" type="date" required .value="${f.firstPayment}" @change="${set('firstPayment')}" />
          </label>
        </div>

        <div class="pair">
          <label class="field">
            <span>${t(now ? 'field_term_left' : 'field_term')}</span>
            <input name="term" type="number" inputmode="numeric" step="1" min="1" max="${f.unit === 'years' ? 50 : 600}" required
              .value="${f.term}" @input="${set('term')}" />
          </label>
          <label class="field">
            <span>${t('field_unit')}</span>
            <select name="unit" @change="${set('unit')}">
              <option value="years" ?selected="${f.unit === 'years'}">${t('unit_years')}</option>
              <option value="months" ?selected="${f.unit === 'months'}">${t('unit_months')}</option>
            </select>
          </label>
        </div>

        <div>
          <label class="check">
            <input type="checkbox" name="hasFinal" .checked="${f.hasFinal}"
              @change="${(e: Event) => this.patch({ hasFinal: (e.target as HTMLInputElement).checked })}" />
            <span>${t('final_larger')}<span class="hint">${t('final_larger_hint')}</span></span>
          </label>
          ${f.hasFinal ? html`
            <label class="field" style="margin-top: 10px">
              <span>${t('field_final')}</span>
              <input name="final" type="number" inputmode="decimal" step="0.01" min="0.01" max="${f.amount}" required .value="${f.final}" @input="${set('final')}" />
              <span class="hint">${t('field_final_hint')}</span>
            </label>
          ` : nothing}
        </div>

        <div class="pair">
          <label class="field">
            <span>${t(f.variable && !now ? 'field_first_rate' : 'field_rate')}</span>
            <input name="rate" type="number" inputmode="decimal" step="0.0001" min="0" max="50" required .value="${f.rate}" @input="${set('rate')}" />
          </label>
          <label class="field">
            <span>${t('field_kind')}</span>
            <select name="kind" @change="${(e: Event) => this.patch({ variable: (e.target as HTMLSelectElement).value === 'variable' })}">
              <option value="fixed" ?selected="${!f.variable}">${t('kind_fixed')}</option>
              <option value="variable" ?selected="${f.variable}">${t('kind_variable')}</option>
            </select>
          </label>
        </div>

        ${f.variable ? html`
          <div>
            <div class="pair">
              <label class="field">
                <span>${t('field_first_review')}</span>
                <input name="firstReview" type="date" required .value="${f.firstReview}" @change="${set('firstReview')}" />
              </label>
              <label class="field">
                <span>${t('field_review_months')}</span>
                <input name="reviewMonths" type="number" inputmode="numeric" step="1" min="1" max="120" required
                  .value="${f.reviewMonths}" @input="${set('reviewMonths')}" />
              </label>
            </div>
            <span class="hint" style="margin-top: 6px">${t('review_hint')}</span>
          </div>
        ` : nothing}

        ${this.assets.length ? html`
          <label class="field">
            <span>${t('field_asset')}</span>
            <select name="asset" @change="${set('assetId')}">
              <option value="" ?selected="${!f.assetId}">${t('asset_none')}</option>
              ${this.assets.map((a) => html`<option value="${a.id}" ?selected="${a.id === f.assetId}">${a.name}</option>`)}
            </select>
          </label>
        ` : nothing}

        ${this.renderSum(f)}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}

        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || !f.name.trim()}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = dialogStyles;
}

declare global {
  interface HTMLElementTagNameMap {
    'loan-editor': LoanEditor;
  }
}
