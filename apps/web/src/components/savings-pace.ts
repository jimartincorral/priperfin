import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { SavingsPace, SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon, mobileUI } from '../styles/mobile-ui';
import { leftOutNote, leftOutText } from '../utils/exceptional';
import { monthName, paceBasis, paceTitle, paceVerdict, whole } from '../utils/savings-pace';

/**
 * On Goals, when the savings total follows accounts: how much really reaches
 * them, and whether that is enough. Nothing at all while there is nothing to say.
 */
@customElement('savings-pace')
export class SavingsPaceCard extends LitElement {
  @property({ attribute: false }) pace: SavingsPace | null = null;
  @property({ attribute: false }) pot: SavingsPot | null = null;
  @state() private open = false;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  /** Only for savings that are followed, and once something moved in them. */
  private get shown() {
    return this.pot?.source === 'followed' && !!this.pace && (this.pace.monthly !== null || !!this.pace.knownFrom);
  }

  protected updated() {
    this.toggleAttribute('hidden', !this.shown);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`pace.${key}`, params);
  }

  private renderMonths({ months, forGoals }: SavingsPace) {
    // Money taken out goes to the left of the line, when there was any
    const [least, most] = [Math.min(...months.map((m) => m.amount), 0), Math.max(...months.map((m) => m.amount), 0)];
    const part = (amount: number) => `${(amount / (most - least || 1)) * 100}%`;
    return html`
      <ul>
        ${months.map(({ month, amount }) => html`
          <li>
            <span class="muted">${monthName(month, 'short')}</span>
            <span class="track">
              <span class="bar ${amount < 0 ? 'out' : ''}"
                style="left: ${part(Math.min(amount, 0) - least)}; width: ${part(Math.abs(amount))}"></span>
            </span>
            <span class="figure">${whole(Math.round(amount))}</span>
          </li>
        `)}
      </ul>
      ${forGoals > 0 ? html`<p class="muted">${this.t('for_goals', { amount: whole(Math.round(forGoals)) })}</p>` : nothing}
    `;
  }

  render() {
    if (!this.shown) return nothing;
    const pace = this.pace!;
    if (pace.monthly === null) {
      return html`<p class="muted waiting">${icon('schedule', 20)}<span>${this.t('waiting', { month: monthName(pace.knownFrom!) })}</span></p>`;
    }
    const verdict = paceVerdict(pace);
    return html`
      <section>
        <h2>${paceTitle(pace.monthly)}</h2>
        ${verdict ? html`
          <p class="verdict ${verdict.missed ? 'missed' : ''}">
            ${icon(verdict.missed ? 'warning' : 'check_circle', 20)}<span>${verdict.text}</span>
          </p>
        ` : nothing}
        <p class="muted">${paceBasis(pace, this.pot!)}</p>
        ${leftOutNote(leftOutText(pace.exceptional, (n) => whole(Math.round(n))))}
        <button aria-expanded="${this.open}" @click="${() => { this.open = !this.open; }}">
          <span>${this.t('by_month')}</span>${icon(this.open ? 'expand_less' : 'expand_more', 20)}
        </button>
        ${this.open ? this.renderMonths(pace) : nothing}
      </section>
    `;
  }

  static styles = [mobileUI, css`
    :host { display: block; height: auto; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    :host([hidden]) { display: none; }
    section {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 16px 20px 8px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 16px;
      background: var(--md-sys-color-surface-container-lowest);
    }
    h2, p, ul { margin: 0; padding: 0; }
    h2 { font: 500 16px/24px 'Roboto', sans-serif; text-wrap: pretty; }
    p { text-wrap: pretty; }
    a { color: var(--md-sys-color-primary); font-weight: 500; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .verdict, .waiting { display: flex; gap: 8px; }
    .verdict .m-icon { color: var(--pf-positive); }
    .verdict.missed .m-icon { color: var(--pf-status-behind-text); }
    .waiting { align-items: center; padding: 4px 16px; }
    button {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      align-self: flex-start;
      min-height: 36px;
      margin-inline-start: -8px;
      padding: 0 8px;
      border: none;
      border-radius: 8px;
      background: none;
      color: var(--md-sys-color-primary);
      font: 500 14px/20px 'Roboto', sans-serif;
      cursor: pointer;
    }
    @media (hover: hover) { button:hover { background: var(--md-sys-color-surface-container); } }
    ul { list-style: none; padding-bottom: 8px; }
    li { display: grid; grid-template-columns: 76px minmax(0, 1fr) minmax(64px, auto); align-items: center; gap: 12px; min-height: 28px; }
    .track { position: relative; height: 8px; }
    .bar { position: absolute; height: 100%; border-radius: 0 4px 4px 0; background: var(--md-sys-color-primary); }
    .bar.out { border-radius: 4px 0 0 4px; background: var(--md-sys-color-error); }
    .figure { font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace; text-align: end; white-space: nowrap; }
    ul + p { padding-bottom: 10px; }

    @media (max-width: 600px) {
      section { padding: 16px 16px 6px; border: none; background: var(--md-sys-color-surface-container); }
      button { min-height: 44px; }
      .waiting { padding: 4px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'savings-pace': SavingsPaceCard;
  }
}
