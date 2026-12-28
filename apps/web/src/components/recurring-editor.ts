import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { recurringApi, type RecurringCadence, type RecurringPayment } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { CADENCES, cadenceLabel, changedInput, draftIsValid, toInput, type RecurringDraft } from '../utils/recurring';

/**
 * Dialog to add or change a recurring payment; a bottom sheet on phones. Open
 * while `draft` is set. Saves by itself, then fires `saved` with the payment
 * in `detail`; fires `close` when dismissed.
 */
@customElement('recurring-editor')
export class RecurringEditor extends LitElement {
  @property({ attribute: false }) draft: RecurringDraft | null = null;
  @state() private form: RecurringDraft | null = null;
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
    if (!changed.has('draft')) return;
    this.form = this.draft ? { ...this.draft } : null;
    this.error = '';
    this.saving = false;
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('draft') && this.draft) {
      (this.renderRoot.querySelector('input[name="name"]') as HTMLInputElement | null)?.focus();
    }
  }

  private patch(patch: Partial<RecurringDraft>) {
    if (this.form) this.form = { ...this.form, ...patch };
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private async save() {
    const { form, draft } = this;
    if (!form || !draft || this.saving || !draftIsValid(form)) return;
    this.saving = true;
    this.error = '';
    try {
      let saved: RecurringPayment | null = null;
      if (form.id) {
        const changes = changedInput(draft, form);
        if (Object.keys(changes).length) saved = await recurringApi.update(form.id, changes);
      } else {
        saved = await recurringApi.create(toInput(form));
      }
      if (saved) this.dispatchEvent(new CustomEvent('saved', { detail: saved }));
      else this.close();
    } catch (e: any) {
      this.error = `${i18n.t('recurring.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  render() {
    const f = this.form;
    if (!f) return nothing;
    const t = (k: string) => i18n.t(`recurring.${k}`);
    const value = (e: Event) => (e.target as HTMLInputElement).value;

    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); this.save(); }}">
        <h2 id="title">${t(f.id ? 'edit' : 'add')}</h2>

        <label class="field">
          <span>${t('field_name')}</span>
          <input name="name" type="text" maxlength="100" required .value="${f.name}"
            @input="${(e: Event) => this.patch({ name: value(e) })}" />
        </label>

        <div class="pair">
          <label class="field">
            <span>${t('field_amount')}</span>
            <input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required .value="${f.amount}"
              @input="${(e: Event) => this.patch({ amount: value(e) })}" />
          </label>
          <label class="field">
            <span>${t('field_cadence')}</span>
            <select name="cadence" @change="${(e: Event) => this.patch({ cadence: value(e) as RecurringCadence })}">
              ${CADENCES.map((c) => html`<option value="${c}" ?selected="${c === f.cadence}">${cadenceLabel(c)}</option>`)}
            </select>
          </label>
        </div>

        <label class="check">
          <input name="varies" type="checkbox" .checked="${f.amountVaries}"
            @change="${(e: Event) => this.patch({ amountVaries: (e.target as HTMLInputElement).checked })}" />
          <span>
            ${t('field_varies')}
            <span class="hint">${t('field_varies_hint')}</span>
          </span>
        </label>

        <label class="field">
          <span>${t(f.id ? 'field_next_due' : 'field_due')}</span>
          <input name="due" type="date" required .value="${f.anchorDate}"
            @change="${(e: Event) => this.patch({ anchorDate: value(e) })}" />
        </label>

        <label class="field">
          <span>${t('field_match')}</span>
          <input name="match" type="text" maxlength="200" .value="${f.matchText}"
            @input="${(e: Event) => this.patch({ matchText: value(e) })}" />
          <span class="hint">${t('field_match_hint')}</span>
        </label>

        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}

        <div class="actions">
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || !draftIsValid(f)}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = dialogStyles;
}
