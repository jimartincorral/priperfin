import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { cushionApi, goalsApi, type Cushion, type SavingsGoal } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { goalAmount, goalSource } from '../utils/cushion';
import { whole } from '../utils/savings-pace';

const COMMON = [3, 6, 9, 12];
const MOST = 60;

/**
 * Dialog to make the safety cushion a goal, or to change that goal; a bottom
 * sheet on phones. Open while `cushion` is set. Saves by itself, then fires
 * `saved` with the cushion as it is now; fires `close` when dismissed.
 */
@customElement('cushion-goal')
export class CushionGoal extends LitElement {
  @property({ attribute: false }) cushion: Cushion | null = null;
  @state() private months = '6';
  @state() private essential = false;
  /** Goals it could become; the empty id is a new one. */
  @state() private goals: SavingsGoal[] = [];
  @state() private goalId = '';
  @state() private name = '';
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
    if (!changed.has('cushion')) return;
    const goal = this.cushion?.goal;
    this.months = String(goal?.months ?? 6);
    this.essential = goal?.essential ?? false;
    this.goalId = '';
    this.goals = [];
    this.name = this.t('title');
    this.error = '';
    this.saving = false;
    // Without them it can still be a new one
    if (this.cushion && !goal) {
      goalsApi.list().then((goals) => { this.goals = goals.filter((g) => !goalSource(g)); }, () => {});
    }
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('cushion') && this.cushion) {
      (this.renderRoot.querySelector('input') as HTMLInputElement | null)?.focus();
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`cushion.${key}`, params);
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  /** Whole months only; null: that is no number of months. */
  private get count(): number | null {
    const count = Number(this.months);
    return Number.isInteger(count) && count >= 1 && count <= MOST ? count : null;
  }

  private async save() {
    const { count } = this;
    if (this.saving || count === null) return;
    this.saving = true;
    this.error = '';
    const isNew = !this.cushion!.goal && !this.goalId;
    try {
      const cushion = await cushionApi.setGoal({
        months: count,
        essential: this.essential,
        ...(this.goalId && { goalId: this.goalId }),
        ...(isNew && { name: this.name.trim() || this.t('title') }),
      });
      this.dispatchEvent(new CustomEvent('saved', { detail: cushion }));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private renderCover(essential: boolean) {
    const cost = this.cushion!.monthly[essential ? 'essential' : 'all'];
    return html`
      <label class="check">
        <input
          type="radio"
          name="cover"
          .checked="${this.essential === essential}"
          ?disabled="${cost === null}"
          @change="${() => { this.essential = essential; }}" />
        <span>
          ${this.t(essential ? 'cover_essential' : 'cover_all')}
          <span class="hint">${cost === null ? this.t('essentials_unknown') : this.t('a_month', { amount: whole(Math.round(cost)) })}</span>
        </span>
      </label>
    `;
  }

  render() {
    const { cushion, count } = this;
    if (!cushion) return nothing;
    const amount = count === null ? null : goalAmount(cushion, count, this.essential);
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${this.t(cushion.goal ? 'change_goal' : 'make_goal')}</h2>

        <div class="field">
          <span id="months">${this.t('goal_months')}</span>
          <div class="months">
            <input
              type="number"
              inputmode="numeric"
              min="1"
              max="${MOST}"
              step="1"
              required
              aria-labelledby="months"
              .value="${this.months}"
              @input="${(e: Event) => { this.months = (e.target as HTMLInputElement).value; }}" />
            ${COMMON.map((n) => html`
              <button type="button" class="chip" aria-pressed="${count === n}" @click="${() => { this.months = String(n); }}">${n}</button>
            `)}
          </div>
        </div>

        <div class="field" role="radiogroup" aria-labelledby="cover">
          <span id="cover">${this.t('goal_cover')}</span>
          <div class="options">${this.renderCover(false)}${this.renderCover(true)}</div>
        </div>

        ${!cushion.goal && this.goals.length ? html`
          <label class="field">
            <span>${this.t('goal_which')}</span>
            <select .value="${this.goalId}" @change="${(e: Event) => { this.goalId = (e.target as HTMLSelectElement).value; }}">
              <option value="">${this.t('goal_new')}</option>
              ${this.goals.map((g) => html`<option value="${g.id}">${g.name}</option>`)}
            </select>
            ${this.goalId ? html`<span class="hint">${this.t('goal_keeps')}</span>` : nothing}
          </label>
        ` : nothing}
        ${!cushion.goal && !this.goalId ? html`
          <label class="field">
            <span>${this.t('goal_name')}</span>
            <input type="text" maxlength="100" .value="${this.name}" @input="${(e: Event) => { this.name = (e.target as HTMLInputElement).value; }}" />
          </label>
        ` : nothing}

        ${amount === null ? nothing : html`<p class="amount" aria-live="polite">${this.t('goal_amount', { amount: whole(amount) })}</p>`}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || amount === null}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, css`
    .months { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .months input { width: 88px; }
    .chip {
      min-width: 44px;
      height: 44px;
      padding: 0 12px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 8px;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 500 14px/20px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .chip[aria-pressed='true'] {
      border-color: transparent;
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    .field .check { font: inherit; color: var(--md-sys-color-on-surface); }
    /* Not the size of a text field */
    .field .check input { width: 18px; height: 18px; padding: 0; }
    .check:has(input:disabled) { cursor: default; }
    .amount { margin: 0; text-wrap: pretty; }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'cushion-goal': CushionGoal;
  }
}
