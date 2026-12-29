import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { goalsApi, type SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import { money } from '../utils/recurring';
import { NOTIFY_EVENT } from './app-toast';

/**
 * On a loan with a larger last payment and on a bill: a button to save for it,
 * or how much its goal has. Loads and saves by itself.
 */
@customElement('payment-goal')
export class PaymentGoal extends LitElement {
  @property() kind: 'loan' | 'bill' = 'loan';
  /** The loan's or the bill's id. */
  @property() for = '';
  /** Undefined until it is known: showing the button would be a guess. */
  @state() private goal: SavingsGoal | null | undefined = undefined;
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

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('for') || changed.has('kind')) {
      this.goal = undefined;
      void this.load();
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`goal_payments.${key}`, params);
  }

  private async load() {
    const { kind, for: id } = this;
    try {
      const goals = await goalsApi.list();
      if (kind !== this.kind || id !== this.for) return;
      this.goal = goals.find((g) => g.follows?.kind === kind && g.follows.id === id) ?? null;
    } catch (e) {
      // Not worth an error on a screen about something else
      console.error('[Goals] load failed', e);
    }
  }

  private async save() {
    this.busy = true;
    let message = this.t('added');
    try {
      await goalsApi.follow(this.kind === 'loan' ? { loanId: this.for } : { recurringId: this.for });
    } catch (e: any) {
      message = `${this.t('save_failed')}: ${e?.message ?? e}`;
    }
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message } }));
    await this.load();
    this.busy = false;
  }

  render() {
    const { goal } = this;
    if (goal === undefined) return nothing;
    if (!goal) {
      return html`
        <button class="d-btn-tonal" ?disabled="${this.busy}" @click="${this.save}">
          ${icon('savings', 18)}<span>${this.t(`save_for_${this.kind}`)}</span>
        </button>
      `;
    }
    return html`
      <a href="goals" title="${this.t('open_goal')}">
        ${icon('savings', 18)}
        <span>${goal.settled
          ? this.t('paid_waiting')
          : this.t(`progress_${this.kind}`, { saved: money(Number(goal.savedAmount)), target: money(Number(goal.targetAmount)) })}</span>
        ${icon('chevron_right', 18)}
      </a>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; height: auto; font: 400 14px/20px 'Roboto', sans-serif; }
    button { border: none; }
    a { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; color: var(--md-sys-color-primary); font-weight: 500; text-decoration: none; }
    a:hover span:not(.m-icon) { text-decoration: underline; }
    @media (max-width: 600px) {
      a, .d-btn-tonal { min-height: 44px; }
      .d-btn-tonal { border-radius: 22px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'payment-goal': PaymentGoal;
  }
}
