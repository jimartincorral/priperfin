import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { assetCostsApi, assetsApi, type Asset, type AssetCost } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { icon, mobileUI } from '../styles/mobile-ui';
import { rateText } from '../utils/loans';
import { ASSET_GLYPHS, costLine, costsLink } from '../utils/ownership';
import { formatDay, money, todayHere } from '../utils/recurring';
import './asset-editor';

/**
 * A home, a car and other valuables, with what they are worth typed in by
 * hand. It loads and saves by itself; `changed` tells the screen around it
 * that net worth is different now.
 */
@customElement('asset-list')
export class AssetList extends LitElement {
  @state() private assets: Asset[] | null = null;
  /** What each costs; until it is known the list does without. */
  @state() private costs: AssetCost[] = [];
  @state() private error = '';
  @state() private busy = false;
  @state() private editing: Asset | 'new' | null = null;
  @state() private openId: string | null = null;
  /** The one whose value is being typed in. */
  @state() private valueFor: string | null = null;
  /** The day of the value being corrected; null for a new one. */
  @state() private was: string | null = null;
  @state() private value = '';
  @state() private day = '';

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`assets.${key}`, params);
  }

  async load() {
    try {
      this.assets = await assetsApi.getAll();
      this.error = '';
    } catch (e: any) {
      this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
      return;
    }
    void this.loadCosts();
  }

  private async loadCosts() {
    if (!this.assets?.length) return;
    try {
      this.costs = (await assetCostsApi.get()).assets;
    } catch (e) {
      console.error('[Assets] costs failed', e);
    }
  }

  /** Saves, then shows everything as it is after it. */
  private async change(save: () => Promise<unknown>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      await save();
      await this.changed();
      return true;
    } catch (e: any) {
      const failed = `${this.t('save_failed')}: ${e?.message ?? e}`;
      await this.load();
      this.error = failed;
      return false;
    } finally {
      this.busy = false;
    }
  }

  private async changed() {
    await this.load();
    this.dispatchEvent(new CustomEvent('changed'));
  }

  private startValue(a: Asset, correct?: { day: string; value: number }) {
    this.valueFor = a.id;
    this.was = correct?.day ?? null;
    this.value = correct ? String(correct.value) : '';
    this.day = correct?.day ?? todayHere();
    void this.updateComplete.then(() => (this.renderRoot.querySelector('input[name="value"]') as HTMLInputElement | null)?.focus());
  }

  private async saveValue(a: Asset) {
    const value = Number(this.value);
    if (this.value === '' || !(value >= 0) || !this.day) return;
    if (await this.change(() => assetsApi.setValue(a.id, this.day, value, this.was ?? undefined))) this.valueFor = null;
  }

  private async deleteAsset(a: Asset) {
    if (!window.confirm(this.t('delete_confirm', { name: a.name }))) return;
    if (await this.change(() => assetsApi.remove(a.id))) this.openId = null;
  }

  render() {
    const list = this.assets;
    return html`
      <section class="d-panel">
        <div class="head">
          <h2>${this.t('title')}</h2>
          ${list?.length ? html`
            <button class="d-btn-text" @click="${() => { this.editing = 'new'; }}">${icon('add', 18)}<span>${this.t('add_short')}</span></button>
          ` : nothing}
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${list && !list.length ? html`
          <div class="empty">
            <p>${this.t('empty')}</p>
            <button class="d-btn-tonal" @click="${() => { this.editing = 'new'; }}">${icon('add', 18)}<span>${this.t('add')}</span></button>
          </div>
        ` : nothing}
        ${list?.map((a) => this.renderAsset(a))}
      </section>

      <asset-editor
        .editing="${this.editing}"
        .today="${todayHere()}"
        @close="${() => { this.editing = null; }}"
        @saved="${() => { this.editing = null; void this.changed(); }}"></asset-editor>
    `;
  }

  private renderAsset(a: Asset) {
    const today = todayHere();
    const open = this.openId === a.id;
    const typed = a.values.find((v) => v.day === a.valuedOn);
    const sold = typed?.value === 0;
    return html`
      <article>
        <div class="line">
          ${icon(ASSET_GLYPHS[a.kind], 20)}
          <h3>${a.name}</h3>
          <span class="worth">${money(a.worth)}</span>
        </div>
        <p class="muted">
          ${sold
            ? this.t('sold', { date: formatDay(a.valuedOn!, today) })
            : a.yearlyChange && typed
              ? this.t(a.yearlyChange > 0 ? 'value_up' : 'value_down', {
                  value: money(typed.value), date: formatDay(typed.day, today), percent: rateText(Math.abs(a.yearlyChange)),
                })
              : a.valuedOn ? this.t('value_from', { date: formatDay(a.valuedOn, today) }) : nothing}
        </p>

        ${this.renderCosts(a, open)}

        ${this.valueFor === a.id && !this.was ? this.renderValueForm(a) : html`
          <div class="acts">
            <button class="d-btn-tonal" @click="${() => this.startValue(a)}">${icon('sell', 18)}<span>${this.t('update_value')}</span></button>
            <button class="d-btn-text" @click="${() => { this.editing = a; }}">${icon('edit', 18)}<span>${this.t('edit_short')}</span></button>
            <button class="d-btn-text" aria-expanded="${open}" @click="${() => { this.openId = open ? null : a.id; }}">
              <span>${this.t(open ? 'less' : 'more')}</span>${icon(open ? 'expand_less' : 'expand_more', 18)}
            </button>
          </div>
        `}

        ${open ? html`
          <div class="details">
            <h4>${this.t('values')}</h4>
            <ul>
              ${a.values.map((v, i) => this.valueFor === a.id && this.was === v.day ? html`<li>${this.renderValueForm(a)}</li>` : html`
                <li>
                  <span class="what">${formatDay(v.day, today)}${i === a.values.length - 1 ? html` <span class="muted">${this.t('first_value')}</span>` : nothing}</span>
                  <span class="figure">${money(v.value)}</span>
                  <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('value_correct')}" aria-label="${this.t('value_correct')}: ${formatDay(v.day, today)}"
                    @click="${() => this.startValue(a, v)}">${icon('edit', 18)}</button>
                  ${a.values.length > 1 ? html`
                    <button class="d-icon-btn small" ?disabled="${this.busy}" title="${this.t('value_remove')}" aria-label="${this.t('value_remove')}: ${formatDay(v.day, today)}"
                      @click="${() => this.change(() => assetsApi.removeValue(a.id, v.day))}">${icon('delete', 18)}</button>
                  ` : nothing}
                </li>
              `)}
            </ul>
            <div class="acts">
              <button class="d-btn-text destructive" ?disabled="${this.busy}" @click="${() => this.deleteAsset(a)}">${icon('delete', 18)}<span>${this.t('delete')}</span></button>
            </div>
          </div>
        ` : nothing}
      </article>
    `;
  }

  /** To what it costs. Of a ring there is nothing to say, unless they ask. */
  private renderCosts(a: Asset, open: boolean) {
    const cost = this.costs.find((c) => c.id === a.id);
    const line = costLine(cost);
    if (!line && !open && (a.kind === 'OTHER' || cost?.soldOn)) return nothing;
    return html`
      <a class="costs" href="${costsLink(a.id)}">
        <span>${line ?? i18n.t('ownership.see')}</span>${icon('chevron_right', 18)}
      </a>
    `;
  }

  /** For a new value, or to correct one that was typed in. */
  private renderValueForm(a: Asset) {
    return html`
      <form class="value" @submit="${(e: Event) => { e.preventDefault(); void this.saveValue(a); }}">
        <label>
          <span>${this.t('field_value')}</span>
          <input class="d-input" name="value" type="number" inputmode="decimal" step="0.01" min="0" required
            .value="${this.value}" @input="${(e: Event) => { this.value = (e.target as HTMLInputElement).value; }}" />
        </label>
        <label>
          <span>${this.t('field_day')}</span>
          <input class="d-input" name="day" type="date" required max="${todayHere()}"
            .value="${this.day}" @change="${(e: Event) => { this.day = (e.target as HTMLInputElement).value; }}" />
        </label>
        ${this.was ? nothing : html`<p class="muted wide">${this.t('value_hint')}</p>`}
        <div class="acts wide">
          <button class="d-btn small" ?disabled="${this.busy || this.value === ''}">${i18n.t('common.save')}</button>
          <button type="button" class="d-btn-text" @click="${() => { this.valueFor = null; this.was = null; }}">${i18n.t('common.cancel')}</button>
        </div>
      </form>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; min-width: 0; height: auto; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p, h2, h3, h4, ul { margin: 0; padding: 0; }
    ul { list-style: none; }
    button { border: none; }
    .d-panel { height: auto; overflow: visible; padding: 16px 18px; gap: 12px; }
    .head { display: flex; align-items: center; justify-content: space-between; min-height: 36px; margin: -6px 0; }
    h2 { font: 500 16px/22px 'Roboto', sans-serif; }
    h3 { flex: 1; font: 500 14px/20px 'Roboto', sans-serif; overflow-wrap: anywhere; min-width: 0; }
    h4 { font: 500 13px/18px 'Roboto', sans-serif; }
    article { display: flex; flex-direction: column; gap: 4px; }
    article + article { padding-top: 14px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .line { display: flex; align-items: center; gap: 10px; }
    .line .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .worth { font: 500 18px/24px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .costs { display: inline-flex; align-items: center; align-self: flex-start; gap: 2px; padding: 4px 0; color: var(--md-sys-color-primary); font: 500 13px/18px 'Roboto', sans-serif; text-decoration: none; }
    .costs:hover span:first-child { text-decoration: underline; }
    .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 6px; }
    .empty { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
    .empty p { color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .value { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; margin-top: 8px; }
    li .value { width: 100%; margin: 6px 0 10px; }
    .value .wide { grid-column: 1 / -1; }
    label > span { display: block; margin-bottom: 4px; font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .d-input { width: 100%; min-width: 0; box-sizing: border-box; }
    .details { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .details ul { max-height: 260px; overflow-y: auto; }
    li { display: flex; align-items: center; gap: 4px; min-height: 40px; }
    li .what { flex: 1; min-width: 0; font: 400 13px/18px 'Roboto', sans-serif; }
    .figure { margin: 0 4px 0 8px; font: 400 13px/18px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }

    @media (max-width: 600px) {
      .d-panel { padding: 16px; }
      .d-btn.small, .d-btn-tonal, .d-btn-text { min-height: 44px; border-radius: 22px; }
      .d-icon-btn.small { width: 44px; height: 44px; min-width: 44px; border-radius: 22px; }
      .d-input { height: 44px; font-size: 16px; }
      .costs { min-height: 36px; }
      li { min-height: 48px; gap: 0; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'asset-list': AssetList;
  }
}
