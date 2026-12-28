import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { savingsApi, type SavingsOption, type SavingsPot } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { signedMoney } from '../utils/trends';

/**
 * Dialog to say which accounts and investments are savings; a bottom sheet on
 * phones. Open while `pot` is set. Saves by itself, then fires `saved`; fires
 * `close` when dismissed.
 */
@customElement('savings-sources')
export class SavingsSources extends LitElement {
  @property({ attribute: false }) pot: SavingsPot | null = null;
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
    if (!changed.has('pot')) return;
    this.chosen = new Set(this.pot?.options.filter((o) => o.counted).map((o) => o.id));
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('pot') && this.pot) {
      (this.renderRoot.querySelector('input') as HTMLInputElement | null)?.focus();
    }
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private toggle(id: string) {
    const chosen = new Set(this.chosen);
    if (!chosen.delete(id)) chosen.add(id);
    this.chosen = chosen;
  }

  private async save() {
    if (!this.pot || this.saving) return;
    this.saving = true;
    this.error = '';
    const ids = (kind: SavingsOption['kind']) =>
      this.pot!.options.filter((o) => o.kind === kind && this.chosen.has(o.id)).map((o) => o.id);
    try {
      await savingsApi.setSources({ accountIds: ids('account'), investmentIds: ids('investment') });
      this.dispatchEvent(new CustomEvent('saved'));
    } catch (e: any) {
      this.error = `${i18n.t('savings.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private renderGroup(kind: SavingsOption['kind']) {
    const options = this.pot!.options.filter((o) => o.kind === kind);
    if (!options.length) return nothing;
    return html`
      <fieldset>
        <legend>${i18n.t(`savings.group_${kind}`)}</legend>
        ${options.map((o) => html`
          <label class="check">
            <input type="checkbox" .checked="${this.chosen.has(o.id)}" @change="${() => this.toggle(o.id)}" />
            <span class="name">${o.name}</span>
            <span class="mono">${signedMoney(o.amount)}</span>
          </label>
        `)}
        ${kind === 'investment' ? html`<span class="hint">${i18n.t('savings.investment_hint')}</span>` : nothing}
      </fieldset>
    `;
  }

  render() {
    const { pot } = this;
    if (!pot) return nothing;
    const total = pot.options
      .filter((o) => this.chosen.has(o.id))
      .reduce((sum, o) => sum + Math.round(o.amount * 100), 0) / 100;

    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${i18n.t('savings.choose_title')}</h2>
        <span>${i18n.t('savings.choose_body')}</span>
        ${this.renderGroup('account')}
        ${this.renderGroup('investment')}
        <div class="total" aria-live="polite">
          ${this.chosen.size
            ? html`<strong>${i18n.t('savings.choose_total')}</strong><strong class="mono">${signedMoney(total)}</strong>`
            : html`<span class="hint">${i18n.t('savings.choose_none')}</span>`}
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [dialogStyles, css`
    fieldset { margin: 0; padding: 0; border: none; min-width: 0; }
    legend { padding: 0 0 4px; font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .check { align-items: center; min-height: 44px; }
    .check input { margin: 0; }
    .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .mono { font-family: 'Roboto Mono', ui-monospace, monospace; white-space: nowrap; }
    .total {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      min-height: 20px;
      padding-top: 12px;
      border-top: 1px solid var(--md-sys-color-outline-variant);
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'savings-sources': SavingsSources;
  }
}
