import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { cushionApi, type Cushion } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { essentialCost, essentialGroups } from '../utils/cushion';
import { whole } from '../utils/savings-pace';
import { categoryTicks, tickStyles } from './category-ticks';

/**
 * Dialog to say which categories are essential; a bottom sheet on phones. Open
 * while `cushion` is set. Saves by itself, then fires `saved` with the cushion
 * as it is now; fires `close` when dismissed.
 */
@customElement('cushion-essentials')
export class CushionEssentials extends LitElement {
  @property({ attribute: false }) cushion: Cushion | null = null;
  @state() private chosen = new Set<string>();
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
    this.chosen = new Set(this.cushion?.categories.filter((c) => c.isEssential).map((c) => c.id));
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('cushion') && this.cushion) {
      (this.renderRoot.querySelector('input:not(:disabled), button') as HTMLElement | null)?.focus();
    }
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`cushion.${key}`, params);
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private async save() {
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      const cushion = await cushionApi.setEssentials([...this.chosen]);
      this.dispatchEvent(new CustomEvent('saved', { detail: cushion }));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  render() {
    const { cushion } = this;
    if (!cushion) return nothing;
    const groups = essentialGroups(cushion.categories);
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${this.t('essentials_title')}</h2>
        <span>${this.t('essentials_body')}</span>
        <div class="list">
          ${cushion.loans > 0 ? html`
            <label class="check fixed">
              <input type="checkbox" checked disabled />
              <span class="name">${this.t('loans')}<span class="hint">${this.t('loans_hint')}</span></span>
              <span class="figure">${whole(Math.round(cushion.loans))}</span>
            </label>
          ` : nothing}
          ${groups.length
            ? categoryTicks({ groups, chosen: this.chosen, change: (chosen) => { this.chosen = chosen; } })
            : html`<span class="hint">${this.t('essentials_none')}</span>`}
        </div>
        <div class="foot">
          <div class="total" aria-live="polite">
            <strong>${this.t('essentials_total')}</strong>
            <strong class="figure">${whole(Math.round(essentialCost(cushion.categories, this.chosen, cushion.loans)))}</strong>
          </div>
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
    .total { display: flex; justify-content: space-between; gap: 12px; padding-top: 12px; border-top: 1px solid var(--md-sys-color-outline-variant); }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'cushion-essentials': CushionEssentials;
  }
}
