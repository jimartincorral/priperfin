import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { goalsApi, type SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { askText, questionOf, type PaidQuestion } from '../utils/goal-payments';
import { todayHere } from '../utils/recurring';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

/**
 * On Goals: the goals whose payment was made, and whether their savings paid
 * it. Nothing at all when there are none. Saves by itself, then fires
 * `changed`.
 */
@customElement('goal-questions')
export class GoalQuestions extends LitElement {
  @property({ attribute: false }) goals: SavingsGoal[] = [];
  @state() isMobile = false;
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

  private get questions() {
    return this.goals.map(questionOf).filter((q) => q !== null);
  }

  protected updated() {
    this.toggleAttribute('hidden', !this.questions.length);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`goal_payments.${key}`, params);
  }

  private async change(send: () => Promise<ToastDetail>) {
    if (this.busy) return;
    this.busy = true;
    let detail: ToastDetail;
    try {
      detail = await send();
    } catch (e: any) {
      detail = { message: `${this.t('save_failed')}: ${e?.message ?? e}` };
    }
    this.busy = false;
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
    // Also after a failure: it may be because this page was out of date.
    this.dispatchEvent(new CustomEvent('changed'));
  }

  private answer(q: PaidQuestion, fromSavings: boolean) {
    return this.change(async () => {
      const { paidId } = await goalsApi.markPaid(q.goalId, {
        ...(q.payment && { paymentId: q.payment.id }),
        fromSavings,
      });
      const undo = async () => {
        await goalsApi.markUnpaid(paidId);
        return { message: this.t('undone') };
      };
      return {
        message: this.t('done'),
        action: { label: this.t('undo'), run: () => void this.change(undo) },
      };
    });
  }

  private button(label: string, run: () => unknown, main = true) {
    const cls = this.isMobile
      ? main ? 'm-btn short' : 'm-btn short outlined'
      : main ? 'd-btn small' : 'd-btn-outlined';
    return html`<button class="${cls}" ?disabled="${this.busy}" @click="${run}"><span>${label}</span></button>`;
  }

  render() {
    const today = todayHere();
    return this.questions.map((q) => {
      const { title, detail } = askText(q, today);
      return html`
        <section role="group" aria-label="${title}">
          <h2>${title}</h2>
          ${detail ? html`<p>${detail}</p>` : nothing}
          <div class="acts">
            ${q.saved > 0
              ? html`
                ${this.button(this.t('yes'), () => this.answer(q, true))}
                ${this.button(this.t('no'), () => this.answer(q, false), false)}
              `
              : this.button(this.t('keep'), () => this.answer(q, false))}
          </div>
        </section>
      `;
    });
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: flex; flex-direction: column; gap: 12px; height: auto; font: 400 14px/20px 'Roboto', sans-serif; }
    :host([hidden]) { display: none; }
    section {
      padding: 16px 20px;
      border-radius: 16px;
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    h2, p { margin: 0; overflow-wrap: anywhere; text-wrap: pretty; }
    h2 { font: 500 16px/24px 'Roboto', sans-serif; }
    p { margin-top: 4px; font: 400 13px/18px 'Roboto', sans-serif; }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .d-btn { border: none; }
    .outlined, .d-btn-outlined { color: inherit; border-color: currentColor; background: none; }

    @media (max-width: 600px) {
      section { padding: 16px; }
      .acts button { flex: 1; white-space: nowrap; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'goal-questions': GoalQuestions;
  }
}
