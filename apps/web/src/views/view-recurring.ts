import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  recurringApi,
  type RecurringOverview,
  type RecurringPayment,
  type RecurringSuggestion,
} from '../api/client';
import '../components/payment-goal';
import '../components/recurring-editor';
import { NOTIFY_EVENT } from '../components/app-toast';
import { i18n } from '../i18n/i18n';
import { appBar, bottomSheet, icon, mobileUI, skeleton, watchMobileViewport } from '../styles/mobile-ui';
import { contentWidth, desktopUI, watchViewportWidth } from '../styles/desktop-ui';
import { getAppBasePath } from '../utils/router-paths';
import {
  cadenceLabel,
  categoryText,
  draftFromPayment,
  dueLabel,
  emptyDraft,
  formatDay,
  money,
  paymentStatus,
  sortPayments,
  suggestionInput,
  type RecurringDraft,
} from '../utils/recurring';

/** Payments listed in the details of one. */
const HISTORY_ROWS = 6;

/**
 * Bills and subscriptions: what is due, what is late or changed price, and
 * the ones found in the transactions that could be tracked. The API works all
 * of it out (see recurring-engine.ts there); this shows it and sends decisions.
 */
@customElement('view-recurring')
export class ViewRecurring extends LitElement {
  @state() isMobile = false;
  @state() viewportWidth = window.innerWidth;
  @state() private overview: RecurringOverview | null = null;
  @state() private loadError = '';
  /** The payment whose details are open. */
  @state() private openId: string | null = null;
  @state() private draft: RecurringDraft | null = null;
  /** Set while a change is being saved, so it cannot be sent twice. */
  @state() private busy = false;

  private unwatchMobile?: () => void;
  private unwatchWidth?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    this.unwatchWidth = watchViewportWidth(this);
    this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
    this.unwatchWidth?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`recurring.${key}`, params);
  }

  private notify(message: string) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message } }));
  }

  private async load() {
    try {
      this.overview = await recurringApi.getOverview();
      this.loadError = '';
    } catch (e: any) {
      console.error('[Recurring] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  /** Sends a change, then shows everything as it is after it. */
  private async change(send: () => Promise<unknown>, done?: string) {
    if (this.busy) return;
    this.busy = true;
    try {
      await send();
      await this.load();
      if (done) this.notify(done);
    } catch (e: any) {
      this.notify(`${this.t('save_failed')}: ${e?.message ?? e}`);
    } finally {
      this.busy = false;
    }
  }

  private track(s: RecurringSuggestion) {
    return this.change(() => recurringApi.create(suggestionInput(s)), this.t('tracked_done', { name: s.name }));
  }

  private dismiss(s: RecurringSuggestion) {
    return this.change(() => recurringApi.dismiss(suggestionInput(s)));
  }

  private setStatus(p: RecurringPayment, status: 'ACTIVE' | 'ENDED') {
    return this.change(() => recurringApi.update(p.id, { status }));
  }

  private deletePayment(p: RecurringPayment) {
    if (!window.confirm(this.t('delete_confirm', { name: p.name }))) return;
    this.openId = null;
    return this.change(() => recurringApi.remove(p.id));
  }

  private goToExpenses() {
    window.location.href = new URL(getAppBasePath(document.baseURI), window.location.origin).href;
  }

  // ---- Shared pieces ----

  private amountText(p: { amount: number; amountVaries: boolean }) {
    return p.amountVaries ? this.t('about', { amount: money(p.amount) }) : money(p.amount);
  }

  private subtitle(p: RecurringPayment | RecurringSuggestion) {
    const parts = [cadenceLabel(p.cadence)];
    if (p.cadence !== 'MONTHLY') parts.push(this.t('per_month', { amount: money(p.monthlyCost) }));
    return parts.join(' · ');
  }

  private button(label: string, glyph: string | null, run: () => unknown, kind: 'main' | 'plain' | 'danger' = 'plain') {
    const cls = this.isMobile
      ? { main: 'm-btn short', plain: 'm-btn short outlined', danger: 'm-btn short destructive' }[kind]
      : { main: 'd-btn small', plain: 'd-btn-outlined', danger: 'd-btn-text destructive' }[kind];
    return html`
      <button class="${cls}" ?disabled="${this.busy}" @click="${run}">
        ${glyph ? icon(glyph, 18) : nothing}<span>${label}</span>
      </button>
    `;
  }

  /** The decisions this payment is waiting for, then what can always be done. */
  private renderActions(p: RecurringPayment) {
    const close = (run: () => unknown) => () => {
      if (this.isMobile) this.openId = null;
      return run();
    };
    const end = () => this.setStatus(p, 'ENDED');
    const resume = () => this.setStatus(p, 'ACTIVE');
    const late = p.state === 'late' || p.state === 'stopped';
    return html`
      ${p.status === 'ENDED'
        ? html`
          ${p.chargedAfterEnd ? this.button(this.t('keep_ended'), 'check', close(end), 'main') : nothing}
          ${this.button(this.t('resume'), 'restart_alt', close(resume))}
        `
        : html`
          ${p.priceChange
            ? this.button(
                this.t('accept_price'),
                'check',
                close(() => this.change(() => recurringApi.update(p.id, { amount: p.priceChange!.to }))),
                'main',
              )
            : nothing}
          ${this.button(
            this.t('skip'),
            'skip_next',
            close(() => this.change(() => recurringApi.skip(p.id))),
            late ? 'main' : 'plain',
          )}
          ${this.button(this.t('end'), 'event_busy', close(end))}
        `}
      ${this.button(i18n.t('common.edit'), 'edit', close(() => { this.draft = draftFromPayment(p); }))}
      <span class="gap"></span>
      ${this.button(i18n.t('common.delete'), 'delete', () => this.deletePayment(p), 'danger')}
    `;
  }

  private renderDetails(p: RecurringPayment) {
    const today = this.overview!.today;
    const status = paymentStatus(p, today);
    return html`
      ${status.detail ? html`<p class="notice ${status.tone}">${status.detail}</p>` : nothing}
      <div class="facts">
        <div>
          <h3>${this.t('history')}</h3>
          ${p.payments.length === 0
            ? html`<p class="muted">${this.t('no_history')}</p>`
            : html`
              <ul class="history">
                ${p.payments.slice(0, HISTORY_ROWS).map((x) => html`
                  <li><span>${formatDay(x.date, today)}</span><span class="mono">${money(x.amount)}</span></li>
                `)}
              </ul>
            `}
        </div>
        <div>
          <h3>${this.t('matches')}</h3>
          <p>
            ${p.matchText ? this.t('matches_text', { text: p.matchText }) : nothing}
            ${p.matchText && p.matchIban ? ' · ' : nothing}
            ${p.matchIban ? this.t('matches_iban') : nothing}
          </p>
          <h3>${i18n.t('common.category')}</h3>
          <p>${p.category?.icon ?? ''} ${categoryText(p.category)}</p>
        </div>
      </div>
      ${p.status === 'ACTIVE' && (p.cadence === 'YEARLY' || p.cadence === 'SEMIANNUAL')
        ? html`<payment-goal kind="bill" .for="${p.id}"></payment-goal>`
        : nothing}
      <div class="acts">${this.renderActions(p)}</div>
    `;
  }

  private renderSuggestions(suggestions: RecurringSuggestion[]) {
    const today = this.overview!.today;
    return suggestions.map((s) => html`
      <div class="suggestion">
        <div class="suggestion-head">
          <span class="name">${s.category?.icon ? html`<span class="emoji">${s.category.icon}</span>` : nothing}${s.name}</span>
          <span class="mono">${this.amountText(s)}</span>
        </div>
        <p class="muted">
          ${this.subtitle(s)}<br />
          ${this.t('suggestion_seen', { n: s.payments.length, date: formatDay(s.payments[0].date, today) })}
        </p>
        <div class="acts">
          ${this.button(this.t('track'), 'add', () => this.track(s), 'main')}
          ${this.button(this.t('dismiss'), null, () => this.dismiss(s))}
        </div>
      </div>
    `);
  }

  private renderEditor() {
    return html`
      <recurring-editor
        .draft="${this.draft}"
        @close="${() => { this.draft = null; }}"
        @saved="${() => { this.draft = null; this.load(); }}">
      </recurring-editor>
    `;
  }

  private add = () => {
    this.draft = emptyDraft(this.overview?.today ?? new Date().toISOString().slice(0, 10));
  };

  render() {
    return html`${this.isMobile ? this.renderMobile() : this.renderDesktop()}${this.renderEditor()}`;
  }

  // ---- Desktop ----

  private renderDesktop() {
    const o = this.overview;
    return html`
      <div class="d-screen">
        <div class="d-header">
          <h1>${this.t('title')}</h1>
          <div class="d-spacer"></div>
          <button class="d-btn" @click="${this.add}">${icon('add', 20)}<span>${this.t('add')}</span></button>
        </div>
        ${this.loadError ? html`<p class="notice bad">${this.loadError}</p>` : nothing}
        ${o ? this.renderDesktopContent(o) : this.loadError ? nothing : html`<p class="muted">${i18n.t('common.loading')}</p>`}
      </div>
    `;
  }

  private renderDesktopContent(o: RecurringOverview) {
    const { summary, suggestions } = o;
    const sorted = sortPayments(o.payments, o.today);
    const active = sorted.filter((p) => p.status === 'ACTIVE' || p.chargedAfterEnd);
    const ended = sorted.filter((p) => !active.includes(p));
    const narrow = contentWidth(this.viewportWidth) < 900;
    const side = suggestions.length > 0;
    const cell = (label: string, value: unknown, title = '', lead = false) => html`
      <div class="d-strip-cell stacked" title="${title}">
        <span class="d-strip-label">${label}</span>
        <span class="d-strip-value ${lead ? 'lead' : ''}">${value}</span>
      </div>
    `;
    return html`
      <div class="d-strip">
        ${cell(this.t('monthly_cost'), money(summary.monthlyCost), this.t('monthly_cost_hint'), true)}
        <div class="d-strip-divider"></div>
        ${cell(this.t('still_due'), money(summary.dueThisMonth))}
        <div class="d-strip-divider"></div>
        ${cell(this.t('paid'), money(summary.paidThisMonth))}
        <div class="d-strip-divider"></div>
        <div class="d-strip-cell stacked">
          <span class="d-strip-label">${this.t('next')}</span>
          <span class="d-strip-value text">${summary.next
            ? `${summary.next.name}, ${formatDay(summary.next.date, o.today)}`
            : this.t('none_next')}</span>
        </div>
      </div>
      <div
        class="d-content ${narrow ? 'scroll' : ''} ${narrow || side ? 'top' : ''}"
        style="grid-template-columns: ${side && !narrow ? 'minmax(0, 1fr) 360px' : 'minmax(0, 1fr)'}">
        ${narrow && side ? this.renderDesktopSuggestions(suggestions) : nothing}
        <div class="d-panel list">
          ${active.length === 0
            ? html`
              <div class="empty">
                ${icon('event_repeat', 32)}
                <strong>${this.t('empty_title')}</strong>
                <span>${this.t('empty_body')}</span>
              </div>
            `
            : active.map((p) => this.renderDesktopRow(p, o.today))}
          ${ended.length ? html`
            <div class="section">${this.t('ended_section')}</div>
            ${ended.map((p) => this.renderDesktopRow(p, o.today))}
          ` : nothing}
        </div>
        ${!narrow && side ? this.renderDesktopSuggestions(suggestions) : nothing}
      </div>
    `;
  }

  private renderDesktopSuggestions(suggestions: RecurringSuggestion[]) {
    return html`
      <div class="d-panel pad side">
        <div class="d-panel-head"><span class="d-panel-title">${this.t('suggestions')}</span></div>
        <div class="d-panel-caption">${this.t('suggestions_hint')}</div>
        <div class="d-panel-body stack">${this.renderSuggestions(suggestions)}</div>
      </div>
    `;
  }

  private renderDesktopRow(p: RecurringPayment, today: string) {
    const open = this.openId === p.id;
    const status = paymentStatus(p, today);
    const waiting = p.status === 'ACTIVE' && p.state !== 'stopped';
    return html`
      <button
        class="d-row ${open ? 'open' : ''} ${p.status === 'ENDED' && status.tone === 'none' ? 'faded' : ''}"
        aria-expanded="${open}"
        @click="${() => { this.openId = open ? null : p.id; }}">
        <span class="emoji">${p.category?.icon ?? '🔁'}</span>
        <span class="main">
          <span class="name">${p.name}</span>
          <span class="muted">${this.subtitle(p)}</span>
        </span>
        <span class="status">
          ${status.tone === 'none'
            ? html`<span class="muted">${status.label}</span>`
            : html`<span class="d-tag ${status.tone === 'bad' ? 'warning' : 'amber'}">${status.label}</span>`}
          ${waiting && status.tone !== 'none' && p.nextDate !== p.dueDate
            ? html`<span class="muted">${dueLabel(p.nextDate, today)}</span>`
            : nothing}
        </span>
        <span class="d-row-amount">${this.amountText({ amount: p.expected, amountVaries: p.amountVaries })}</span>
        <span class="d-row-chevron">${icon(open ? 'expand_less' : 'expand_more', 20)}</span>
      </button>
      ${open ? html`<div class="d-expand">${this.renderDetails(p)}</div>` : nothing}
    `;
  }

  // ---- Mobile ----

  private renderMobile() {
    const o = this.overview;
    return html`
      <div class="m-screen">
        ${appBar({
          title: this.t('title'),
          onBack: () => this.goToExpenses(),
          action: html`
            <button class="m-icon-btn" @click="${this.add}" aria-label="${this.t('add')}" title="${this.t('add')}">
              ${icon('add', 24)}
            </button>
          `,
        })}
        ${this.loadError ? html`<p class="notice bad">${this.loadError}</p>` : nothing}
        ${o ? this.renderMobileContent(o) : this.loadError ? nothing : html`${skeleton('100%', '72px')}${skeleton('100%', '240px', true)}`}
      </div>
    `;
  }

  private renderMobileContent(o: RecurringOverview) {
    const { summary, suggestions } = o;
    const sorted = sortPayments(o.payments, o.today);
    const active = sorted.filter((p) => p.status === 'ACTIVE' || p.chargedAfterEnd);
    const ended = sorted.filter((p) => !active.includes(p));
    const open = o.payments.find((p) => p.id === this.openId);
    const tile = (label: string, value: number) => html`
      <div class="m-tile">
        <div class="m-tile-label">${label}</div>
        <div class="m-tile-value">${money(value)}</div>
      </div>
    `;
    return html`
      <div class="tiles">
        ${tile(this.t('monthly_cost'), summary.monthlyCost)}
        ${tile(this.t('still_due'), summary.dueThisMonth)}
      </div>
      ${active.length ? html`<div>${active.map((p) => this.renderMobileRow(p, o.today))}</div>` : nothing}
      ${suggestions.length ? html`
        <div class="m-card">
          <strong>${this.t('suggestions')}</strong>
          <p class="muted">${this.t('suggestions_hint')}</p>
          ${this.renderSuggestions(suggestions)}
        </div>
      ` : nothing}
      ${!active.length && !suggestions.length ? html`
        <div class="empty">
          ${icon('event_repeat', 32)}
          <strong>${this.t('empty_title')}</strong>
          <span>${this.t('empty_body')}</span>
        </div>
      ` : nothing}
      ${ended.length ? html`
        <div class="m-section-label">${this.t('ended_section')}</div>
        <div>${ended.map((p) => this.renderMobileRow(p, o.today))}</div>
      ` : nothing}
      ${bottomSheet({
        open: !!open,
        onDismiss: () => { this.openId = null; },
        maxHeight: '88%',
        content: open ? html`
          <div class="m-sheet-title-row">
            <span class="m-sheet-title">${open.name}</span>
            <span class="m-amount">${this.amountText({ amount: open.expected, amountVaries: open.amountVaries })}</span>
          </div>
          ${this.renderDetails(open)}
        ` : nothing,
      })}
    `;
  }

  private renderMobileRow(p: RecurringPayment, today: string) {
    const status = paymentStatus(p, today);
    return html`
      <button class="m-row ${p.status === 'ENDED' && status.tone === 'none' ? 'faded' : ''}" @click="${() => { this.openId = p.id; }}">
        <span class="m-avatar">${p.category?.icon ?? '🔁'}</span>
        <span class="m-row-main">
          <span class="m-row-primary">${p.name}</span>
          <span class="m-row-secondary tone-${status.tone}">${status.label}</span>
        </span>
        <span class="right">
          <span class="m-amount">${this.amountText({ amount: p.expected, amountVaries: p.amountVaries })}</span>
          <span class="muted">${cadenceLabel(p.cadence)}</span>
        </span>
      </button>
    `;
  }

  static styles = [css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p { margin: 0; }
    h3 { margin: 0 0 4px; font: 500 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    strong { font-weight: 500; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .mono { font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }
    .emoji { font-size: 18px; line-height: 1; }
    .name { font: 500 14px/20px 'Roboto', sans-serif; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .faded { opacity: 0.65; }

    .notice { padding: 10px 14px; border-radius: 12px; background: var(--md-sys-color-surface-container); text-wrap: pretty; }
    .notice.bad { background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .notice.warn { background: var(--pf-status-warn-bg); color: var(--pf-status-warn-text); }
    .notice + .facts { margin-top: 14px; }

    payment-goal { margin-top: 14px; }
    .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px 32px; }
    .facts p + h3 { margin-top: 12px; }
    .facts p { overflow-wrap: anywhere; }
    .history { list-style: none; margin: 0; padding: 0; max-width: 280px; }
    .history li { display: flex; justify-content: space-between; gap: 16px; padding: 3px 0; }

    .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; }
    .gap { flex: 1; }

    .suggestion { padding: 12px 0; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .suggestion-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .suggestion .emoji { font-size: 14px; margin-right: 6px; }
    .suggestion .acts { margin-top: 10px; }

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
    .empty strong { font-size: 16px; color: var(--md-sys-color-on-surface); }
    .empty span:last-child { max-width: 420px; }

    /* Desktop */
    .d-strip-cell.stacked { flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; padding: 8px 18px; }
    .d-panel.list { max-height: 100%; overflow-y: auto; }
    .d-content.scroll .d-panel.list { max-height: none; overflow: visible; }
    .d-panel.side { max-height: 100%; }
    .d-content.scroll .d-panel.side { max-height: none; }
    .d-panel.side .suggestion:first-child { border-top: none; padding-top: 0; }
    .d-row { grid-template-columns: 36px minmax(160px, 1fr) minmax(0, auto) 112px 36px; gap: 0 12px; min-height: 60px; }
    .d-row .emoji { text-align: center; }
    .d-row .main { display: flex; flex-direction: column; min-width: 0; }
    .d-row .status { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px 10px; }
    .d-row:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: -2px; }
    .d-expand { padding: 16px 20px 18px 56px; }
    .section { padding: 16px 20px 6px; font: 500 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }

    /* Mobile */
    .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .right { display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; }
    .right .muted { font-size: 12px; line-height: 16px; }
    .m-row-secondary.tone-bad { color: var(--md-sys-color-error); }
    .m-row-secondary.tone-warn { color: var(--pf-status-warn-text); }
    .m-card .suggestion { margin-top: 12px; padding-bottom: 0; }
  `, mobileUI, desktopUI];
}
