import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { savingsApi, suggestionsApi, type GoalShare, type SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { currencySymbol, getStoredCurrency } from '../utils/currency';
import { money } from '../utils/recurring';
import { signedMoney } from '../utils/trends';
import { canDivide, leftAfter, missingSavings, shareNote, sourcesText, typedShares } from '../utils/savings';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

/**
 * On Goals, when the savings total follows accounts: how to divide what no
 * goal has yet, or that the goals hold more than there is. Nothing at all when
 * neither holds. Saves by itself, then fires `changed`.
 */
@customElement('savings-division')
export class SavingsDivision extends LitElement {
  @property({ attribute: false }) pot: SavingsPot | null = null;
  @state() isMobile = false;
  /** Amounts typed over the suggested ones, by goal. */
  @state() private typed: Record<string, string> = {};
  @state() private showAll = false;
  @state() private busy = false;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('pot')) {
      this.typed = {};
      this.showAll = false;
    }
  }

  protected updated() {
    this.toggleAttribute('hidden', !this.pot?.division && !missingSavings(this.pot));
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`savings.${key}`, params);
  }

  private async change(send: () => Promise<ToastDetail | void>) {
    this.busy = true;
    try {
      const detail = await send();
      if (detail) window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
    } catch (e: any) {
      const message = `${this.t('save_failed')}: ${e?.message ?? e}`;
      window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message } }));
    } finally {
      this.busy = false;
      // Also after a failure: it may be because this page was out of date.
      this.dispatchEvent(new CustomEvent('changed'));
    }
  }

  private undo(send: () => Promise<unknown>) {
    return { label: this.t('undo'), run: () => void this.change(async () => { await send(); }) };
  }

  private divide(amounts: { goalId: string; amount: number }[]) {
    return this.change(async () => {
      await savingsApi.assign(amounts);
      return { message: this.t('divided'), action: this.undo(() => savingsApi.assign(amounts, true)) };
    });
  }

  private notNow(key: string) {
    return this.change(async () => {
      await suggestionsApi.dismiss(key);
      return { message: this.t('dismissed'), action: this.undo(() => suggestionsApi.dismiss(key, true)) };
    });
  }

  private renderShare(share: GoalShare, today: string) {
    return html`
      <li>
        <label for="g-${share.goalId}">
          <span class="name">${share.name}</span>
          <span class="muted">${shareNote(share, today)}</span>
        </label>
        <span class="amount">
          <span aria-hidden="true">${currencySymbol(getStoredCurrency())}</span>
          <input
            id="g-${share.goalId}"
            type="number"
            inputmode="decimal"
            step="0.01"
            min="0"
            .value="${this.typed[share.goalId] ?? share.amount.toFixed(2)}"
            @input="${(e: Event) => {
              this.typed = { ...this.typed, [share.goalId]: (e.target as HTMLInputElement).value };
            }}" />
        </span>
      </li>
    `;
  }

  private renderDivision(pot: SavingsPot) {
    const { shares, key } = pot.division!;
    const amounts = typedShares(shares, this.typed);
    const left = leftAfter(pot.unassigned, amounts);
    const main = shares.filter((s) => s.amount > 0);
    const others = shares.length - main.length;
    const today = new Date().toISOString().slice(0, 10);
    return html`
      <h2>${this.t('divide_title', { amount: money(pot.unassigned) })}</h2>
      <p class="muted">${this.t('divide_body', { sources: sourcesText(pot) })}</p>
      <ul>${(this.showAll ? shares : main).map((s) => this.renderShare(s, today))}</ul>
      ${others && !this.showAll ? html`
        <button class="more" @click="${() => { this.showAll = true; }}">
          ${this.t(others === 1 ? 'show_others_one' : 'show_others', { count: others })}
        </button>
      ` : nothing}
      <div class="foot">
        <span class="${left < 0 ? 'over' : 'muted'}" aria-live="polite">
          ${left < 0
            ? this.t('too_much', { amount: money(left) })
            : left > 0 ? this.t('left_over', { amount: money(left) }) : this.t('left_none')}
        </span>
        <span class="acts">
          <button
            class="${this.isMobile ? 'm-btn short outlined' : 'd-btn-outlined'}"
            ?disabled="${this.busy}"
            @click="${() => this.notNow(key)}"><span>${this.t('not_now')}</span></button>
          <button
            class="${this.isMobile ? 'm-btn short' : 'd-btn small'}"
            ?disabled="${this.busy || !canDivide(pot.unassigned, amounts)}"
            @click="${() => this.divide(amounts.filter((a) => a.amount > 0))}"><span>${this.t('divide')}</span></button>
        </span>
      </div>
    `;
  }

  render() {
    const { pot } = this;
    const missing = missingSavings(pot);
    if (!pot || (!pot.division && !missing)) return nothing;
    return html`
      <section class="${missing ? 'missing' : ''}">
        ${missing ? html`
          ${icon('warning', 20)}
          <div>
            <h2>${this.t('missing_title', { amount: money(missing) })}</h2>
            <p>${this.t('missing_body', { sources: sourcesText(pot), total: signedMoney(pot.total) })}</p>
          </div>
        ` : this.renderDivision(pot)}
      </section>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    :host([hidden]) { display: none; }
    section {
      padding: 16px 20px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 16px;
      background: var(--md-sys-color-surface-container-lowest);
    }
    h2, p, ul { margin: 0; padding: 0; }
    h2 { font: 500 16px/24px 'Roboto', sans-serif; }
    .missing { display: flex; gap: 12px; border-color: transparent; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    ul { list-style: none; margin-top: 8px; }
    li {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 8px 0;
      border-top: 1px solid var(--md-sys-color-outline-variant);
    }
    li label { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .name { font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    .amount { display: flex; align-items: center; gap: 6px; color: var(--md-sys-color-on-surface-variant); }
    .amount input {
      width: 112px;
      height: 40px;
      padding: 0 10px;
      box-sizing: border-box;
      border: 1px solid var(--md-sys-color-outline);
      border-radius: 8px;
      background: var(--md-sys-color-surface-container-lowest);
      color: var(--md-sys-color-on-surface);
      font: 400 15px/20px 'Roboto Mono', ui-monospace, monospace;
      text-align: end;
    }
    .amount input:focus { outline: 2px solid var(--md-sys-color-primary); outline-offset: -1px; }
    .more {
      padding: 4px 0;
      border: none;
      background: none;
      color: var(--md-sys-color-primary);
      font: 500 13px/20px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; margin-top: 12px; }
    .acts { display: flex; gap: 8px; }
    .over { font: 500 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-error); }
    .d-btn { border: none; }

    @media (max-width: 600px) {
      section { padding: 16px; border: none; border-radius: 16px; background: var(--md-sys-color-surface-container); }
      section.missing { background: var(--pf-status-behind-bg); }
      .amount input { width: 104px; height: 44px; }
      .acts { width: 100%; }
      .acts button { flex: 1; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'savings-division': SavingsDivision;
  }
}
