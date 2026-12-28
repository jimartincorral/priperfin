import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { api, bankCheckApi, type BankCheck, type BankCheckCause, type BankCheckTransaction } from '../api/client';
import { NOTIFY_EVENT, type ToastDetail } from '../components/app-toast';
import { i18n } from '../i18n/i18n';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import {
  balanceText,
  causeText,
  differenceText,
  expensesLink,
  ownBalance,
  plain,
  searchText,
  signed,
  sinceText,
  syncNotice,
} from '../utils/bank-check';
import { formatDay, money } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';

const SETTINGS = 'settings?section=bankSync';

/** Every bank-linked account next to what its bank says, and what to do about it. */
@customElement('view-bank-check')
export class ViewBankCheck extends LitElement {
  @state() private checks: BankCheck[] | null = null;
  @state() private loadError = '';
  @state() private busy = false;
  @state() isMobile = false;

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
    return i18n.t(`bank_check.${key}`, params);
  }

  private async load() {
    try {
      this.checks = await bankCheckApi.getAll();
      this.loadError = '';
    } catch (e: any) {
      console.error('[BankCheck] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  /** Makes a change, then shows the accounts as they are after it. */
  private async change(send: () => Promise<BankCheck[] | void>, toast?: ToastDetail) {
    if (this.busy) return;
    this.busy = true;
    try {
      const checks = await send();
      if (checks) this.checks = checks;
      else await this.load();
      if (toast) this.notify(toast);
    } catch (e: any) {
      this.notify({ message: `${this.t('save_failed')}: ${e?.message ?? e}` });
      // It may be because this page was out of date.
      await this.load();
    } finally {
      this.busy = false;
    }
  }

  private correctStart(c: BankCheck, corrected: number) {
    return this.change(
      () => bankCheckApi.correctStart(c.accountId, c.balance.difference),
      { message: this.t('start_done', { amount: plain(corrected) }) },
    );
  }

  private ignore(c: BankCheck) {
    return this.change(() => bankCheckApi.ignore(c.accountId, c.balance.difference), {
      message: this.t('ignore_done'),
      action: { label: this.t('undo'), run: () => void this.reportAgain(c) },
    });
  }

  private reportAgain(c: BankCheck) {
    return this.change(() => bankCheckApi.ignore(c.accountId, null));
  }

  private moveHere(c: BankCheck, tx: BankCheckTransaction) {
    return this.change(
      async () => { await api.patch(`/transactions/${tx.id}`, { accountId: c.accountId }); },
      { message: this.t('moved', { account: c.accountName }) },
    );
  }

  private goToExpenses() {
    window.location.href = new URL(getAppBasePath(document.baseURI), window.location.origin).href;
  }

  // ---- Rendering ----

  private get today() {
    return new Date().toISOString().slice(0, 10);
  }

  private button(label: string, run: () => unknown, main = false) {
    const cls = this.isMobile
      ? main ? 'm-btn short' : 'm-btn short outlined'
      : main ? 'd-btn small' : 'd-btn-outlined';
    return html`<button class="${cls}" ?disabled="${this.busy}" @click="${run}"><span>${label}</span></button>`;
  }

  /** The headline for how the two compare: a glyph, a line and what it means. */
  private verdict(c: BankCheck): { glyph: string; tone: string; title: string; body: string } {
    const { state, difference, bank } = c.balance;
    const amount = money(difference);
    switch (state) {
      case 'MATCH':
        return { glyph: 'check_circle', tone: 'good', title: this.t('match'), body: '' };
      case 'OFF':
        return { glyph: 'error', tone: 'bad', title: differenceText(c), body: sinceText(c, this.today) };
      case 'CHECKING':
        return { glyph: 'schedule', tone: '', title: this.t('checking', { amount }), body: this.t('checking_body') };
      case 'IGNORED':
        return { glyph: 'notifications_off', tone: '', title: this.t('ignored', { amount }), body: '' };
      default:
        return bank === null
          ? { glyph: 'help', tone: '', title: this.t('unknown'), body: this.t('unknown_body') }
          : {
              glyph: 'help',
              tone: '',
              title: this.t('unknown_card'),
              body: this.t('unknown_card_body', { amount: plain(bank) }),
            };
    }
  }

  private renderSync(c: BankCheck) {
    const notice = syncNotice(c, this.today);
    if (!notice) return nothing;
    const failed = c.sync.state === 'FAILED';
    return html`
      <div class="notice ${notice.tone}">
        ${icon(failed ? 'sync_problem' : 'link_off', 20)}
        <div class="grow">
          <div class="title">${notice.text}</div>
          ${failed ? html`
            <div class="detail">
              ${this.t('retry')} ${c.sync.message ? this.t('bank_answered', { message: c.sync.message }) : nothing}
            </div>
          ` : nothing}
        </div>
        ${failed ? nothing : html`<a class="act" href="${SETTINGS}">${this.t('reconnect')}</a>`}
      </div>
    `;
  }

  private renderTransaction(tx: BankCheckTransaction, action: unknown = nothing) {
    const notes = [
      formatDay(tx.day, this.today),
      tx.accountName !== undefined
        ? tx.accountName ? this.t('in_account', { account: tx.accountName }) : this.t('no_account')
        : tx.byHand ? this.t('typed') : '',
    ];
    return html`
      <li>
        <div class="grow">
          <div class="what">${tx.description}</div>
          <div class="detail">${notes.filter(Boolean).join(' · ')}</div>
        </div>
        <span class="mono">${signed(tx.amount)}</span>
        ${action}
      </li>
    `;
  }

  private renderCause(cause: BankCheckCause, c: BankCheck) {
    const { title, body } = causeText(cause, c);
    if (cause.kind === 'start') {
      return html`
        <div class="cause">
          <div class="grow">
            <div class="title">${title}</div>
            <div class="detail">${body}</div>
          </div>
          ${this.button(this.t('start_action', { amount: plain(cause.corrected) }), () => this.correctStart(c, cause.corrected), true)}
        </div>
      `;
    }
    const days = cause.transactions.map((tx) => tx.day).sort();
    const elsewhere = cause.kind === 'elsewhere';
    return html`
      <div class="cause">
        <div class="grow">
          <div class="title">${title}</div>
          <div class="detail">${body}</div>
          <ul>
            ${cause.transactions.map((tx) => this.renderTransaction(
              tx,
              elsewhere ? this.button(this.t('move_here'), () => this.moveHere(c, tx)) : nothing,
            ))}
          </ul>
          <a class="act" href="${expensesLink(elsewhere ? null : c.accountId, days[0], days[days.length - 1])}">
            ${this.t('show')}
          </a>
        </div>
      </div>
    `;
  }

  private renderOff(c: BankCheck) {
    const { causes, window: span } = c.balance;
    return html`
      ${causes.length ? html`
        <h3>${this.t('causes')}</h3>
        ${causes.map((cause) => this.renderCause(cause, c))}
      ` : html`
        <div class="cause">
          <div class="grow">
            <div class="title">${this.t('nothing')}</div>
            <div class="detail">${searchText(c, this.today)}</div>
            ${span ? html`<a class="act" href="${expensesLink(c.accountId, span.from, span.to)}">${this.t('show')}</a>` : nothing}
          </div>
        </div>
      `}
      <div class="foot">${this.button(this.t('ignore'), () => this.ignore(c))}</div>
    `;
  }

  private renderAccount(c: BankCheck) {
    const { state, bank, asOf } = c.balance;
    const { glyph, tone, title, body } = this.verdict(c);
    const compared = bank !== null && state !== 'UNKNOWN';
    const figure = (value: number) => html`
      <span class="mono">${balanceText(c, value)}</span>${c.accountType === 'CREDIT' ? html` ${this.t('owed')}` : nothing}
    `;
    return html`
      <section class="${this.isMobile ? 'card' : 'd-panel'}">
        <div class="head">
          <h2>${c.accountName}</h2>
          <span class="detail">${c.bankName}</span>
        </div>
        ${this.renderSync(c)}
        <div class="verdict ${tone}">
          ${icon(glyph, 24)}
          <div class="grow">
            <div class="title">${title}</div>
            ${body ? html`<div class="detail">${body}</div>` : nothing}
          </div>
          ${state === 'IGNORED' ? this.button(this.t('report_again'), () => this.reportAgain(c)) : nothing}
        </div>
        ${compared ? html`
          <dl>
            <div>
              <dt>${this.t('your_bank')}${asOf ? html` <span>${this.t('on_day', { date: formatDay(asOf, this.today) })}</span>` : nothing}</dt>
              <dd>${figure(bank)}</dd>
            </div>
            ${state === 'MATCH' ? nothing : html`<div><dt>PriPerFin</dt><dd>${figure(ownBalance(c))}</dd></div>`}
          </dl>
        ` : nothing}
        ${state === 'OFF' ? this.renderOff(c) : nothing}
      </section>
    `;
  }

  private renderBody() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    if (!this.checks) return html`<div class="m-progress-bar"></div>`;
    if (!this.checks.length) {
      return html`
        <div class="empty">
          ${icon('account_balance', 40)}
          <strong>${this.t('none_title')}</strong>
          <span>${this.t('none_body')}</span>
          <a class="act" href="${SETTINGS}">${this.t('open_settings')}</a>
        </div>
      `;
    }
    // What needs looking at first, otherwise by name as they come.
    const rank = (c: BankCheck) =>
      c.balance.state === 'OFF' || syncNotice(c, this.today)?.tone === 'bad' ? 0 : 1;
    return [...this.checks].sort((a, b) => rank(a) - rank(b)).map((c) => this.renderAccount(c));
  }

  render() {
    const title = this.t('title');
    const intro = html`<p class="intro">${this.t('intro')}</p>`;
    return this.isMobile
      ? html`
        <div class="m-screen">
          ${appBar({ title, onBack: () => this.goToExpenses() })}
          ${intro}
          ${this.renderBody()}
        </div>
      `
      : html`
        <div class="d-screen">
          <div class="d-header"><h1>${title}</h1></div>
          <div class="scroll">${intro}${this.renderBody()}</div>
        </div>
      `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p, h2, h3, ul, dl, dd { margin: 0; padding: 0; }
    ul { list-style: none; }
    h2 { font: 500 16px/24px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    h3 { font: 500 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .intro { color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 860px; box-sizing: border-box; flex-shrink: 0; }
    section { display: flex; flex-direction: column; gap: 14px; }
    section.d-panel { height: auto; overflow: visible; padding: 18px 20px; }
    section.card {
      padding: 16px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 16px;
      background: var(--md-sys-color-surface-container-lowest);
    }
    .d-btn { border: none; }
    button { flex-shrink: 0; white-space: nowrap; }
    .grow { flex: 1; min-width: 0; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .title { font: 500 14px/20px 'Roboto', sans-serif; text-wrap: pretty; }
    .detail { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; overflow-wrap: anywhere; }
    .verdict { display: flex; align-items: flex-start; gap: 12px; }
    .verdict .title { font-size: 16px; line-height: 24px; }
    .verdict > .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .verdict.good > .m-icon { color: var(--pf-positive); }
    .verdict.bad > .m-icon { color: var(--md-sys-color-error); }
    .notice {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container);
    }
    .notice.bad { background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); }
    .notice.bad .detail, .notice.bad .act { color: inherit; }
    .notice.bad .act { text-decoration: underline; }
    dl { display: flex; flex-wrap: wrap; gap: 8px 32px; }
    dt { font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .mono { font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }
    .cause {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container);
    }
    li { display: flex; align-items: center; gap: 12px; padding: 8px 0; }
    li + li { border-top: 1px solid var(--md-sys-color-outline-variant); }
    .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .act {
      display: inline-block;
      padding: 4px 0;
      font: 500 13px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-primary);
      text-decoration: none;
      white-space: nowrap;
    }
    .act:hover { text-decoration: underline; }
    .foot { display: flex; }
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
    .empty span:nth-of-type(2) { max-width: 420px; }

    @media (max-width: 600px) {
      .cause { flex-direction: column; align-items: stretch; gap: 10px; }
      li { flex-wrap: wrap; }
      .foot button { flex: 1; }
      .verdict { flex-wrap: wrap; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-bank-check': ViewBankCheck;
  }
}
