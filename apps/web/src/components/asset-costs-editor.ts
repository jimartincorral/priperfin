import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { assetCostsApi, type AssetCosts } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { choiceFor, fuelRows, inputFor, type Choice } from '../utils/ownership';
import { whole } from '../utils/savings-pace';
import { categoryTicks, tickStyles } from './category-ticks';

/**
 * Dialog to say which categories and bills are a cost of a home or car; a
 * bottom sheet on phones. Open while `assetId` is set. Saves by itself, then
 * fires `saved`; fires `close` when dismissed.
 */
@customElement('asset-costs-editor')
export class AssetCostsEditor extends LitElement {
  @property({ attribute: false }) costs: AssetCosts | null = null;
  @property({ attribute: false }) assetId: string | null = null;
  @state() private choice: Choice | null = null;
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

  private get asset() {
    return this.costs?.assets.find((a) => a.id === this.assetId);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('assetId')) return;
    this.choice = this.asset ? choiceFor(this.costs!, this.asset) : null;
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('assetId') && this.choice) {
      (this.renderRoot.querySelector('input:not(:disabled), button') as HTMLElement | null)?.focus();
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`ownership.${key}`, params);
  }

  private patch(patch: Partial<Choice>) {
    if (this.choice) this.choice = { ...this.choice, ...patch };
  }

  private flip(which: 'recurringIds' | 'fuelIds', id: string) {
    const next = new Set(this.choice![which]);
    if (!next.delete(id)) next.add(id);
    this.patch({ [which]: next });
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private async save() {
    if (this.saving || !this.choice || !this.assetId) return;
    this.saving = true;
    this.error = '';
    try {
      const { categoryIds, recurringIds, fuelIds } = this.choice;
      await assetCostsApi.setCosts(this.assetId, inputFor(categoryIds, recurringIds, fuelIds));
      this.dispatchEvent(new CustomEvent('saved'));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  /** What it is a cost of now, or that it probably is one of this. */
  private note(id: string, ownerId: string | null | undefined) {
    if (ownerId && ownerId !== this.assetId) {
      const name = this.costs!.assets.find((a) => a.id === ownerId)?.name ?? '';
      return html`<span class="hint">${this.t('taken', { name })}</span>`;
    }
    return this.choice!.suggested.has(id) ? html`<span class="tag">${this.t('suggested')}</span>` : undefined;
  }

  render() {
    const { costs, choice, asset } = this;
    if (!costs || !choice || !asset) return nothing;
    const { groups, bills, categoryIds, recurringIds, fuelIds } = choice;
    const loans = costs.loans.filter((l) => l.assetId === asset.id);
    const fuel = asset.kind === 'CAR' ? fuelRows(groups, categoryIds) : [];
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${this.t('choose_title', { name: asset.name })}</h2>
        <span>${this.t(bills.length ? 'choose_body_bills' : 'choose_body')}</span>
        <div class="list">
          ${loans.map((l) => html`
            <label class="check fixed">
              <input type="checkbox" checked disabled />
              <span class="name">${this.t('part_loan', { name: l.name })}<span class="hint">${this.t('loan_hint')}</span></span>
            </label>
          `)}
          <h3>${this.t('categories')}</h3>
          ${groups.length ? categoryTicks({
            groups,
            chosen: categoryIds,
            change: (chosen) => this.patch({ categoryIds: chosen }),
            note: (id) => this.note(id, costs.categories.find((c) => c.id === id)?.assetId),
          }) : html`<span class="hint">${this.t('categories_none')}</span>`}
          ${bills.length ? html`
            <h3>${this.t('bills')}</h3>
            ${bills.map((b) => html`
              <label class="check">
                <input type="checkbox" .checked="${recurringIds.has(b.id)}" @change="${() => this.flip('recurringIds', b.id)}" />
                <span class="name">${b.name} ${this.note(b.id, b.assetId) ?? nothing}</span>
                <span class="figure">${whole(Math.round(b.monthly))}</span>
              </label>
            `)}
          ` : nothing}
        </div>
        <div class="foot">
          ${fuel.length ? html`
            <div class="fuel" role="group" aria-labelledby="fuel">
              <span id="fuel">${this.t('fuel')}</span>
              <div class="chips">
                ${fuel.map((r) => html`
                  <button type="button" class="chip ${fuelIds.has(r.id) ? 'on' : ''}" aria-pressed="${fuelIds.has(r.id)}" @click="${() => this.flip('fuelIds', r.id)}">
                    ${r.icon ? html`<span aria-hidden="true">${r.icon}</span>` : nothing}${r.name}
                  </button>
                `)}
              </div>
            </div>
          ` : nothing}
          ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
          <div class="actions">
            <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
            <button type="submit" class="btn filled" ?disabled="${this.saving}">${i18n.t('common.save')}</button>
          </div>
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, tickStyles, css`
    h3 { margin: 12px 0 2px; font: 500 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); flex-shrink: 0; }
    h3:first-child { margin-top: 0; }
    .tag {
      display: inline-block;
      margin-inline-start: 6px;
      padding: 1px 8px;
      border-radius: 8px;
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
      font: 500 11px/16px 'Roboto', sans-serif;
      white-space: nowrap;
    }
    .fuel { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); font: 500 13px/18px 'Roboto', sans-serif; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; max-height: 92px; overflow-y: auto; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 32px;
      padding: 0 12px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 8px;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 500 13px/18px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .chip.on { border-color: transparent; background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    @media (max-width: 600px) { .chip { min-height: 44px; } }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'asset-costs-editor': AssetCostsEditor;
  }
}
