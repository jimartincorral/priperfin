import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  api,
  divisionsApi,
  exceptionalApi,
  suggestionsApi,
  type AcceptSuggestion,
  type CategoriseSuggestion,
  type CategorySuggestion,
  type DividedPayment,
  type DivideSuggestion,
  type DivisionSuggestion,
  type LoanSuggestion,
  type RuleSuggestion,
  type Suggestion,
  type Suggestions,
} from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import { monthOnly, nextMonth, toMonth } from '../utils/budgets';
import { costsLink } from '../utils/ownership';
import { formatDay, money } from '../utils/recurring';
import { splitsText } from '../utils/divisions';
import { countText, describe, doneText, newCategoryName, newRuleName, paidQuestion, type NamedCategory } from '../utils/suggestions';
import { titleOf } from '../utils/titles';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';
import './divide-earlier';
import './rule-editor';
import './split-transaction-modal';

export type SuggestionSection = 'savings' | 'investments' | 'loans' | 'assets' | 'cash' | 'names' | 'categorise' | 'divide' | 'exceptional' | 'rules' | 'budgets' | 'categories';
const SECTIONS: SuggestionSection[] = ['savings', 'investments', 'loans', 'assets', 'cash', 'names', 'categorise', 'divide', 'exceptional', 'rules', 'budgets', 'categories'];

type Group = CategoriseSuggestion | LoanSuggestion | DivideSuggestion;
/** One about several payments, which the user can pick from. */
const groupOf = (s: Suggestion): Group | null =>
  s.kind === 'categorise' || s.kind === 'loan-payments' || (s.kind === 'divide' && s.transactions.length > 1) ? s : null;

/**
 * What PriPerFin suggests, with the buttons to accept it or turn it down. The
 * Suggestions screen shows all of it, Rules and Categories the part that is
 * theirs. It loads and saves by itself; `changed` tells the screen around it
 * that something was accepted.
 */
@customElement('suggestion-list')
export class SuggestionList extends LitElement {
  @property({ attribute: false }) sections: SuggestionSection[] = SECTIONS;
  /** On another screen: one line that opens, and nothing at all when empty. */
  @property({ type: Boolean }) folded = false;
  /** Whether that line is open. */
  @property({ type: Boolean }) open = false;

  @state() isMobile = false;
  @state() private data: Suggestions | null = null;
  @state() private categories: NamedCategory[] = [];
  @state() private loadError = '';
  @state() private busy = false;
  /** The group whose transactions are listed, and those left out of it. */
  @state() private openKey: string | null = null;
  @state() private skipped = new Set<string>();
  /** Names typed for new categories, shops and people, by suggestion. */
  @state() private names: Record<string, string> = {};
  @state() private editing: RuleSuggestion | DivisionSuggestion | null = null;
  /** The payment the user divides by hand, or changes the parts of. */
  @state() private splitting: DividedPayment | null = null;
  @state() private costObjects: { id: string; name: string }[] = [];
  /** The new rule whose earlier payments the user picks from. */
  @state() private earlier: string | null = null;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`suggestions.${key}`, params);
  }

  async load() {
    try {
      const [data, categories] = await Promise.all([suggestionsApi.getAll(), api.get('/categories')]);
      this.data = data;
      this.categories = categories;
      this.loadError = '';
    } catch (e: any) {
      console.error('[Suggestions] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  private last: Promise<void> = Promise.resolve();

  /**
   * Sends an answer, then shows what is left after it. One after the other:
   * the buttons wait for that, but the toast's Undo can be pressed before.
   */
  private change(send: () => Promise<ToastDetail | void>) {
    this.last = this.last.then(() => this.answer(send));
    return this.last;
  }

  private async answer(send: () => Promise<ToastDetail | void>) {
    this.busy = true;
    try {
      const toast = await send();
      if (toast) this.notify(toast);
      this.dispatchEvent(new CustomEvent('changed'));
    } catch (e: any) {
      this.notify({ message: `${this.t('save_failed')}: ${e?.message ?? e}` });
    } finally {
      // Also after a failure: it may be because this page was out of date.
      await this.load();
      this.busy = false;
    }
  }

  private accept(list: Suggestion[], options: Omit<AcceptSuggestion, 'key'> = {}) {
    return this.change(async () => {
      const { categorised, divided = [], rules = [], exceptional = [] } = await suggestionsApi.accept(list.map((s) => ({ key: s.key, ...options })));
      const count = categorised.reduce((n, c) => n + c.transactionIds.length, 0) + divided.length;
      this.earlier = rules[0] ?? null;
      return {
        message: doneText(list[0], count),
        ...(count || exceptional.length
          ? {
              action: {
                label: this.t('undo'),
                run: () => void this.change(async () => {
                  if (categorised.length) await suggestionsApi.undoCategories(categorised);
                  if (divided.length) await divisionsApi.undo(divided);
                  for (const id of exceptional) await exceptionalApi.set(id, false);
                }),
              },
            }
          : {}),
      };
    });
  }

  private dismiss(s: Suggestion) {
    return this.change(async () => {
      await suggestionsApi.dismiss(s.key);
      return {
        message: s.kind === 'savings-division'
          ? i18n.t('savings.dismissed')
          : s.kind === 'divide'
            ? countText('left_whole', s.transactions.length)
            : this.t(s.kind.startsWith('budget-') ? 'dismissed_budget' : 'dismissed'),
        action: {
          label: this.t('undo'),
          run: () => void this.change(async () => { await suggestionsApi.dismiss(s.key, true); }),
        },
      };
    });
  }

  private acceptCategory(s: CategorySuggestion) {
    if (s.kind === 'category-merge') {
      const name = (id: string | null) => this.categories.find((c) => c.id === id)?.name ?? '';
      const question = this.t('category_merge_confirm', { from: name(s.fromId), into: name(s.intoId) });
      return window.confirm(question) ? this.accept([s]) : undefined;
    }
    const name = (this.names[s.key] ?? newCategoryName(s)).trim();
    return name ? this.accept([s], { name }) : undefined;
  }

  private async saveRule(rule: Record<string, unknown>) {
    this.editing = null;
    await this.change(async () => {
      const { id } = await api.post('/rules', rule);
      if (rule.parts) this.earlier = id;
      return { message: this.t('done_rule') };
    });
  }

  private async startSplitting(payment: DividedPayment) {
    if (!this.costObjects.length) {
      try {
        this.costObjects = (await api.get('/cost-objects')) ?? [];
      } catch (e) {
        console.error('[Suggestions] cost objects could not be loaded', e);
      }
    }
    // It is still whole; the window works out by itself what the rule says
    this.splitting = { ...payment, splits: null };
  }

  /** After something was changed in one of the windows, which said so themselves. */
  private reload() {
    return this.change(async () => undefined);
  }

  // ---- Rendering ----

  private button(label: string, run: () => unknown, main = false, disabled = false) {
    const cls = this.isMobile
      ? main ? 'm-btn short' : 'm-btn short outlined'
      : main ? 'd-btn small' : 'd-btn-outlined';
    return html`
      <button class="${cls}" ?disabled="${this.busy || disabled}" @click="${run}"><span>${label}</span></button>
    `;
  }

  private renderTransactions(s: Group) {
    const today = new Date().toISOString().slice(0, 10);
    return html`
      <ul class="transactions">
        ${s.transactions.map((x) => html`
          <li>
            <label>
              <input
                type="checkbox"
                .checked="${!this.skipped.has(x.id)}"
                @change="${() => {
                  const skipped = new Set(this.skipped);
                  if (!skipped.delete(x.id)) skipped.add(x.id);
                  this.skipped = skipped;
                }}" />
              <span class="day">${formatDay(x.date, today)}</span>
              <span class="what" title="${x.description}">${titleOf(x)}</span>
              <span class="mono">${x.amount > 0 ? '+' : '−'}${money(x.amount)}</span>
              ${'splits' in x && x.splits ? html`<span class="how">${splitsText(x.splits, this.categories)}</span>` : nothing}
            </label>
          </li>
        `)}
      </ul>
    `;
  }

  private nameInput(key: string, name: string, label: string, most: number) {
    return html`
      <input
        class="${this.isMobile ? 'm-field' : 'd-input'} name-input"
        aria-label="${this.t(label)}"
        placeholder="${this.t(label)}"
        maxlength="${most}"
        .value="${this.names[key] ?? name}"
        @input="${(e: Event) => {
          this.names = { ...this.names, [key]: (e.target as HTMLInputElement).value };
        }}" />
    `;
  }

  private renderActions(s: Suggestion) {
    const no = this.button(this.t(s.kind === 'divide' ? 'divide_leave' : 'dismiss'), () => this.dismiss(s));
    const group = groupOf(s);
    if (group) {
      const all = group.transactions.length;
      const picked = group.transactions.filter((x) => !this.skipped.has(x.id)).map((x) => x.id);
      const some = this.openKey === s.key && picked.length < all;
      return html`
        ${this.button(
          some ? this.t('accept_some', { n: picked.length }) : this.t(s.kind === 'divide' ? 'divide_do' : 'accept'),
          () => this.accept([s], some ? { transactionIds: picked } : {}),
          true,
          some && picked.length === 0,
        )}
        ${no}
      `;
    }
    switch (s.kind) {
      case 'categorise':
      case 'loan-payments':
        return nothing;
      case 'divide': {
        const [payment] = s.transactions;
        return html`
          ${payment.splits ? this.button(this.t('divide_do'), () => this.accept([s]), true) : nothing}
          ${this.button(this.t(payment.splits ? 'divide_change' : 'divide_by_hand'), () => this.startSplitting(payment), !payment.splits)}
          ${no}
        `;
      }
      case 'loan-repayment':
        return html`
          ${this.button(i18n.t('loans.effect_lower'), () => this.accept([s], { repayment: 'LOWER' }), true)}
          ${this.button(i18n.t('loans.effect_shorter'), () => this.accept([s], { repayment: 'SOONER' }), true)}
          ${this.button(i18n.t(s.repayment.from === 'typed' ? 'loans.question_leave' : 'loans.question_no'), () => this.dismiss(s))}
        `;
      case 'rule-new':
      case 'rule-divide':
        return html`
          ${this.button(this.t('rule_create'), () => this.accept([s], { name: newRuleName(s, this.categories) }), true)}
          ${this.button(this.t('rule_edit'), () => { this.editing = s; })}
          ${no}
        `;
      case 'rule-automatic':
        return html`${this.button(this.t('rule_automatic_do'), () => this.accept([s]), true)}${no}`;
      case 'rule-category':
      case 'rule-parts':
        return html`${this.button(this.t('rule_category_do'), () => this.accept([s]), true)}${no}`;
      case 'rule-corrected':
      case 'rule-unused':
        return html`${this.button(this.t('rule_off_do'), () => this.accept([s]), true)}${no}`;
      case 'budget-new':
      case 'budget-raise':
      case 'budget-lower':
      case 'budget-yearly': {
        const now = new Date();
        const month = toMonth(now.getUTCFullYear(), now.getUTCMonth() + 1);
        const from = (m: string) => this.t('budget_from', { month: monthOnly(m) });
        return html`
          ${this.button(from(month), () => this.accept([s], { from: 'this' }), true)}
          ${this.button(from(nextMonth(month)), () => this.accept([s], { from: 'next' }))}
          ${no}
        `;
      }
      case 'savings-division':
        return html`
          ${this.button(i18n.t('savings.divide'), () => this.accept([s]), true)}
          <a class="${this.isMobile ? 'm-btn short outlined' : 'd-btn-outlined'}" href="goals">
            <span>${this.t('savings_change')}</span>
          </a>
          ${this.button(i18n.t('savings.not_now'), () => this.dismiss(s))}
        `;
      case 'goal-new':
        return html`${this.button(this.t('goal_new_do'), () => this.accept([s]), true)}${no}`;
      case 'goal-paid': {
        const { saved } = paidQuestion(s);
        const answer = (key: string, fromSavings: boolean, main: boolean) =>
          this.button(i18n.t(`goal_payments.${key}`), () => this.accept([s], { fromSavings }), main);
        return saved > 0
          ? html`${answer('yes', true, true)}${answer('no', false, false)}`
          : answer('keep', false, true);
      }
      case 'exceptional':
        return html`${this.button(this.t('exceptional_do'), () => this.accept([s]), true)}${no}`;
      case 'investment-payment':
        return html`${this.button(this.t('accept'), () => this.accept([s]), true)}${no}`;
      case 'asset-costs':
        return html`
          ${this.button(this.t('accept'), () => this.accept([s]), true)}
          <a class="${this.isMobile ? 'm-btn short outlined' : 'd-btn-outlined'}" href="${costsLink(s.assetId, true)}">
            <span>${this.t('asset_costs_choose')}</span>
          </a>
          ${no}
        `;
      case 'cash-wallet':
        return html`
          <a class="${this.isMobile ? 'm-btn short' : 'd-btn small'}" href="cash?setup"><span>${this.t('cash_do')}</span></a>
          ${no}
        `;
      case 'category-merge':
        return html`${this.button(this.t('category_merge_do'), () => this.acceptCategory(s), true)}${no}`;
      case 'payee-new': {
        const name = (this.names[s.key] ?? s.name).trim();
        return html`
          ${this.nameInput(s.key, s.name, 'names_name', 80)}
          ${this.button(this.t('names_do'), () => this.accept([s], { name }), true, !name)}
          ${no}
        `;
      }
      default:
        return html`
          ${this.nameInput(s.key, newCategoryName(s), 'category_name', 60)}
          ${this.button(
            this.t('category_create'),
            () => this.acceptCategory(s),
            true,
            !(this.names[s.key] ?? newCategoryName(s)).trim(),
          )}
          ${no}
        `;
    }
  }

  private renderSuggestion(s: Suggestion) {
    const { icon: emoji, title, detail } = describe(s, this.categories);
    const open = this.openKey === s.key;
    const group = groupOf(s);
    return html`
      <li class="suggestion">
        <span class="emoji" aria-hidden="true">${emoji}</span>
        <div class="text">
          <div class="title">${title}</div>
          <p class="muted">
            ${detail}
            ${group ? html`
              <button
                class="toggle"
                aria-expanded="${open}"
                title="${this.t('show_payments')}"
                @click="${() => { this.openKey = open ? null : s.key; this.skipped = new Set(); }}">
                ${countText('payments', group.transactions.length)}${icon(open ? 'expand_less' : 'expand_more', 16)}
              </button>
            ` : nothing}
          </p>
          ${group && open ? this.renderTransactions(group) : nothing}
        </div>
        <div class="acts">${this.renderActions(s)}</div>
      </li>
    `;
  }

  private renderSection(section: SuggestionSection) {
    const list: Suggestion[] = this.data![section];
    if (!list.length) return nothing;
    return html`
      <section>
        ${this.sections.length > 1 ? html`
          <div class="head">
            <h2>${this.t(`section_${section}`)}</h2>
            ${(section === 'categorise' || section === 'investments') && list.length > 1
              ? this.button(this.t('accept_all'), () => this.accept(list))
              : nothing}
          </div>
        ` : nothing}
        <ul>${list.map((s) => this.renderSuggestion(s))}</ul>
      </section>
    `;
  }

  private get count() {
    return this.sections.reduce((n, s) => n + (this.data?.[s].length ?? 0), 0);
  }

  protected updated() {
    // Out of the way, margins and gaps included, with nothing to show.
    this.toggleAttribute('hidden', this.folded && !this.count && !this.splitting && !this.earlier);
  }

  private renderList() {
    const card = this.isMobile ? 'm-card' : 'd-panel';
    const sections = this.sections.filter((s) => this.data![s].length);
    if (!this.folded) {
      return sections.map((s) => html`<div class="${card}">${this.renderSection(s)}</div>`);
    }
    return html`
      <div class="${card}">
        <button class="bar" aria-expanded="${this.open}" @click="${() => { this.open = !this.open; }}">
          ${icon('lightbulb', 20)}
          <span>${countText('waiting', this.count)}</span>
          ${icon(this.open ? 'expand_less' : 'expand_more', 20)}
        </button>
        ${this.open ? sections.map((s) => this.renderSection(s)) : nothing}
      </div>
    `;
  }

  /** Always there, so that an undo is heard after they closed. */
  private renderWindows() {
    return html`
      <split-transaction-modal
        ?open="${!!this.splitting}"
        .transaction="${this.splitting}"
        .categories="${this.categories}"
        .costObjects="${this.costObjects}"
        @close="${() => { this.splitting = null; }}"
        @save="${(e: CustomEvent) => {
          this.splitting = null;
          this.earlier = e.detail.ruleId;
          void this.reload();
        }}"
        @changed="${this.reload}">
      </split-transaction-modal>
      <divide-earlier
        quiet
        .rule="${this.earlier}"
        .categories="${this.categories}"
        @close="${() => { this.earlier = null; }}"
        @done="${() => { this.earlier = null; void this.reload(); }}"
        @changed="${this.reload}">
      </divide-earlier>
    `;
  }

  render() {
    return html`${this.renderContent()}${this.renderWindows()}`;
  }

  private renderContent() {
    if (this.loadError) return this.folded ? nothing : html`<p class="error">${this.loadError}</p>`;
    if (!this.data) return this.folded ? nothing : html`<p class="muted">${i18n.t('common.loading')}</p>`;
    if (!this.count) {
      return this.folded ? nothing : html`
        <div class="empty">
          ${icon('check_circle', 32)}
          <strong>${this.t('empty_title')}</strong>
          <span>${this.t('empty_body')}</span>
        </div>
      `;
    }
    return html`
      <div class="sections">${this.renderList()}</div>
      ${this.editing ? html`
        <rule-editor
          .rule="${{
            name: newRuleName(this.editing, this.categories),
            conditionsJson: this.editing.conditionsJson,
            ...('parts' in this.editing ? { parts: this.editing.parts } : { categoryId: this.editing.categoryId }),
            mode: 'AUTO_APPLY',
          }}"
          .categories="${this.categories}"
          @save="${(e: CustomEvent) => this.saveRule(e.detail)}"
          @cancel="${() => { this.editing = null; }}">
        </rule-editor>
      ` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    :host([hidden]) { display: none; }
    p, h2, ul { margin: 0; padding: 0; }
    ul { list-style: none; }
    h2 { font: 500 16px/24px 'Roboto', sans-serif; }
    .sections { display: flex; flex-direction: column; gap: 16px; }
    .sections > .d-panel { height: auto; overflow: visible; }
    .d-btn { border: none; }
    .acts a { text-decoration: none; }
    .acts a, .acts button, .head button { flex-shrink: 0; white-space: nowrap; }
    .bar {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 48px;
      padding: 0 20px;
      border: none;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 500 14px/20px 'Roboto', sans-serif;
      text-align: start;
      cursor: pointer;
    }
    .bar span:nth-child(2) { flex: 1; }
    .bar .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .bar + section .head { border-top: 1px solid var(--md-sys-color-outline-variant); }
    section + section .head { border-top: 1px solid var(--md-sys-color-outline-variant); }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; padding: 12px 20px 8px; }
    .suggestion {
      display: grid;
      grid-template-columns: 24px minmax(0, 1fr) auto;
      gap: 4px 14px;
      align-items: center;
      padding: 12px 20px;
      border-top: 1px solid var(--md-sys-color-outline-variant);
    }
    .emoji { font-size: 18px; line-height: 1; text-align: center; }
    .title { font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .acts { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
    .name-input { width: 180px; }
    .toggle {
      display: inline-flex;
      align-items: center;
      padding: 0;
      border: none;
      background: none;
      color: var(--md-sys-color-primary);
      font: 500 13px/18px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .transactions { margin-top: 8px; max-height: 260px; overflow-y: auto; }
    .transactions label { display: grid; grid-template-columns: 20px 84px minmax(0, 1fr) auto; gap: 8px; align-items: center; padding: 4px 0; cursor: pointer; }
    .transactions input { margin: 0; accent-color: var(--md-sys-color-primary); }
    .how { grid-column: 2 / -1; font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .day { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 13px/18px 'Roboto', sans-serif; }
    .mono { font: 500 13px/18px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 48px 24px;
      text-align: center;
      color: var(--md-sys-color-on-surface-variant);
      text-wrap: pretty;
    }
    .empty strong { font: 500 16px/24px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .empty span:last-child { max-width: 420px; }

    @media (max-width: 1000px) {
      .suggestion { grid-template-columns: 24px minmax(0, 1fr); align-items: start; }
      .acts { grid-column: 2; justify-content: flex-start; margin-top: 6px; }
    }
    @media (max-width: 600px) {
      .head { padding: 0 0 8px; }
      .bar { padding: 0; margin: -8px 0; }
      .bar[aria-expanded='true'] { margin-bottom: 8px; }
      section .head:not(:first-child), .bar + section .head, section + section .head { padding-top: 12px; }
      .suggestion { padding: 12px 0; gap: 4px 10px; }
      .acts { grid-column: 1 / -1; }
      .name-input { width: 100%; }
      .transactions label { grid-template-columns: 20px 56px minmax(0, 1fr) auto; min-height: 32px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'suggestion-list': SuggestionList;
  }
}
