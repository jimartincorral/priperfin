import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  payeesApi, suggestionsApi, type Payee, type PayeeInput, type PayeeList, type PayeePreview,
} from '../api/client';
import { i18n } from '../i18n/i18n';
import { dialogStyles } from '../styles/dialog';
import { icon, mobileUI } from '../styles/mobile-ui';
import { categoryChoices, type CashCategory } from '../utils/cash';
import { countText, plain, previewText } from '../utils/payees';
import { NOTIFY_EVENT, type ToastDetail } from './app-toast';

/** What to name: one that has a name, one shown without, or who a payment was with. */
export type PayeeToEdit = { payee: Payee } | { key: string } | { transactionId: string };

interface Form {
  /** The name being changed; null for a new one. */
  id: string | null;
  name: string;
  words: string[];
  ibans: string[];
  categoryId: string;
  categorise: boolean;
}

/** While typing, how long to wait before looking which payments it is about. */
const PAUSE = 300;

/**
 * Dialog to name a shop, company or person, change that or take the name away;
 * a bottom sheet on phones. Open while `editing` is set. Saves by itself, then
 * fires `saved` with the id, null once the name is gone; fires `close` when
 * dismissed. `changed` also tells that an undo was pressed afterwards.
 */
@customElement('payee-editor')
export class PayeeEditor extends LitElement {
  @property({ attribute: false }) editing: PayeeToEdit | null = null;
  @property({ attribute: false }) categories: CashCategory[] = [];
  @state() private form: Form | null = null;
  @state() private known: PayeeList['payees'] = [];
  @state() private preview: PayeePreview | null = null;
  @state() private saving = false;
  @state() private error = '';
  private asked = 0;
  private timer?: number;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    window.clearTimeout(this.timer);
    this.asked++;
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`payees.${key}`, params);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('editing')) return;
    this.form = null;
    this.preview = null;
    this.error = '';
    this.saving = false;
    this.asked++;
    if (this.editing) void this.start(this.editing);
  }

  private async start(from: PayeeToEdit) {
    try {
      const [all, form] = await Promise.all([payeesApi.getAll(), this.formFor(from)]);
      if (this.editing !== from) return;
      this.known = all.payees;
      this.form = form;
      void this.look();
      await this.updateComplete;
      const name = this.renderRoot.querySelector<HTMLInputElement>('input[name="name"]');
      name?.focus();
      name?.select();
    } catch (e: any) {
      if (this.editing === from) this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  private async formFor(from: PayeeToEdit): Promise<Form> {
    const formOf = (p: Payee): Form => ({
      id: p.id, name: p.name, words: [...p.words], ibans: [...p.ibans], categoryId: p.categoryId ?? '', categorise: true,
    });
    if ('payee' in from) return formOf(from.payee);
    const transactionId = 'key' in from ? (await payeesApi.details({ key: from.key })).payments[0]?.id : from.transactionId;
    if (!transactionId) throw new Error(this.t('gone'));
    const { payee, name, words, ibans } = await payeesApi.propose(transactionId);
    return payee ? formOf(payee) : { id: null, name, words, ibans, categoryId: '', categorise: true };
  }

  private patch(patch: Partial<Form>) {
    if (this.form) this.form = { ...this.form, ...patch };
  }

  /** Its payments are looked for again once the typing pauses. */
  private recognise(patch: Pick<Form, 'words'> | Pick<Form, 'ibans'>) {
    this.patch(patch);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.look(), PAUSE);
  }

  private get words() {
    return this.form?.words.map((w) => w.trim()).filter(Boolean) ?? [];
  }

  private async look() {
    const { form } = this;
    if (!form) return;
    const asked = ++this.asked;
    try {
      const preview = await payeesApi.preview({ ...(form.id && { id: form.id }), words: this.words, ibans: form.ibans });
      if (asked === this.asked) this.preview = preview;
    } catch (e) {
      // Saving says what is wrong
      console.error('[Payees] preview failed', e);
      if (asked === this.asked) this.preview = null;
    }
  }

  private typeName(name: string) {
    const same = this.sameName(name);
    this.patch({ name, ...(same?.categoryId && !this.form?.categoryId && { categoryId: same.categoryId }) });
  }

  /** One with this name already, which what is new then goes with. */
  private sameName(name: string) {
    return this.form?.id ? undefined : this.known.find((p) => plain(p.name) === plain(name));
  }

  private close() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  private notify(detail: ToastDetail) {
    window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail }));
  }

  private async send(work: () => Promise<{ id: string | null; toast: ToastDetail }>) {
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      const { id, toast } = await work();
      this.notify(toast);
      this.dispatchEvent(new CustomEvent('saved', { detail: id }));
    } catch (e: any) {
      this.error = `${this.t('save_failed')}: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }

  private save() {
    const { form } = this;
    if (!form || !form.name.trim()) return;
    const { id, categoryId, categorise, ibans } = form;
    const input: PayeeInput = {
      name: form.name.trim(),
      words: this.words,
      ibans,
      categoryId: categoryId || null,
      categorise: !!categoryId && categorise,
    };
    return this.send(async () => {
      const { payee, categorised } = id ? await payeesApi.update(id, input) : await payeesApi.create(input);
      const count = categorised?.transactionIds.length ?? 0;
      return {
        id: payee.id,
        toast: count
          ? {
              message: countText('saved_categories', count),
              action: { label: i18n.t('suggestions.undo'), run: () => void this.undo(categorised!) },
            }
          : { message: this.t('saved') },
      };
    });
  }

  private async undo(categorised: { categoryId: string; transactionIds: string[] }) {
    try {
      await suggestionsApi.undoCategories([categorised]);
      this.dispatchEvent(new CustomEvent('changed'));
    } catch (e: any) {
      this.notify({ message: `${this.t('save_failed')}: ${e?.message ?? e}` });
    }
  }

  private removeName(id: string) {
    // As it is saved, not as it is typed now
    const name = this.known.find((p) => p.id === id)?.name ?? this.form!.name;
    if (!window.confirm(this.t('remove_confirm', { name }))) return;
    return this.send(async () => {
      await payeesApi.remove(id);
      return { id: null, toast: { message: this.t('removed', { name }) } };
    });
  }

  private renderWords(form: Form) {
    const set = (at: number, value: string | null) =>
      this.recognise({ words: value === null ? form.words.filter((_, i) => i !== at) : form.words.map((w, i) => (i === at ? value : w)) });
    return html`
      <div class="field" role="group" aria-labelledby="words">
        <span id="words">${this.t('words')}</span>
        ${form.words.map((w, i) => html`
          <div class="word">
            <input type="text" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false"
              aria-label="${this.t('word', { n: i + 1 })}" .value="${w}"
              @input="${(e: Event) => set(i, (e.target as HTMLInputElement).value)}" />
            ${form.words.length > 1 || form.ibans.length ? html`
              <button type="button" class="icon" title="${this.t('remove_word')}" aria-label="${this.t('remove_word')}: ${w}" @click="${() => set(i, null)}">${icon('close', 18)}</button>
            ` : nothing}
          </div>
        `)}
        <button type="button" class="add" @click="${this.addWord}">${icon('add', 18)}<span>${this.t('add_word')}</span></button>
        <span class="hint">${this.t('words_hint')}</span>
      </div>
    `;
  }

  private async addWord() {
    this.patch({ words: [...this.form!.words, ''] });
    await this.updateComplete;
    [...this.renderRoot.querySelectorAll<HTMLInputElement>('.word input')].pop()?.focus();
  }

  private renderAccounts(form: Form) {
    if (!form.ibans.length) return nothing;
    return html`
      <div class="field" role="group" aria-labelledby="accounts">
        <span id="accounts">${this.t('accounts')}</span>
        ${form.ibans.map((iban) => html`
          <div class="account">
            <span>${iban.replace(/(.{4})(?=.)/g, '$1 ')}</span>
            <button type="button" class="icon" title="${this.t('remove_word')}" aria-label="${this.t('remove_word')}: ${iban}"
              @click="${() => this.recognise({ ibans: form.ibans.filter((x) => x !== iban) })}">${icon('close', 18)}</button>
          </div>
        `)}
        <span class="hint">${this.t('accounts_hint')}</span>
      </div>
    `;
  }

  private renderForm(form: Form) {
    const { preview } = this;
    const same = this.sameName(form.name);
    const open = preview?.withoutCategory ?? 0;
    const taken = preview?.taken && preview.taken !== same?.name ? preview.taken : null;
    return html`
      <label class="field">
        <span>${this.t('name')}</span>
        <input name="name" type="text" maxlength="80" required autocomplete="off" list="known" .value="${form.name}"
          @input="${(e: Event) => this.typeName((e.target as HTMLInputElement).value)}" />
        <datalist id="known">${form.id ? nothing : this.known.map((p) => html`<option value="${p.name}"></option>`)}</datalist>
        ${same ? html`<span class="hint">${this.t('exists', { name: same.name })}</span>` : nothing}
      </label>

      ${this.renderWords(form)}
      ${this.renderAccounts(form)}
      <p class="preview" role="status">${taken ? this.t('taken', { name: taken }) : preview ? previewText(preview) : nothing}</p>

      <label class="field">
        <span>${this.t('category')}</span>
        <select name="category" @change="${(e: Event) => this.patch({ categoryId: (e.target as HTMLSelectElement).value })}">
          <option value="" ?selected="${!form.categoryId}">${this.t('category_none')}</option>
          ${categoryChoices(this.categories).map((c) => html`<option value="${c.id}" ?selected="${c.id === form.categoryId}">${c.label}</option>`)}
        </select>
        <span class="hint">${this.t('category_hint')}</span>
      </label>
      ${form.categoryId && open ? html`
        <label class="check">
          <input type="checkbox" name="categorise" .checked="${form.categorise}"
            @change="${(e: Event) => this.patch({ categorise: (e.target as HTMLInputElement).checked })}" />
          <span>${countText('categorise', open)}</span>
        </label>
      ` : nothing}
    `;
  }

  render() {
    const { form, editing } = this;
    if (!editing) return nothing;
    const changing = form ? !!form.id : 'payee' in editing;
    return html`
      <div class="scrim" @click="${this.close}"></div>
      <form
        class="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title"
        @keydown="${(e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); }}"
        @submit="${(e: Event) => { e.preventDefault(); void this.save(); }}">
        <h2 id="title">${this.t(changing ? 'editor_edit' : 'editor_new')}</h2>
        ${form ? this.renderForm(form) : this.error ? nothing : html`<p class="hint">${i18n.t('common.loading')}</p>`}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="actions">
          ${form?.id ? html`
            <button type="button" class="btn text delete" ?disabled="${this.saving}" @click="${() => this.removeName(form.id!)}">${this.t('remove')}</button>
          ` : nothing}
          <button type="button" class="btn text" @click="${this.close}">${i18n.t('common.cancel')}</button>
          <button type="submit" class="btn filled" ?disabled="${this.saving || !form?.name.trim() || !(this.words.length || form.ibans.length)}">${i18n.t('common.save')}</button>
        </div>
      </form>
    `;
  }

  static styles = [mobileUI, dialogStyles, css`
    .word, .account { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .account > span { flex: 1; min-width: 0; font: 400 14px/20px 'Roboto Mono', ui-monospace, monospace; overflow-wrap: anywhere; }
    .icon, .add { border: none; background: none; cursor: pointer; }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      padding: 0;
      border-radius: 20px;
      color: var(--md-sys-color-on-surface-variant);
      flex-shrink: 0;
    }
    .add {
      display: inline-flex;
      align-items: center;
      align-self: flex-start;
      gap: 6px;
      min-height: 32px;
      padding: 0 8px;
      margin-inline-start: -8px;
      border-radius: 16px;
      color: var(--md-sys-color-primary);
      font: 500 13px/16px 'Roboto', sans-serif;
    }
    .icon:hover, .add:hover { background: var(--md-sys-color-surface-container-highest); }
    .preview {
      margin: 0;
      min-height: 20px;
      padding: 10px 14px;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container);
      font: 400 13px/18px 'Roboto', sans-serif;
      overflow-wrap: anywhere;
    }
    .actions { flex-wrap: wrap; }
    .delete { margin-inline-end: auto; padding: 0 8px; color: var(--md-sys-color-error); }
    @media (max-width: 600px) {
      .icon { width: 44px; height: 44px; }
      .add { min-height: 44px; }
      .check { min-height: 40px; }
      .check input { width: 22px; height: 22px; margin: 0; }
      .btn { padding: 0 14px; }
      .delete { padding: 0 4px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'payee-editor': PayeeEditor;
  }
}
