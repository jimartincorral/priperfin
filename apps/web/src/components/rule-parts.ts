import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { RulePart, RulePartKind } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { icon, mobileUI } from '../styles/mobile-ui';
import type { CashCategory } from '../utils/cash';
import { currencySymbol, getStoredCurrency } from '../utils/currency';
import { MOST_PARTS, categoryGroups } from '../utils/divisions';

const KINDS: RulePartKind[] = ['AMOUNT', 'PERCENT', 'REST'];
const newPart = (kind: RulePartKind, categoryId: string | null = null): RulePart =>
  ({ kind, value: null, categoryId, costObjectId: null, description: null });

/** What a rule that divides starts with: its category for what is left, and one more part. */
export const startParts = (categoryId: string | null): RulePart[] => [newPart('AMOUNT'), newPart('REST', categoryId)];

/** How a rule divides payments, part by part. Fires `change` with the new parts. */
@customElement('rule-parts')
export class RuleParts extends LitElement {
  @property({ attribute: false }) parts: RulePart[] = [];
  @property({ attribute: false }) categories: CashCategory[] = [];
  @property({ attribute: false }) costObjects: { id: string; name: string; icon?: string | null }[] = [];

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
    return i18n.t(`divide.${key}`, params);
  }

  private change(parts: RulePart[]) {
    this.dispatchEvent(new CustomEvent('change', { detail: parts }));
  }

  private patch(at: number, patch: Partial<RulePart>) {
    this.change(this.parts.map((p, i) => (i === at ? { ...p, ...patch } : p)));
  }

  /** One part takes the rest: giving it to another takes it from the first. */
  private setKind(at: number, kind: RulePartKind) {
    this.change(this.parts.map((p, i) => {
      if (i === at) return { ...p, kind, value: null };
      return kind === 'REST' && p.kind === 'REST' ? { ...p, kind: 'AMOUNT' as const, value: null } : p;
    }));
  }

  private drop(at: number) {
    const parts = this.parts.filter((_, i) => i !== at);
    if (!parts.some((p) => p.kind === 'REST')) parts[parts.length - 1] = { ...parts[parts.length - 1], kind: 'REST', value: null };
    this.change(parts);
  }

  private renderPart(p: RulePart, at: number) {
    const value = (e: Event) => (e.target as HTMLInputElement).value;
    const kindLabel = { AMOUNT: 'part_amount', PERCENT: 'part_percent', REST: 'kind_rest' };
    return html`
      <div class="part" role="group" aria-label="${this.t('part', { n: at + 1 })}">
        <div class="line">
          <label class="field">
            <span>${this.t('takes')}</span>
            <select name="kind" @change="${(e: Event) => this.setKind(at, value(e) as RulePartKind)}">
              ${KINDS.filter((k) => p.kind !== 'REST' || k === 'REST').map((k) => html`
                <option value="${k}" .selected="${k === p.kind}">${this.t(kindLabel[k])}</option>
              `)}
            </select>
          </label>
          ${p.kind === 'REST' ? nothing : html`
            <label class="field value">
              <span>${p.kind === 'AMOUNT' ? currencySymbol(getStoredCurrency()) : '%'}</span>
              <input name="value" type="number" inputmode="decimal" step="any" min="0" max="${p.kind === 'PERCENT' ? 99.99 : nothing}"
                .value="${p.value === null ? '' : String(Number(p.value))}"
                @change="${(e: Event) => this.patch(at, { value: value(e) ? Math.round(Number(value(e)) * 100) / 100 : null })}" />
            </label>
          `}
          ${this.parts.length > 2 ? html`
            <button type="button" class="icon" title="${i18n.t('splits.remove')}" aria-label="${i18n.t('splits.remove')} ${at + 1}"
              @click="${() => this.drop(at)}">${icon('close', 18)}</button>
          ` : nothing}
        </div>
        <label class="field">
          <span>${i18n.t('common.category')}</span>
          <select name="category" @change="${(e: Event) => this.patch(at, { categoryId: value(e) || null })}">
            <option value="" .selected="${!p.categoryId}">${i18n.t('common.uncategorized')}</option>
            ${categoryGroups(this.categories, true, [p.categoryId]).map(({ label, choices }) => {
              const options = choices.map((c) => html`<option value="${c.id}" .selected="${c.id === p.categoryId}">${c.label}</option>`);
              return label ? html`<optgroup label="${label}">${options}</optgroup>` : options;
            })}
          </select>
        </label>
        <div class="${this.costObjects.length ? 'pair' : ''}">
          <label class="field">
            <span>${this.t('note')}</span>
            <input name="note" type="text" maxlength="200" .value="${p.description ?? ''}"
              @change="${(e: Event) => this.patch(at, { description: value(e).trim() || null })}" />
          </label>
          ${this.costObjects.length ? html`
            <label class="field">
              <span>${i18n.t('splits.cost_object')}</span>
              <select name="cost-object" @change="${(e: Event) => this.patch(at, { costObjectId: value(e) || null })}">
                <option value="" .selected="${!p.costObjectId}">${i18n.t('cost_objects.unassigned')}</option>
                ${this.costObjects.map((c) => html`<option value="${c.id}" .selected="${c.id === p.costObjectId}">${[c.icon, c.name].filter(Boolean).join(' ')}</option>`)}
              </select>
            </label>
          ` : nothing}
        </div>
      </div>
    `;
  }

  render() {
    return html`
      ${this.parts.map((p, i) => this.renderPart(p, i))}
      ${this.parts.length < MOST_PARTS ? html`
        <button type="button" class="add" @click="${() => this.change([...this.parts, newPart('AMOUNT')])}">
          ${icon('add', 18)}<span>${i18n.t('splits.add')}</span>
        </button>
      ` : nothing}
    `;
  }

  static styles = [mobileUI, dialogStyles, css`
    :host { display: flex; flex-direction: column; gap: 14px; font: 400 14px/20px 'Roboto', sans-serif; }
    .part { display: flex; flex-direction: column; gap: 10px; }
    .part + .part { padding-top: 14px; border-top: 1px solid var(--md-sys-color-outline-variant); }
    .line { display: flex; align-items: flex-end; gap: 8px; }
    .line .field { flex: 1; }
    .line .value { flex: 0 0 112px; }
    .icon, .add { border: none; background: none; cursor: pointer; }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 44px;
      padding: 0;
      border-radius: 20px;
      color: var(--md-sys-color-on-surface-variant);
      flex-shrink: 0;
    }
    .add { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0; align-self: flex-start; color: var(--md-sys-color-primary); font: 500 14px/20px 'Roboto', sans-serif; }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'rule-parts': RuleParts;
  }
}
