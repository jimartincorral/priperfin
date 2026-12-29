import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { goalsApi, type PaidGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import { paidText } from '../utils/goal-payments';
import { money, todayHere } from '../utils/recurring';
import { NOTIFY_EVENT } from './app-toast';

/**
 * On Goals: the ones that were paid, folded. Nothing at all when there are
 * none. Saves by itself, then fires `changed`.
 */
@customElement('paid-goals')
export class PaidGoals extends LitElement {
  @property({ attribute: false }) paid: PaidGoal[] = [];
  @state() private open = false;
  @state() private busy = false;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  protected updated() {
    this.toggleAttribute('hidden', !this.paid.length);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`goal_payments.${key}`, params);
  }

  /** Always says something, which also takes away an older message and its Undo. */
  private async change(send: () => Promise<unknown>, done: string) {
    if (this.busy) return;
    this.busy = true;
    let message = this.t(done);
    try {
      await send();
    } catch (e: any) {
      message = `${this.t('save_failed')}: ${e?.message ?? e}`;
    }
    this.busy = false;
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message } }));
    this.dispatchEvent(new CustomEvent('changed'));
  }

  private clear(p: PaidGoal) {
    if (!window.confirm(this.t('remove_confirm', { name: p.name }))) return;
    return this.change(() => goalsApi.remove(p.id), 'removed');
  }

  private button(p: PaidGoal, key: string, glyph: string, run: () => unknown) {
    const label = this.t(key);
    return html`
      <button class="d-icon-btn small" ?disabled="${this.busy}" title="${label}" aria-label="${label}: ${p.name}" @click="${run}">
        ${icon(glyph, 18)}
      </button>
    `;
  }

  render() {
    if (!this.paid.length) return nothing;
    const today = todayHere();
    return html`
      <button class="bar" aria-expanded="${this.open}" @click="${() => { this.open = !this.open; }}">
        ${icon('task_alt', 20)}
        <span>${this.t('paid_title', { count: this.paid.length })}</span>
        ${icon(this.open ? 'expand_less' : 'expand_more', 20)}
      </button>
      ${this.open ? html`
        <ul>
          ${this.paid.map((p) => html`
            <li>
              <span class="what">
                <span class="name">${p.name}</span>
                <span class="muted">${paidText(p, today)}</span>
              </span>
              <span class="amount">${money(p.amount)}</span>
              <span class="acts">
                ${p.latest ? this.button(p, 'take_back', 'undo', () => this.change(() => goalsApi.markUnpaid(p.id), 'undone')) : nothing}
                ${this.button(p, 'remove', 'delete', () => this.clear(p))}
              </span>
            </li>
          `)}
        </ul>
      ` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; height: auto; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    :host([hidden]) { display: none; }
    .bar {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 44px;
      padding: 0 16px;
      border: none;
      background: none;
      color: var(--md-sys-color-on-surface-variant);
      font: 500 14px/20px 'Roboto', sans-serif;
      text-align: start;
      cursor: pointer;
    }
    .bar span:nth-child(2) { flex: 1; }
    ul { list-style: none; margin: 0; padding: 0 16px; }
    li { display: flex; align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .name { font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .amount { font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }
    /* One column for all of them, with or without the first button */
    .acts { display: flex; justify-content: flex-end; min-width: 72px; }
    .acts button { border: none; }

    @media (max-width: 600px) {
      .bar, ul { padding-inline: 4px; }
      li { flex-wrap: wrap; gap: 4px 12px; }
      .acts { min-width: 0; }
      .d-icon-btn.small { width: 44px; height: 44px; min-width: 44px; border-radius: 22px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'paid-goals': PaidGoals;
  }
}
