import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { assetsApi, type Asset, type AssetKind } from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';

/** The fields, as text while they are being typed. */
interface Form {
  name: string;
  kind: AssetKind;
  worth: string;
  since: string;
  paid: string;
  change: string;
}

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

const KINDS: AssetKind[] = ['HOME', 'CAR', 'OTHER'];

/**
 * Dialog to add a home, a car or another valuable, or change it; a bottom
 * sheet on phones. Open while `editing` is one or `new`. Saves by itself, then
 * fires `saved`; fires `close` when dismissed.
 */
@customElement('asset-editor')
export class AssetEditor extends LitElement {
  @property({ attribute: false }) editing: Asset | 'new' | null = null;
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
    const first = from && from !== 'new' ? from.values.at(-1) : undefined;
    this.form = from && {
      name: from === 'new' ? '' : from.name,
      kind: from === 'new' ? 'HOME' : from.kind,
      worth: '',
      since: first?.day ?? '',
      paid: first ? String(first.value) : '',
      change: from === 'new' || from.yearlyChange === null ? '' : String(from.yearlyChange),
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
    const { form: f, editing, today } = this;
    if (!f || !editing || this.saving || !f.name.trim()) return;
    this.saving = true;
    this.error = '';
    const input = { name: f.name.trim(), kind: f.kind, yearlyChange: f.change === '' ? null : Number(f.change) };
    try {
      if (editing === 'new') {
        // Worth what was paid for it until today's figure
        const earlier = f.since && f.since < today;
        const now = { day: today, value: Number(f.worth) };
        const { id } = await assetsApi.create({
          ...input,
          worth: earlier ? { day: f.since, value: f.paid === '' ? now.value : Number(f.paid) } : now,
        });
        if (earlier) await assetsApi.setValue(id, now.day, now.value);
      } else {
        await assetsApi.update(editing.id, input);
        await this.saveFirst(editing, f.since, Number(f.paid));
      }
      this.dispatchEvent(new CustomEvent('saved'));
    } catch (e: any) {
      this.error = `${i18n.t('assets.save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  /** The day it became theirs and what they paid, when either is different. */
  private async saveFirst(asset: Asset, day: string, value: number) {
    const first = asset.values.at(-1);
    if (!first || (day === first.day && value === first.value)) return;
    // The only value is what it is worth now: an earlier one comes before it
    const before = asset.values.length === 1 && day < first.day;
    await assetsApi.setValue(asset.id, day, value, before ? undefined : first.day);
  }

  /** It cannot have become theirs after a later value. */
  private get lastSince(): string {
    const second = this.editing && this.editing !== 'new' ? this.editing.values.at(-2) : undefined;
    return second ? dayBefore(second.day) : this.today;
  }

  render() {
    const f = this.form;
    if (!f) return nothing;
    const t = (k: string) => i18n.t(`assets.${k}`);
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

        <div class="pair">
          <label class="field">
            <span>${t('field_name')}</span>
            <input name="name" type="text" maxlength="120" required .value="${f.name}" @input="${set('name')}" />
          </label>
          <label class="field">
            <span>${t('field_kind')}</span>
            <select name="kind" @change="${set('kind')}">
              ${KINDS.map((kind) => html`<option value="${kind}" ?selected="${kind === f.kind}">${t(`kind_${kind.toLowerCase()}`)}</option>`)}
            </select>
          </label>
        </div>

        ${isNew ? html`
          <label class="field">
            <span>${t('field_worth')}</span>
            <input name="worth" type="number" inputmode="decimal" step="0.01" min="0" required .value="${f.worth}" @input="${set('worth')}" />
          </label>
          <div>
            <div class="pair">
              <label class="field">
                <span>${t('field_since')}</span>
                <input name="since" type="date" max="${this.today}" .value="${f.since}" @change="${set('since')}" />
              </label>
              <label class="field">
                <span>${t('field_paid')}</span>
                <input name="paid" type="number" inputmode="decimal" step="0.01" min="0" .value="${f.paid}" @input="${set('paid')}" />
              </label>
            </div>
            <span class="hint" style="margin-top: 6px">${t('field_since_hint')}</span>
          </div>
        ` : html`
          <div>
            <div class="pair">
              <label class="field">
                <span>${t('field_since_edit')}</span>
                <input name="since" type="date" required max="${this.lastSince}" .value="${f.since}" @change="${set('since')}" />
              </label>
              <label class="field">
                <span>${t('field_paid_edit')}</span>
                <input name="paid" type="number" inputmode="decimal" step="0.01" min="0" required .value="${f.paid}" @input="${set('paid')}" />
              </label>
            </div>
            <span class="hint" style="margin-top: 6px">${t('field_since_edit_hint')}</span>
          </div>
        `}

        <label class="field">
          <span>${t('field_change')}</span>
          <input name="change" type="number" inputmode="decimal" step="0.01" min="-90" max="50" .value="${f.change}" @input="${set('change')}" />
          <span class="hint">${t('field_change_hint')}</span>
        </label>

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
    'asset-editor': AssetEditor;
  }
}
