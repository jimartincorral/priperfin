import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { investmentsApi, type Investment } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';

/** The fields, as text while they are being typed. */
interface Form {
  name: string;
  value: string;
  day: string;
  openingAmount: string;
  openingDay: string;
}

const amount = (text: string) => Math.max(0, Number(text) || 0);

/**
 * Dialog to add an investment or change what it started with; a bottom sheet
 * on phones. Open while `editing` is an investment or `new`. Saves by itself,
 * then fires `saved`; fires `close` when dismissed.
 */
@customElement('investment-editor')
export class InvestmentEditor extends LitElement {
  @property({ attribute: false }) editing: Investment | 'new' | null = null;
  /** YYYY-MM-DD */
  @property() today = '';
  @state() private form: Form | null = null;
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
    if (!changed.has('editing')) return;
    const from = this.editing;
    this.form = from && {
      name: from === 'new' ? '' : from.name,
      value: '',
      day: this.today,
      openingAmount: from === 'new' || !from.openingAmount ? '' : String(from.openingAmount),
      openingDay: from === 'new' ? '' : from.openingDay ?? '',
    };
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('editing') && this.editing) {
      (this.renderRoot.querySelector('input[name="name"]') as HTMLInputElement | null)?.focus();
    }
  }

  private patch(patch: Partial<Form>) {
    if (this.form) this.form = { ...this.form, ...patch };
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private async save() {
    const { form, editing } = this;
    if (!form || !editing || this.saving || !form.name.trim()) return;
    this.saving = true;
    this.error = '';
    const input = {
      name: form.name.trim(),
      openingAmount: amount(form.openingAmount),
      openingDay: form.openingDay || null,
    };
    try {
      if (editing === 'new') {
        await investmentsApi.create({
          ...input,
          ...(form.value === '' ? {} : { worth: { day: form.day || this.today, value: amount(form.value) } }),
        });
      } else {
        await investmentsApi.update(editing.id, input);
      }
      this.dispatchEvent(new CustomEvent('saved'));
    } catch (e: any) {
      this.error = `${i18n.t('investments.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  render() {
    const f = this.form;
    if (!f) return nothing;
    const t = (k: string) => i18n.t(`investments.${k}`);
    const set = (key: keyof Form) => (e: Event) => this.patch({ [key]: (e.target as HTMLInputElement).value });
    const isNew = this.editing === 'new';

    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${t(isNew ? 'add' : 'edit')}</h2>

        <label class="field">
          <span>${t('field_name')}</span>
          <input name="name" type="text" maxlength="120" required .value="${f.name}" @input="${set('name')}" />
          ${isNew ? html`<span class="hint">${t('field_name_hint')}</span>` : nothing}
        </label>

        ${isNew ? html`
          <div class="pair">
            <label class="field">
              <span>${t('field_value')}</span>
              <input name="value" type="number" inputmode="decimal" step="0.01" min="0" .value="${f.value}" @input="${set('value')}" />
            </label>
            <label class="field">
              <span>${t('field_value_day')}</span>
              <input name="day" type="date" max="${this.today}" .value="${f.day}" @change="${set('day')}" />
            </label>
          </div>
        ` : nothing}

        <div>
          <div class="pair">
            <label class="field">
              <span>${t('field_opening')}</span>
              <input name="opening" type="number" inputmode="decimal" step="0.01" min="0" .value="${f.openingAmount}" @input="${set('openingAmount')}" />
            </label>
            <label class="field">
              <span>${t('field_opening_day')}</span>
              <input name="openingDay" type="date" max="${this.today}" .value="${f.openingDay}" @change="${set('openingDay')}" />
            </label>
          </div>
          <span class="hint" style="margin-top: 6px">${t('field_opening_hint')}</span>
        </div>

        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}

        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || !f.name.trim()}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = dialogStyles;
}

declare global {
  interface HTMLElementTagNameMap {
    'investment-editor': InvestmentEditor;
  }
}
