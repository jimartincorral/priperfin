import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  assetCostsApi, assetsApi, goalsApi, loansApi,
  type Asset, type CarComparison, type CarOffer, type SavingsGoal,
} from '../api/client';
import { NOTIFY_EVENT, type ToastDetail } from '../components/app-toast';
import { i18n } from '../i18n/i18n';
import { desktopUI, segmented } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import type { Plan } from '../utils/car-choice';
import {
  compare, emptyComparison, handBackText, kmOf, loanText, monthAfter, monthChoices, moreText, MOST_CARS, ownCar, ownLoss, planRows,
  SPANS, verdict, whenText, type Compared, type Comparison, type OwnCar,
} from '../utils/car-comparison';
import { costsLink, kmText } from '../utils/ownership';
import { formatDay, todayHere } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';
import { monthName, whole } from '../utils/savings-pace';
import '../components/car-offer-editor';

/** What of the comparison is typed in, and what it is when left empty. */
const NUMBERS = { kmPerYear: null, sellFor: null, loses: null, earlyFee: 0, repairs: 0 } as const;
type NumberField = keyof typeof NUMBERS;

const round = (value: number) => whole(Math.round(value));

/** Keeping their car against replacing it with up to three others. */
@customElement('view-car-choice')
export class ViewCarChoice extends LitElement {
  @state() private asset: Asset | null = null;
  @state() private own: OwnCar | null = null;
  @state() private choice: CarComparison = emptyComparison();
  @state() private goals: Pick<SavingsGoal, 'name' | 'targetDate'>[] = [];
  @state() private loaded = false;
  @state() private loadError = '';
  @state() private error = '';
  /** The car being changed, by its place; null: none. */
  @state() private editing: number | 'new' | null = null;
  @state() private busy = false;
  /** What is in the fields while it is being typed. */
  @state() private typed: Partial<Record<NumberField, string>> = {};
  @state() isMobile = false;

  private saving: Promise<unknown> = Promise.resolve();
  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    void this.load(new URLSearchParams(window.location.search).get('id'));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`car_choice.${key}`, params);
  }

  private async load(id: string | null) {
    try {
      const [costs, assets, loans] = await Promise.all([assetCostsApi.get(), assetsApi.getAll(), loansApi.getAll()]);
      const cars = assets.filter((a) => a.kind === 'CAR');
      this.asset = (id ? cars.find((a) => a.id === id) : cars[0]) ?? null;
      this.own = this.asset && ownCar(costs, this.asset, loans, todayHere());
      if (this.own) this.choice = (await assetCostsApi.getComparison(this.own.id)) ?? emptyComparison();
      this.loaded = true;
    } catch (e: any) {
      console.error('[Car choice] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
      return;
    }
    // Only to know whether one of them is a goal already
    this.goals = await goalsApi.list().catch(() => []);
  }

  private goBack() {
    const path = this.asset ? costsLink(this.asset.id) : 'reports?view=time';
    window.location.href = new URL(`${getAppBasePath(document.baseURI)}${path}`, window.location.origin).href;
  }

  private toast(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  /** One after the other, so that the last change is what stays. */
  private save() {
    const { choice } = this;
    const id = this.own!.id;
    this.saving = this.saving
      .then(() => assetCostsApi.setComparison(id, choice))
      .then(() => { this.error = ''; }, (e) => { this.error = `${this.t('save_failed')}: ${e?.message ?? e}`; });
  }

  private set(patch: Partial<CarComparison>) {
    this.choice = { ...this.choice, ...patch };
    this.save();
  }

  private setWhen(when: string) {
    // What they would get for theirs was for another month
    this.typed = { ...this.typed, sellFor: undefined };
    this.set({ when, sellFor: null, handBack: when === 'last' && this.choice.handBack });
  }

  // ---- The other cars ----

  private saveCar(offer: CarOffer) {
    const { cars } = this.choice;
    this.set({ cars: this.editing === 'new' ? [...cars, offer] : cars.map((c, i) => (i === this.editing ? offer : c)) });
    this.editing = null;
  }

  private removeCar(offer: CarOffer) {
    const { cars } = this.choice;
    const at = cars.indexOf(offer);
    this.set({ cars: cars.filter((c) => c !== offer) });
    this.toast({
      message: this.t('removed', { name: offer.name }),
      action: {
        label: this.t('undo'),
        run: () => { if (this.choice.cars.length < MOST_CARS) this.set({ cars: [...this.choice.cars.slice(0, at), offer, ...this.choice.cars.slice(at)] }); },
      },
    });
  }

  private async makeGoal({ offer, plan }: Compared, day: string) {
    if (this.busy) return;
    this.busy = true;
    const targetAmount = Math.ceil(plan.day!.needed);
    try {
      await goalsApi.create({ name: offer.name, targetAmount, targetDate: day });
      this.goals = [...this.goals, { name: offer.name, targetDate: day }];
      this.toast({
        message: this.t('goal_added', { name: offer.name, amount: whole(targetAmount), date: formatDay(day, todayHere()) }),
        action: { label: this.t('goal_open'), run: () => { window.location.href = new URL(`${getAppBasePath(document.baseURI)}goals`, window.location.origin).href; } },
      });
      this.error = '';
    } catch (e: any) {
      this.error = `${this.t('goal_failed')}: ${e?.message ?? e}`;
    } finally {
      this.busy = false;
    }
  }

  // ---- What it is about ----

  private number(name: NumberField, label: string, hint: unknown, { max = 10_000_000, step = 'any', placeholder = '' } = {}) {
    const saved = this.choice[name];
    return html`
      <label>
        <span class="label">${this.t(label)}</span>
        <input class="d-input" name="${name}" type="number" inputmode="decimal" min="0" max="${max}" step="${step}" placeholder="${placeholder}"
          .value="${this.typed[name] ?? (saved === NUMBERS[name] ? '' : String(saved))}"
          @input="${(e: Event) => {
            const input = e.target as HTMLInputElement;
            this.typed = { ...this.typed, [name]: input.value };
            // No kilometres at all is the same as not saying it
            const value = input.value === '' || (name === 'kmPerYear' && !Number(input.value)) ? NUMBERS[name] : Number(input.value);
            if (input.checkValidity()) this.choice = { ...this.choice, [name]: value };
          }}"
          @change="${(e: Event) => { if ((e.target as HTMLInputElement).reportValidity()) this.save(); }}" />
        ${hint ? html`<span class="muted hint">${hint}</span>` : nothing}
      </label>
    `;
  }

  private renderSettings(own: OwnCar, { moment, cars }: Comparison) {
    const { choice } = this;
    const today = todayHere();
    const selected = moment.when;
    // Every car says the same about theirs; without one, so does what is known
    const day = cars[0]?.plan.day;
    const { last } = own;
    const fuelKm = kmOf(own, choice);
    return html`
      <section class="d-panel">
        <div class="fields">
          <label class="when">
            <span class="label">${this.t('when')}</span>
            <select class="d-input" name="when" @change="${(e: Event) => this.setWhen((e.target as HTMLSelectElement).value)}">
              <option value="now" ?selected="${selected === 'now'}">${this.t('when_now')}</option>
              ${last ? html`<option value="last" ?selected="${selected === 'last'}">${whenText({ when: 'last', day: last.day })}</option>` : nothing}
              ${monthChoices(today).map(({ year, months }) => html`
                <optgroup label="${year}">
                  ${months.filter((m) => m !== last?.day.slice(0, 7)).map((m) => html`<option value="${m}" ?selected="${selected === m}">${monthName(m)}</option>`)}
                </optgroup>
              `)}
            </select>
          </label>
          <label>
            <span class="label">${this.t('years')}</span>
            <select class="d-input" name="years" @change="${(e: Event) => this.set({ years: Number((e.target as HTMLSelectElement).value) })}">
              ${SPANS.map((s) => html`<option value="${s}" ?selected="${s === choice.years}">${this.t('years_value', { count: s })}</option>`)}
            </select>
          </label>
          ${this.number('kmPerYear', 'km', own.kmPerYear ? this.t('km_from', { km: kmText(own.kmPerYear) }) : fuelKm ? '' : html`<strong>${this.t('km_missing')}</strong>`,
            { max: 500_000, step: '1', placeholder: own.kmPerYear ? String(own.kmPerYear) : '' })}
        </div>
        ${cars.length ? html`
          <h3>${this.t('yours_then')}</h3>
          ${moment.isLast ? segmented<boolean>(
            [{ value: false, label: this.t('sell') }, { value: true, label: this.t('hand_back') }],
            choice.handBack,
            (handBack) => this.set({ handBack }),
            true,
          ) : nothing}
          ${moment.isLast && choice.handBack
            ? html`
              <p>${handBackText(day!)}</p>
              <p class="muted">${this.t('hand_back_hint', { amount: round(last!.amount) })}</p>
            `
            : html`
              <div class="fields">
                ${this.number('sellFor', 'sell_for', this.t(moment.month ? 'sell_for_hint' : 'sell_for_hint_now', { amount: round(day!.worth) }), { placeholder: String(Math.round(day!.worth)) })}
                ${day!.owed > 0 && !moment.isLast ? this.number('earlyFee', 'early_fee', this.t(moment.month ? 'early_fee_hint' : 'early_fee_hint_now', { amount: round(day!.owed) }), { max: 20, placeholder: '0' }) : nothing}
              </div>
            `}
        ` : nothing}
      </section>
    `;
  }

  /** What is taken as known about theirs, and where from. */
  private renderYours(own: OwnCar, { keep, months }: Comparison) {
    const loss = ownLoss(own, null, months).toLocaleString(i18n.getLocale(), { maximumFractionDigits: 1 });
    const line = (what: unknown, amount: string) => html`<li><span class="what">${what}</span><span class="figure">${amount}</span></li>`;
    return html`
      <details class="d-panel">
        <summary>${this.t('yours')}</summary>
        <p class="muted">${own.months >= 12 ? this.t('yours_basis') : own.months > 1 ? this.t('yours_basis_few', { count: own.months }) : this.t('yours_basis_one')}
          ${own.fuel && own.kmPerYear ? this.t('fuel_km') : nothing}</p>
        <ul class="known">
          ${line(this.t('worth_now'), round(own.worth))}
          ${own.fuel ? line(this.t('row_fuel'), `${round((keep.fuel / months) * 12)} ${i18n.t('car_choice.a_year')}`) : nothing}
          ${own.parts.map((p) => line(html`${p.icon ? html`<span class="emoji" aria-hidden="true">${p.icon}</span>` : nothing}${p.name}`, `${round(p.amount)} ${i18n.t('car_choice.a_year')}`))}
        </ul>
        <div class="fields">
          ${this.number('repairs', 'repairs', this.t('repairs_hint'), { placeholder: '0' })}
          ${this.number('loses', 'loses', this.t(own.loses === null ? 'loses_table_own' : 'loses_own', { percent: loss }),
            { max: 99, step: '0.1', placeholder: Math.max(0, ownLoss(own, null, months)).toFixed(1) })}
        </div>
      </details>
    `;
  }

  // ---- The cars next to each other ----

  private renderPlan(name: string, plan: Plan, all: Comparison, most: number, more: unknown, rest: unknown) {
    const { moment, months } = all;
    const own = this.own!;
    const loan = loanText(plan, own, moment, todayHere());
    const signed = (amount: number) => `${Math.round(amount) < 0 ? '−' : ''}${whole(Math.abs(Math.round(amount)))}`;
    return html`
      <section class="d-panel plan">
        <h2>${name}</h2>
        <div>
          <p class="headline"><strong>${round(plan.perMonth)}</strong> ${this.t('month')}</p>
          <p class="more">${more}</p>
        </div>
        <ul class="rows">
          ${planRows(plan, months).filter((r) => r.key !== 'atOnce' || all.cars.length).map((r) => html`
            <li>
              <span class="what">${r.label}</span><span class="figure">${signed(r.amount)}</span>
              <span class="bar" aria-hidden="true"><span style="width: ${(Math.max(0, most ? r.amount / most : 0) * 100).toFixed(1)}%"></span></span>
            </li>
          `)}
        </ul>
        <dl>
          ${plan.day ? html`
            <div><dt>${this.t(plan.day.needed < 0 ? 'left_over' : 'needed')}</dt><dd>${round(Math.abs(plan.day.needed))}</dd></div>
          ` : nothing}
          <div>
            <dt>${this.t(plan.day && moment.month ? 'leaves_then' : 'leaves')}</dt><dd>${round(plan.monthly)}</dd>
            ${loan ? html`<dd class="muted">${loan}</dd>` : nothing}
          </div>
          <div>
            <dt>${this.t('at_end')}</dt><dd>${round(plan.worth)}</dd>
            ${plan.owed > 0 ? html`<dd class="muted">${this.t('owed_end', { amount: round(plan.owed) })}</dd>` : nothing}
          </div>
        </dl>
        <div class="rest">${rest}</div>
      </section>
    `;
  }

  private renderCar(car: Compared, all: Comparison, most: number) {
    const { offer, plan, moments } = car;
    const { moment } = all;
    const isGoal = this.goals.some((g) => g.name === offer.name && g.targetDate?.slice(0, 10) === moment.day);
    return this.renderPlan(offer.name, plan, all, most, moreText(car), html`
      ${moments.length ? html`
        <div class="moments">
          <h3>${this.t('when_costs')}</h3>
          <ul>
            ${moments.map((m) => html`
              <li class="${m.moment === moment ? 'chosen' : ''}">
                <span class="what">${whenText(m.moment)}<span class="muted">${moreText(m)}</span></span><span class="figure">${round(m.perMonth)}</span>
              </li>
            `)}
          </ul>
        </div>
      ` : nothing}
      ${plan.day!.needed <= 0 ? nothing : !moment.month ? html`<p class="muted">${this.t('goal_later')}</p>` : isGoal
        ? html`<a class="link" href="goals">${this.t('goal_done')}</a>`
        : html`<button class="d-btn-tonal goal" ?disabled="${this.busy}" @click="${() => this.makeGoal(car, moment.day)}">${icon('flag', 18)}<span>${this.t('goal')}</span></button>`}
      ${this.renderActs(offer)}
    `);
  }

  private renderActs(offer: CarOffer) {
    return html`
      <div class="acts own">
        <button class="d-btn-text" aria-label="${this.t('edit')}: ${offer.name}" @click="${() => { this.editing = this.choice.cars.indexOf(offer); }}">${icon('edit', 18)}<span>${this.t('edit')}</span></button>
        <button class="d-btn-text" aria-label="${this.t('remove')}: ${offer.name}" @click="${() => this.removeCar(offer)}">${icon('delete', 18)}<span>${this.t('remove')}</span></button>
      </div>
    `;
  }

  private renderComparison(own: OwnCar) {
    const { choice } = this;
    const all = compare(own, choice, todayHere());
    const { keep, cars, moment, months } = all;
    const kmMissing = !kmOf(own, choice);
    // Half known, the others would look cheaper than they are
    const shown: Comparison = kmMissing ? { ...all, cars: [] } : all;
    const most = Math.max(...[keep, ...shown.cars.map((c) => c.plan)].flatMap((p) => planRows(p, months).map((r) => r.amount)));
    const full = cars.length >= MOST_CARS;
    const said = verdict(shown);
    const until = monthName(monthAfter(todayHere(), months));
    const add = html`
      <button class="${cars.length ? 'd-btn-tonal' : 'd-btn small'} add" ?disabled="${full}" @click="${() => { this.editing = 'new'; }}">
        ${icon('add', 18)}<span>${this.t('add')}</span>
      </button>
    `;
    return html`
      ${cars.length ? nothing : html`
        <section class="d-panel"><p>${this.t('intro', { name: own.name })}</p><div class="acts">${add}</div></section>
      `}
      ${cars.length ? this.renderSettings(own, all) : nothing}
      ${cars.length && !own.fuel ? html`
        <section class="d-panel">
          <p class="better">${icon('warning', 18)}<span>${this.t('no_fuel', { name: own.name })}</span></p>
          <a class="link" href="${costsLink(own.id)}">${this.t('unknown_do', { name: own.name })}</a>
        </section>
      ` : nothing}
      ${said.length ? html`
        <section class="d-panel said" aria-live="polite">
          <p class="verdict">${said[0]}</p>
          ${said[1] ? html`<p class="better">${icon('lightbulb', 18)}<span>${said[1]}</span></p>` : nothing}
          <p class="muted">${moment.month ? this.t('basis_later', { month: until, when: monthName(moment.day.slice(0, 7)), count: choice.years }) : this.t('basis', { month: until })}</p>
        </section>
      ` : nothing}
      <div class="plans">
        ${this.renderPlan(this.t('keep', { name: own.name }), keep, shown, most, nothing, nothing)}
        ${kmMissing ? cars.map(({ offer }) => html`
          <section class="d-panel plan">
            <h2>${offer.name}</h2>
            <p class="muted">${this.t('km_missing')}</p>
            ${this.renderActs(offer)}
          </section>
        `) : shown.cars.map((c) => this.renderCar(c, shown, most))}
      </div>
      ${cars.length ? html`<div class="acts">${add}${full ? html`<span class="muted">${this.t('full')}</span>` : nothing}</div>` : nothing}
      ${this.renderYours(own, all)}
    `;
  }

  private renderBody() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    if (!this.loaded) return html`<div class="m-progress-bar"></div>`;
    const { asset, own } = this;
    if (!asset || !own) {
      return html`
        <div class="empty">
          ${icon('directions_car', 40)}
          <p>${asset ? this.t('unknown', { name: asset.name }) : this.t('not_a_car')}</p>
          ${asset
            ? html`<a class="d-btn-tonal" href="${costsLink(asset.id)}"><span>${this.t('unknown_do', { name: asset.name })}</span></a>`
            : html`<a class="d-btn-tonal" href="reports?view=time"><span>${i18n.t('ownership.open_reports')}</span></a>`}
        </div>
      `;
    }
    return html`
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderComparison(own)}
    `;
  }

  render() {
    const { own, choice, editing } = this;
    return html`
      ${this.isMobile ? html`
        <div class="m-screen">
          ${appBar({ title: this.t('title'), onBack: () => this.goBack() })}
          ${this.renderBody()}
        </div>
      ` : html`
        <div class="d-screen">
          <div class="d-header">
            <button class="d-icon-btn" aria-label="${i18n.t('common.back')}" title="${i18n.t('common.back')}" @click="${this.goBack}">${icon('arrow_back')}</button>
            <h1>${this.t('title')}</h1>
          </div>
          <div class="scroll">${this.renderBody()}</div>
        </div>
      `}
      ${own ? html`
        <car-offer-editor
          .editing="${editing === null || editing === 'new' ? editing : choice.cars[editing] ?? null}"
          .own="${own}"
          .km="${kmOf(own, choice)}"
          .months="${choice.years * 12}"
          @close="${() => { this.editing = null; }}"
          @save="${(e: CustomEvent<CarOffer>) => this.saveCar(e.detail)}"></car-offer-editor>
      ` : nothing}
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1280px; box-sizing: border-box; flex-shrink: 0; }
    .d-header { justify-content: flex-start; gap: 8px; }
    .hint { display: block; margin-top: 4px; }
    .hint strong { font-weight: 500; color: var(--pf-status-behind-text); }
    .d-seg { align-self: flex-start; }
    select.d-input { padding-right: 8px; }
    .verdict { font: 400 18px/26px 'Roboto', sans-serif; text-wrap: pretty; }
    .said { gap: 6px; }
    .better { display: flex; gap: 8px; text-wrap: pretty; }
    .better .m-icon { color: var(--md-sys-color-primary); }
    .fields { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }

    .plans { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 16px; }
    /* Its parts line up with those of the next car */
    .plan { box-sizing: border-box; display: grid; grid-row: span 5; grid-template-rows: subgrid; row-gap: 14px; align-items: start; }
    .rest { display: flex; flex-direction: column; gap: 14px; }
    .more { color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .rows { display: flex; flex-direction: column; gap: 8px; }
    .rows li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 8px; }
    .what { min-width: 0; overflow-wrap: anywhere; }
    .figure { font: 500 14px/20px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bar { grid-column: 1 / -1; display: block; height: 4px; border-radius: 2px; background: var(--md-sys-color-surface-container-high); overflow: hidden; }
    .bar > span { display: block; height: 100%; border-radius: 2px; background: var(--md-sys-color-primary); }
    .plan dl { grid-template-columns: minmax(0, 1fr); gap: 10px; padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .moments { padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .moments li, .known li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 28px; }
    .moments li { align-items: flex-start; padding: 4px 0; color: var(--md-sys-color-on-surface-variant); }
    .moments .muted { display: block; }
    .moments .figure { font-weight: 400; }
    .moments .chosen { color: var(--md-sys-color-on-surface); }
    .moments .chosen .what, .moments .chosen .figure { font-weight: 500; }
    .goal, .link { align-self: flex-start; }
    /* Their text lines up with the rest */
    .acts.own { margin-inline-start: -16px; gap: 0; }
    .link { color: var(--md-sys-color-primary); font-weight: 500; }

    details.d-panel { display: block; }
    summary { width: fit-content; border-radius: 4px; color: var(--md-sys-color-primary); font: 500 14px/20px 'Roboto', sans-serif; cursor: pointer; }
    details > :not(summary) { margin-top: 12px; }
    .known { max-width: 520px; }
    .emoji { display: inline-block; width: 22px; margin-inline-end: 6px; text-align: center; }

    a.d-btn-tonal { text-decoration: none; }
    .empty { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 48px 24px; text-align: center; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .empty p { max-width: 460px; }
    @media (max-width: 600px) {
      .plans { gap: 12px; grid-template-columns: minmax(0, 1fr); }
      .fields { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
      .when { grid-column: 1 / -1; }
      .d-seg { align-self: stretch; height: 44px; }
      .d-seg.small .d-seg-btn { flex: 1; height: 38px; justify-content: center; }
      summary { padding: 8px 0; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-car-choice': ViewCarChoice;
  }
}
