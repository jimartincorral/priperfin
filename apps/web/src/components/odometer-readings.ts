import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { assetCostsApi, type AssetCost } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { icon, mobileUI } from '../styles/mobile-ui';
import { kmText } from '../utils/ownership';
import { formatDay, money, todayHere } from '../utils/recurring';

/** Listed before "show all". */
const LISTED = 3;

/**
 * What the odometer of a car said, and what each kilometre costs. Saves by
 * itself, then fires `changed`.
 */
@customElement('odometer-readings')
export class OdometerReadings extends LitElement {
  @property({ attribute: false }) cost!: AssetCost;
  @state() private error = '';
  @state() private busy = false;
  @state() private all = false;
  @state() private form: { day: string; km: string; was?: string } | null = null;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`ownership.${key}`, params);
  }

  private async change(save: () => Promise<unknown>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.error = '';
    try {
      await save();
      this.dispatchEvent(new CustomEvent('changed'));
      return true;
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
      return false;
    } finally {
      this.busy = false;
    }
  }

  private open(correct?: { day: string; km: number }) {
    this.error = '';
    this.form = correct ? { day: correct.day, km: String(correct.km), was: correct.day } : { day: todayHere(), km: '' };
    void this.updateComplete.then(() => (this.renderRoot.querySelector('input[name="km"]') as HTMLElement | null)?.focus());
  }

  private async save() {
    const { form, cost } = this;
    const km = Number(form?.km);
    if (!form?.day || form.km === '' || !(km >= 0)) return;
    if (await this.change(() => assetCostsApi.setReading(cost.id, form.day, Math.round(km), form.was))) this.form = null;
  }

  private renderForm(form: NonNullable<typeof this.form>) {
    return html`
      <form class="fields" @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <label>
          <span class="label">${this.t('km_field')}</span>
          <input class="d-input" name="km" type="number" inputmode="numeric" step="1" min="0" required
            .value="${form.km}" @input="${(e: Event) => { this.form = { ...form, km: (e.target as HTMLInputElement).value }; }}" />
        </label>
        <label>
          <span class="label">${this.t('km_day')}</span>
          <input class="d-input" name="day" type="date" required max="${todayHere()}"
            .value="${form.day}" @change="${(e: Event) => { this.form = { ...form, day: (e.target as HTMLInputElement).value }; }}" />
        </label>
        <div class="acts wide">
          <button class="d-btn small" ?disabled="${this.busy || form.km === ''}">${i18n.t('common.save')}</button>
          <button type="button" class="d-btn-text" @click="${() => { this.form = null; }}">${i18n.t('common.cancel')}</button>
        </div>
      </form>
    `;
  }

  render() {
    const { readings, km } = this.cost;
    const today = todayHere();
    const shown = this.all ? readings : readings.slice(0, LISTED);
    return html`
      <section class="d-panel">
        <h2>${this.t('km_title')}</h2>
        ${km ? html`
          <dl>
            <div><dt>${this.t('km_each')}</dt><dd>${money(km.each)}</dd></div>
            ${km.fuel === null ? nothing : html`<div><dt>${this.t('km_fuel')}</dt><dd>${money(km.fuel)}</dd></div>`}
            <div><dt>${this.t('km_year')}</dt><dd>${kmText(km.perYear)}</dd></div>
          </dl>
        ` : html`<p class="muted">${this.t(readings.length ? 'km_one_more' : 'km_intro')}</p>`}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${readings.length ? html`
          <ul>
            ${shown.map((r) => this.form?.was === r.day ? html`<li>${this.renderForm(this.form)}</li>` : html`
              <li>
                <span class="what">${formatDay(r.day, today)}</span>
                <span class="figure">${kmText(r.km)}</span>
                <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('km_correct')}" aria-label="${this.t('km_correct')}: ${formatDay(r.day, today)}"
                  @click="${() => this.open(r)}">${icon('edit', 18)}</button>
                <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('km_remove')}" aria-label="${this.t('km_remove')}: ${formatDay(r.day, today)}"
                  @click="${() => this.change(() => assetCostsApi.removeReading(this.cost.id, r.day))}">${icon('delete', 18)}</button>
              </li>
            `)}
          </ul>
          ${shown.length < readings.length ? html`
            <button class="d-btn-text show" @click="${() => { this.all = true; }}">${this.t('show_all', { count: readings.length })}</button>
          ` : nothing}
        ` : nothing}
        ${this.form && !this.form.was ? this.renderForm(this.form) : html`
          <div class="acts">
            <button class="d-btn-tonal" @click="${() => this.open()}">${icon('speed', 18)}<span>${this.t('km_add')}</span></button>
          </div>
        `}
      </section>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    li { display: flex; align-items: center; gap: 4px; min-height: 40px; }
    li form { width: 100%; margin: 6px 0 10px; }
    .wide { grid-column: 1 / -1; }
    .what { flex: 1; min-width: 0; font: 400 13px/18px 'Roboto', sans-serif; }
    .figure { margin: 0 4px 0 8px; font: 400 13px/18px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .show { align-self: flex-start; }
    @media (max-width: 600px) { li { min-height: 48px; gap: 0; } }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'odometer-readings': OdometerReadings;
  }
}
