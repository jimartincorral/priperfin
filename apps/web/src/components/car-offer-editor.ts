import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { CarEnergy, CarOffer } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { fuelOf, offerParts, UNIT_PRICES, type OwnCar } from '../utils/car-comparison';
import { yearlyLoss } from '../utils/car-choice';
import { whole } from '../utils/savings-pace';

/** Typed in on top of what their own has. */
const ELSE = 'other|';
const FIELDS = ['name', 'price', 'age', 'fees', 'borrowed', 'rate', 'months', 'final', 'uses', 'unitPrice', 'loses'] as const;
type Field = (typeof FIELDS)[number];

/** The fields, as text while they are being typed. */
interface Form extends Record<Field, string> {
  energy: CarEnergy;
  parts: Record<string, string>;
}

const text = (value: number | null | undefined, empty: number | null = null) =>
  value === null || value === undefined || value === empty ? '' : String(value);
const number = (value: string) => Math.max(0, Number(value) || 0);
const orUsual = (value: string) => (value === '' ? null : number(value));

/**
 * Dialog for another car, to compare with their own; a bottom sheet on phones.
 * Open while `editing` is one or `new`. Fires `save` with what was typed in and
 * `close` when dismissed; it saves nothing itself.
 */
@customElement('car-offer-editor')
export class CarOfferEditor extends LitElement {
  @property({ attribute: false }) editing: CarOffer | 'new' | null = null;
  @property({ attribute: false }) own!: OwnCar;
  /** Driven a year. */
  @property({ attribute: false }) km: number | null = null;
  /** The months it would be driven in the comparison. */
  @property({ attribute: false }) months = 60;
  @state() private form: Form | null = null;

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
    if (!changed.has('editing')) return;
    const car = this.editing === 'new' ? undefined : this.editing;
    this.form = this.editing && {
      name: car?.name ?? '',
      price: text(car?.price),
      age: text(car?.age),
      fees: text(car?.fees, 0),
      borrowed: text(car?.borrowed, 0),
      rate: car?.borrowed ? text(car.rate) : '',
      months: car?.borrowed ? text(car.months) : '',
      final: text(car?.final),
      uses: text(car?.uses),
      unitPrice: text(car?.unitPrice),
      loses: text(car?.loses),
      energy: car?.energy ?? 'PETROL',
      parts: Object.fromEntries((car?.parts ?? []).map((p) => [p.key, String(p.amount)])),
    };
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('editing') && this.editing) {
      (this.renderRoot.querySelector('input[name="name"]') as HTMLInputElement | null)?.focus();
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`car_choice.${key}`, params);
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  /** What each part is called, also when their own no longer has it. */
  private get parts() {
    const saved = this.editing && this.editing !== 'new' ? this.editing.parts : [];
    const rows = offerParts({ parts: saved }, this.own);
    return rows.some((p) => p.key === ELSE) ? rows : [...rows, { key: ELSE, name: this.t('part_else'), icon: null, amount: 0, typed: false }];
  }

  private get offer(): CarOffer {
    const f = this.form!;
    const borrowed = number(f.borrowed);
    return {
      name: f.name.trim(),
      price: number(f.price),
      age: Math.round(number(f.age)),
      fees: number(f.fees),
      borrowed,
      rate: borrowed ? number(f.rate) : 0,
      months: borrowed ? Math.round(number(f.months)) : 0,
      final: borrowed ? number(f.final) || null : null,
      energy: f.energy,
      uses: number(f.uses),
      unitPrice: orUsual(f.unitPrice),
      loses: orUsual(f.loses),
      parts: this.parts.flatMap(({ key, name }) => {
        const amount = f.parts[key] ?? '';
        return amount === '' ? [] : [{ key, name: key === ELSE ? '' : name, amount: number(amount) }];
      }),
    };
  }

  private save() {
    if (!this.form?.name.trim()) return;
    this.dispatchEvent(new CustomEvent('save', { detail: this.offer }));
  }

  private field(
    name: Field,
    { label = name, hint = '', ...input }: { label?: string; hint?: string; required?: boolean; max?: number | string; min?: number; step?: string; placeholder?: string } = {},
  ) {
    const { required = false, max = '', min = 0, step = '0.01', placeholder = '' } = input;
    return html`
      <label class="field">
        <span>${this.t(label)}</span>
        <input name="${name}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" placeholder="${placeholder}" ?required="${required}"
          .value="${this.form![name]}"
          @input="${(e: Event) => { this.form = { ...this.form!, [name]: (e.target as HTMLInputElement).value }; }}" />
        ${hint ? html`<span class="hint">${hint}</span>` : nothing}
      </label>
    `;
  }

  private renderRunning(offer: CarOffer) {
    const power = offer.energy === 'POWER';
    const energies: CarEnergy[] = ['PETROL', 'DIESEL', 'POWER'];
    return html`
      <h3>${this.t('driving')}</h3>
      <div class="fields">
        <label class="field">
          <span>${this.t('energy')}</span>
          <select name="energy" @change="${(e: Event) => { this.form = { ...this.form!, energy: (e.target as HTMLSelectElement).value as CarEnergy, unitPrice: '' }; }}">
            ${energies.map((kind) => html`<option value="${kind}" ?selected="${kind === offer.energy}">${this.t(`energy_${kind.toLowerCase()}`)}</option>`)}
          </select>
        </label>
        ${this.field('uses', { label: power ? 'uses_power' : 'uses', required: true, min: 0.1, step: '0.1', max: 200 })}
        ${this.field('unitPrice', {
          label: power ? 'unit_power' : 'unit', step: '0.001', max: 100, placeholder: String(UNIT_PRICES[offer.energy]),
          hint: this.form!.unitPrice === '' ? this.t(power ? 'unit_hint_power' : 'unit_hint') : '',
        })}
      </div>
      ${this.km && offer.uses ? html`<p class="hint">${this.t('fuel_year', { amount: whole(Math.round(fuelOf(offer, this.km))) })}</p>` : nothing}
    `;
  }

  private renderParts(offer: CarOffer) {
    const sum = (list: { amount: number }[]) => whole(Math.round(list.reduce((total, p) => total + p.amount, 0)));
    return html`
      <h3>${this.t('parts')}</h3>
      <p class="hint">${this.t('parts_hint')}</p>
      <div class="parts">
        ${this.parts.map(({ key, name, icon }) => {
          const own = this.own.parts.find((p) => p.key === key);
          return html`
            <label class="part">
              <span>${icon ? html`<span class="emoji" aria-hidden="true">${icon}</span>` : nothing}${name}</span>
              <input name="part" data-key="${key}" type="number" inputmode="decimal" min="0" step="0.01" placeholder="${own ? Math.round(own.amount) : 0}"
                .value="${this.form!.parts[key] ?? ''}"
                @input="${(e: Event) => { this.form = { ...this.form!, parts: { ...this.form!.parts, [key]: (e.target as HTMLInputElement).value } }; }}" />
            </label>
          `;
        })}
      </div>
      <p class="hint">${this.t('parts_total', { amount: sum(offerParts(offer, this.own)), own: sum(this.own.parts) })}</p>
    `;
  }

  render() {
    if (!this.form) return nothing;
    const offer = this.offer;
    const { borrowed, price, age } = offer;
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); this.save(); }}">
        <h2 id="title">${this.editing === 'new' ? this.t('add_title') : (this.editing as CarOffer).name}</h2>

        <label class="field">
          <span>${this.t('name')}</span>
          <input name="name" type="text" maxlength="60" required .value="${this.form.name}"
            @input="${(e: Event) => { this.form = { ...this.form!, name: (e.target as HTMLInputElement).value }; }}" />
        </label>
        <div class="fields">
          ${this.field('price', { required: true, min: 1 })}
          ${this.field('age', { required: true, step: '1', max: 60, hint: this.t('age_hint') })}
          ${this.field('fees', { hint: this.t('fees_hint') })}
        </div>

        <h3>${this.t('loan')}</h3>
        <div class="fields">
          ${this.field('borrowed', { max: price || '', hint: borrowed ? '' : this.t('borrowed_hint') })}
          ${borrowed ? html`
            ${this.field('rate', { required: true, max: 50 })}
            ${this.field('months', { required: true, min: 1, max: 180, step: '1' })}
            ${this.field('final', { max: borrowed, hint: this.t('final_hint') })}
          ` : nothing}
        </div>

        ${this.renderRunning(offer)}

        <h3>${this.t('value')}</h3>
        <div class="fields">
          ${this.field('loses', { max: 99, step: '0.1', placeholder: yearlyLoss(age, this.months).toFixed(1) })}
        </div>
        ${offer.loses === null ? html`
          <p class="hint">${this.t('loses_table', { percent: yearlyLoss(age, this.months).toLocaleString(i18n.getLocale(), { maximumFractionDigits: 1 }) })}</p>
        ` : nothing}

        ${this.renderParts(offer)}

        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${this.t('cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${!this.form.name.trim()}">${this.t('save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, css`
    .dialog { width: min(560px, calc(100vw - 32px)); gap: 12px; }
    .dialog > * { flex-shrink: 0; }
    h3 { margin: 8px 0 0; font: 500 15px/20px 'Roboto', sans-serif; }
    p { margin: 0; }
    .hint { text-wrap: pretty; }
    .fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; align-items: start; }
    .parts { display: flex; flex-direction: column; gap: 6px; }
    .part { display: flex; align-items: center; gap: 12px; }
    .part > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .emoji { display: inline-block; width: 22px; margin-inline-end: 6px; text-align: center; }
    .part input {
      width: 120px;
      height: 40px;
      padding: 0 12px;
      box-sizing: border-box;
      border: 1px solid var(--md-sys-color-outline);
      border-radius: 8px;
      background: var(--md-sys-color-surface-container-lowest);
      color: var(--md-sys-color-on-surface);
      font: 400 15px/20px 'Roboto', sans-serif;
      text-align: end;
    }
    .part input:focus { outline: 2px solid var(--md-sys-color-primary); outline-offset: -1px; }
    input::placeholder { color: var(--md-sys-color-on-surface-variant); opacity: 0.8; }
    @media (max-width: 600px) {
      .dialog { width: 100%; }
      .fields { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
      .field input, .field select, .part input { font-size: 16px; height: 44px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'car-offer-editor': CarOfferEditor;
  }
}
