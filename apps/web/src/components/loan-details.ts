import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { loansApi, type Asset, type Loan, type LoanChange, type LoanPayment, type RepaymentEffect, type RepaymentQuestion } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { icon, mobileUI } from '../styles/mobile-ui';
import {
  changeText, debtPoints, effectText, monthText, ownShare, questionText, rateText, reviewDue, reviewText, termText,
} from '../utils/loans';
import { formatDay, money, todayHere } from '../utils/recurring';
import { titleOf } from '../utils/titles';
import { signedMoney } from '../utils/trends';
import { likelyRows, paymentRows, paymentRowStyles, PaymentSearch } from './payment-rows';
import './early-repayment';
import './payment-goal';
import './time-chart';

type ChangeKind = 'RATE' | 'EXTRA' | 'BALANCE';

interface ChangeForm {
  kind: ChangeKind;
  day: string;
  figure: string;
  /** Null until they choose: neither is more likely than the other. */
  shorter: boolean | null;
  months: string;
}

/**
 * One loan: how it stands, how it goes on, what repaying early would save, its
 * payments and what has changed. Saves by itself, then fires `changed`; fires
 * `edit` for its terms.
 */
@customElement('loan-details')
export class LoanDetails extends LitElement {
  @property({ attribute: false }) loan!: Loan;
  /** All of them: a home can have more than one. */
  @property({ attribute: false }) loans: Loan[] = [];
  @property({ attribute: false }) assets: Asset[] = [];
  @state() private error = '';
  @state() private busy = false;
  @state() private form: ChangeForm | null = null;

  private search = new PaymentSearch(
    this,
    (text) => loansApi.searchPayments(this.loan.id, text),
    (e) => { this.error = `${this.t('load_failed')}: ${e?.message ?? e}`; },
  );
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
    if (!changed.has('loan')) return;
    if (changed.get('loan') && changed.get('loan')!.id !== this.loan.id) {
      this.search.reset();
      this.form = null;
      this.error = '';
    } else if (this.search.found) {
      void this.search.run();
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`loans.${key}`, params);
  }

  private async change(save: () => Promise<unknown>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = '';
    try {
      await save();
      return true;
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
      return false;
    } finally {
      this.busy = false;
      this.dispatchEvent(new CustomEvent('changed'));
    }
  }

  private open(kind: ChangeKind) {
    const { nextReview } = this.loan;
    this.form = {
      kind,
      // A bank tells the next rate before it applies
      day: kind === 'RATE' && nextReview ? nextReview : todayHere(),
      figure: '',
      shorter: null,
      months: '',
    };
    void this.updateComplete.then(() => (this.renderRoot.querySelector('input[name="figure"]') as HTMLInputElement | null)?.focus());
  }

  private complete(f: ChangeForm): boolean {
    return f.figure !== '' && f.day !== '' && (f.kind !== 'EXTRA' || f.shorter !== null);
  }

  private answer(id: string, answer: RepaymentEffect | 'NO') {
    return this.change(() => loansApi.answerRepayment(this.loan.id, id, answer));
  }

  private async saveChange() {
    const { form: f, loan } = this;
    if (!f || !this.complete(f)) return;
    const amount = Number(f.figure);
    const change = f.kind === 'RATE'
      ? { kind: f.kind, day: f.day, rate: amount }
      : f.kind === 'EXTRA'
        ? { kind: f.kind, day: f.day, amount, shorter: f.shorter! }
        : { kind: f.kind, day: f.day, amount, ...(f.months ? { months: Number(f.months) } : {}) };
    if (await this.change(() => loansApi.setChange(loan.id, change))) this.form = null;
  }

  private follow(followPayments: boolean) {
    const l = this.loan;
    return this.change(() => loansApi.update(l.id, {
      name: l.name,
      assetId: l.assetId,
      amount: l.amount,
      firstPayment: l.firstPayment,
      months: l.months,
      rate: l.firstRate,
      finalPayment: l.finalPayment,
      reviewMonths: l.reviewMonths,
      firstReview: l.firstReview,
      followPayments,
    }));
  }

  private async deleteLoan() {
    if (!window.confirm(this.t('delete_confirm', { name: this.loan.name }))) return;
    await this.change(() => loansApi.remove(this.loan.id));
  }

  render() {
    if (!this.loan) return nothing;
    return html`
      <div class="grid">
        <div class="column">
          ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
          ${this.renderQuestions()}
          ${this.renderStanding()}
          ${this.loan.next ? html`<early-repayment .loan="${this.loan}"></early-repayment>` : nothing}
        </div>
        <div class="column">
          ${this.renderPayments()}
          ${this.renderChanges()}
        </div>
      </div>
    `;
  }

  /** Early repayments nobody has said the effect of. */
  private renderQuestions() {
    const { questions } = this.loan;
    if (!questions.length) return nothing;
    const today = todayHere();
    const way = (q: RepaymentQuestion, effect: RepaymentEffect) => html`
      <button class="answer" ?disabled="${this.busy}" @click="${() => this.answer(q.id, effect)}">
        <strong>${this.t(effect === 'SOONER' ? 'effect_shorter' : 'effect_lower')}</strong>
        <span>${effectText(q, effect)}</span>
        ${q.guess === effect ? html`<span class="fits">${icon('check', 16)}${this.t('question_fits')}</span>` : nothing}
      </button>
    `;
    return html`
      <section class="d-panel questions">
        <h2>${this.t(questions.length === 1 ? 'questions_title_one' : 'questions_title', { count: questions.length })}</h2>
        ${questions.map((q) => html`
          <div class="question" role="group" aria-label="${questionText(q, today)}">
            <p>${questionText(q, today)}</p>
            ${titleOf(q) ? html`<p class="muted">${titleOf(q)}${q.accountName ? ` · ${q.accountName}` : ''}</p>` : nothing}
            <div class="answers">${way(q, 'LOWER')}${way(q, 'SOONER')}</div>
            <button class="d-btn-text" ?disabled="${this.busy}" @click="${() => this.answer(q.id, 'NO')}">
              ${this.t(q.from === 'typed' ? 'question_leave' : 'question_no')}
            </button>
          </div>
        `)}
      </section>
    `;
  }

  private renderStanding() {
    const l = this.loan;
    const today = todayHere();
    const asset = this.assets.find((a) => a.id === l.assetId);
    const own = asset && ownShare(asset, this.loans);
    const review = reviewDue([l], today);
    const stat = (label: string, value: unknown) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
    return html`
      <section class="d-panel">
        <div>
          <h2>${l.name}</h2>
          <p class="headline"><strong>${money(l.owed)}</strong> <span>${this.t(l.next ? 'owed' : 'paid_off_title')}</span></p>
          ${l.next ? html`
            <p class="muted">${this.t('next_payment', {
              amount: money(l.next.amount),
              date: formatDay(l.next.due, today),
              interest: money(l.next.interest),
              debt: money(l.next.principal),
            })}</p>
          ` : nothing}
          ${own ? html`
            <p class="muted">${own.own >= 0
              ? this.t('own_share', { name: asset!.name, worth: money(asset!.worth), own: money(own.own), percent: own.percent })
              : this.t('own_less', { name: asset!.name, worth: money(asset!.worth), less: money(own.own) })}</p>
          ` : nothing}
        </div>

        ${review ? html`
          <div class="notice">
            ${icon('percent', 20)}
            <span>${reviewText(l, today)}</span>
            <button class="d-btn-text" @click="${() => this.open('RATE')}">${this.t('change_add_rate')}</button>
          </div>
        ` : nothing}

        <dl>
          ${l.next ? html`
            ${stat(this.t('stat_end'), monthText(l.endsOn!))}
            ${stat(this.t('stat_left'), termText(l.paymentsLeft))}
            ${l.finalPayment ? stat(this.t('stat_final'), money(l.lastAmount)) : nothing}
            ${stat(this.t('stat_interest_left'), money(l.interestLeft))}
          ` : nothing}
          ${stat(this.t('stat_interest_paid'), money(l.interestPaid))}
          ${stat(this.t('stat_repaid'), money(l.repaid))}
          ${l.next ? stat(
            this.t(l.reviewMonths ? 'stat_rate_variable' : 'stat_rate_fixed'),
            html`${rateText(l.rate)}${l.nextReview ? html`<span class="muted after">${this.t('review_on', { date: formatDay(l.nextReview, today) })}</span>` : nothing}`,
          ) : nothing}
        </dl>

        ${l.finalPayment && l.next ? html`<payment-goal kind="loan" .for="${l.id}"></payment-goal>` : nothing}

        ${l.years.length > 1 ? html`
          <time-chart
            kind="line"
            .points="${debtPoints(l, today)}"
            .money="${signedMoney}"
            label="${this.t('chart_label')}"
            valueLabel="${this.t('chart_value')}"></time-chart>
        ` : nothing}

        <div class="acts">
          <button class="d-btn-text" @click="${() => this.dispatchEvent(new CustomEvent('edit'))}">${icon('edit', 18)}<span>${this.t('edit_short')}</span></button>
          <button class="d-btn-text destructive" ?disabled="${this.busy}" @click="${this.deleteLoan}">${icon('delete', 18)}<span>${this.t('delete')}</span></button>
        </div>
      </section>
    `;
  }

  /** What was paid, and how much of it was interest. */
  private paid(p: LoanPayment) {
    const note = p.kind === 'unknown'
      ? this.t('payment_unknown')
      : p.kind === 'extra'
        ? this.t('payment_extra')
        : this.t('payment_interest', { amount: money(p.interest) });
    return html`<span class="paid"><span>${money(p.amount)}</span><span class="muted">${note}</span></span>`;
  }

  private renderPayments() {
    const l = this.loan;
    const today = todayHere();
    return html`
      <section class="d-panel">
        <div>
          <h2>${this.t('payments')}</h2>
          <p class="muted">${this.t('payments_hint')}</p>
        </div>
        ${likelyRows({
          words: 'loans',
          today,
          busy: this.busy,
          likely: l.likely,
          figure: (p) => money(p.amount),
          add: (ids) => this.change(() => loansApi.addPayments(l.id, ids)),
          dismiss: (ids) => this.change(() => loansApi.dismissPayments(l.id, ids)),
        })}
        ${l.payments.length ? html`
          <label class="check">
            <input type="checkbox" .checked="${live(l.followPayments)}" ?disabled="${this.busy}"
              @change="${(e: Event) => this.follow((e.target as HTMLInputElement).checked)}" />
            <span>${this.t('follow')}<span class="muted after">${this.t('follow_hint')}</span></span>
          </label>
        ` : nothing}
        <div>
          ${paymentRows({
            words: 'loans',
            today,
            busy: this.busy,
            payments: l.payments,
            search: this.search,
            figure: (p) => this.paid(p),
            foundFigure: (p) => money(p.amount),
            add: (ids) => this.change(() => loansApi.addPayments(l.id, ids)),
            remove: (id) => this.change(() => loansApi.removePayment(l.id, id)),
          })}
        </div>
      </section>
    `;
  }

  /** What was typed in, and the early repayments among the payments. */
  private get allChanges(): { change: LoanChange; typed: boolean }[] {
    const { changes, payments } = this.loan;
    return [
      ...changes.map((change) => ({ change, typed: true })),
      ...payments.filter((p) => p.answer).map(({ id, day, amount, answer }) => ({
        change: { id, day, kind: 'EXTRA' as const, amount: Math.abs(amount), shorter: answer === 'SOONER' },
        typed: false,
      })),
    ].sort((a, b) => b.change.day.localeCompare(a.change.day));
  }

  private renderChanges() {
    const l = this.loan;
    const today = todayHere();
    const changes = this.allChanges;
    const kinds: [ChangeKind, string, string][] = [
      ['EXTRA', 'change_add_extra', 'savings'],
      ['RATE', 'change_add_rate', 'percent'],
      ['BALANCE', 'change_add_balance', 'account_balance'],
    ];
    return html`
      <section class="d-panel">
        <div>
          <h2>${this.t('changes')}</h2>
          <p class="muted">${this.t('changes_hint')}</p>
        </div>
        ${this.form ? this.renderChangeForm(this.form) : html`
          <div class="acts">
            ${kinds.map(([kind, label, glyph]) => html`
              <button class="d-btn-tonal" @click="${() => this.open(kind)}">${icon(glyph, 18)}<span>${this.t(label)}</span></button>
            `)}
          </div>
        `}
        ${changes.length ? html`
          <ul>
            ${changes.map(({ change: c, typed }) => html`
              <li>
                <span class="what">
                  <span>${changeText(c)}</span>
                  <span class="muted">${formatDay(c.day, today)}</span>
                  ${c.kind === 'EXTRA' ? html`
                    <button class="switch" ?disabled="${this.busy}" @click="${() => this.answer(c.id, c.shorter ? 'LOWER' : 'SOONER')}">
                      ${this.t(c.shorter ? 'effect_to_lower' : 'effect_to_sooner')}
                    </button>
                  ` : nothing}
                </span>
                ${typed ? html`<button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('change_remove')}" aria-label="${this.t('change_remove')}: ${changeText(c)}"
                  @click="${() => this.change(() => loansApi.removeChange(l.id, c.id))}">${icon('delete', 18)}</button>` : nothing}
              </li>
            `)}
          </ul>
        ` : nothing}
      </section>
    `;
  }

  private renderChangeForm(f: ChangeForm) {
    const set = (key: 'day' | 'figure' | 'months') => (e: Event) => { this.form = { ...f, [key]: (e.target as HTMLInputElement).value }; };
    const kind = f.kind.toLowerCase();
    return html`
      <form @submit="${(e: Event) => { e.preventDefault(); void this.saveChange(); }}">
        <h3>${this.t(`change_add_${kind}`)}</h3>
        <div class="fields">
          <label>
            <span class="label">${this.t(`change_figure_${kind}`)}</span>
            <input class="d-input" name="figure" type="number" inputmode="decimal" required min="0"
              step="${f.kind === 'RATE' ? '0.0001' : '0.01'}" max="${f.kind === 'RATE' ? '50' : ''}"
              .value="${f.figure}" @input="${set('figure')}" />
          </label>
          <label>
            <span class="label">${this.t(f.kind === 'RATE' ? 'change_day_from' : 'change_day')}</span>
            <input class="d-input" name="day" type="date" required min="${this.loan.startsOn}" max="${f.kind === 'RATE' ? '' : todayHere()}"
              .value="${f.day}" @change="${set('day')}" />
          </label>
          ${f.kind === 'BALANCE' ? html`
            <label>
              <span class="label">${this.t('change_months')}</span>
              <input class="d-input" name="months" type="number" inputmode="numeric" step="1" min="1" max="600"
                .value="${f.months}" @input="${set('months')}" />
            </label>
          ` : nothing}
          ${f.kind === 'EXTRA' ? html`
            <div class="wide" role="radiogroup" aria-label="${this.t('change_effect')}">
              <span class="label">${this.t('change_effect')}</span>
              ${[false, true].map((shorter) => html`
                <label class="check">
                  <input type="radio" name="shorter" .checked="${f.shorter === shorter}" @change="${() => { this.form = { ...f, shorter }; }}" />
                  <span>${this.t(shorter ? 'effect_shorter' : 'effect_lower')}</span>
                </label>
              `)}
            </div>
          ` : nothing}
          <p class="muted wide">${this.t(`change_hint_${kind}`)}</p>
        </div>
        <div class="acts">
          <button class="d-btn small" ?disabled="${this.busy || !this.complete(f)}">${i18n.t('common.save')}</button>
          <button type="button" class="d-btn-text" @click="${() => { this.form = null; }}">${i18n.t('common.cancel')}</button>
        </div>
      </form>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, paymentRowStyles, css`
    .grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
    .column { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    .notice { display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 14px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
    .notice span:nth-child(2) { flex: 1; min-width: 0; text-wrap: pretty; }
    .after { display: block; }
    .paid { display: flex; flex-direction: column; align-items: flex-end; }
    .paid .muted { font: 400 12px/16px 'Roboto', sans-serif; }
    form { display: flex; flex-direction: column; gap: 12px; padding: 14px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
    li .what { font: 400 14px/20px 'Roboto', sans-serif; padding: 4px 0; }
    .label { font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .switch { align-self: flex-start; padding: 2px 0; background: none; color: var(--md-sys-color-primary); font: 500 13px/20px 'Roboto', sans-serif; text-align: left; cursor: pointer; }
    .questions { background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    .questions .muted { color: inherit; }
    .question { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
    .question + .question { padding-top: 14px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .question p { text-wrap: pretty; overflow-wrap: anywhere; }
    .question .d-btn-text { margin-left: -12px; color: inherit; }
    .answers { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; width: 100%; margin-top: 6px; }
    .answer {
      display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 12px; text-align: left; cursor: pointer;
      background: var(--md-sys-color-surface); color: var(--md-sys-color-on-surface); font: 400 13px/18px 'Roboto', sans-serif;
    }
    .answer:hover { box-shadow: inset 0 0 0 2px var(--md-sys-color-primary); }
    .answer strong { font: 500 14px/20px 'Roboto', sans-serif; }
    .answer:disabled { opacity: 0.6; cursor: default; }
    .fits { display: flex; align-items: center; gap: 4px; margin-top: 4px; font-weight: 500; }
    @media (min-width: 1100px) { .grid { grid-template-columns: minmax(0, 1fr) 400px; } }
    @media (max-width: 600px) {
      .grid, .column { gap: 12px; }
      .notice { flex-wrap: wrap; padding: 12px 14px; }
      .notice .d-btn-text { margin-left: 18px; }
      .switch { min-height: 44px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'loan-details': LoanDetails;
  }
}
