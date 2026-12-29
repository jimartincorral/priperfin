import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { api, payeesApi, type PayeeList } from '../api/client';
import { NOTIFY_EVENT } from '../components/app-toast';
import type { PayeeToEdit } from '../components/payee-editor';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { loanStyles } from '../styles/loan-styles';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { categoryIcon, type CashCategory } from '../utils/cash';
import { findPayees, payeeLink, usesText } from '../utils/payees';
import { todayHere } from '../utils/recurring';
import { getAppBasePath } from '../utils/router-paths';
import '../components/payee-editor';
import '../components/suggestion-list';

/** How many of a list are shown at first, and with each "show more". */
const STEP = 25;

/** Every shop, company and person: those with a name, and those without yet. */
@customElement('view-payees')
export class ViewPayees extends LitElement {
  @state() isMobile = false;
  @state() private data: PayeeList | null = null;
  @state() private categories: CashCategory[] = [];
  @state() private loadError = '';
  @state() private find = '';
  @state() private shown = { named: STEP, unnamed: STEP };
  @state() private editing: PayeeToEdit | null = null;
  @state() private busy = false;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`payees.${key}`, params);
  }

  private load = async () => {
    try {
      const [data, categories] = await Promise.all([payeesApi.getAll(), api.get('/categories')]);
      this.data = data;
      this.categories = categories;
      this.loadError = '';
    } catch (e: any) {
      console.error('[Payees] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  };

  /** Names change what is suggested, so that is worked out again too. */
  private reload = async () => {
    await Promise.all([this.load(), this.renderRoot.querySelector('suggestion-list')?.load()]);
  };

  private goBack() {
    window.location.href = new URL(getAppBasePath(document.baseURI), window.location.origin).href;
  }

  private async setTidy(on: boolean) {
    if (this.busy) return;
    this.busy = true;
    try {
      await payeesApi.setTidy(on);
      await this.reload();
    } catch (e: any) {
      window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message: `${this.t('save_failed')}: ${e?.message ?? e}` } }));
    } finally {
      this.busy = false;
    }
  }

  private renderMore(list: 'named' | 'unnamed', total: number) {
    const left = total - this.shown[list];
    if (left <= 0) return nothing;
    return html`
      <button class="d-btn-text show" @click="${() => { this.shown = { ...this.shown, [list]: this.shown[list] + STEP * 4 }; }}">
        ${this.t('show_more', { count: Math.min(left, STEP * 4) })}
      </button>
    `;
  }

  private renderNamed(payees: PayeeList['payees'], today: string) {
    if (!payees.length) return html`<p class="muted">${this.find.trim() ? this.t('find_none', { q: this.find.trim() }) : this.t('named_none')}</p>`;
    return html`
      <ul>
        ${payees.slice(0, this.shown.named).map((p) => html`
          <li>
            <a class="row" href="${payeeLink(p)}">
              <span class="emoji" aria-hidden="true">${p.categoryId ? categoryIcon(this.categories, p.categoryId) : icon('storefront', 20)}</span>
              <span class="what"><span class="name">${p.name}</span><span class="muted">${usesText(p, today)}</span></span>
            </a>
            <button class="d-icon-btn small" title="${this.t('change')}" aria-label="${this.t('change')}: ${p.name}"
              @click="${() => { this.editing = { payee: p }; }}">${icon('edit', 18)}</button>
          </li>
        `)}
      </ul>
      ${this.renderMore('named', payees.length)}
    `;
  }

  private renderUnnamed(unnamed: PayeeList['unnamed'], today: string) {
    if (!unnamed.length) return html`<p class="muted">${this.find.trim() ? this.t('find_none', { q: this.find.trim() }) : this.t('unnamed_none')}</p>`;
    return html`
      <ul>
        ${unnamed.slice(0, this.shown.unnamed).map((p) => html`
          <li>
            <a class="row" href="${payeeLink({ key: p.key })}">
              <span class="what"><span class="name">${p.name}</span><span class="muted">${usesText(p, today)}</span></span>
            </a>
            <button class="d-btn-text" aria-label="${this.t('give')}: ${p.name}"
              @click="${() => { this.editing = { key: p.key }; }}">${icon('edit', 18)}<span>${this.t('give_short')}</span></button>
          </li>
        `)}
      </ul>
      ${this.renderMore('unnamed', unnamed.length)}
    `;
  }

  private renderBody() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    if (!this.data) return html`<div class="m-progress-bar"></div>`;
    const { tidy } = this.data;
    const { payees, unnamed } = findPayees(this.data, this.find);
    const today = todayHere();
    return html`
      <p class="muted intro">${this.t('intro')}</p>
      <suggestion-list folded open .sections="${['names']}" @changed="${this.load}"></suggestion-list>
      <label class="find">
        ${icon('search', 20)}
        <input type="search" autocomplete="off" aria-label="${this.t('find')}" placeholder="${this.t('find')}" .value="${this.find}"
          @input="${(e: Event) => { this.find = (e.target as HTMLInputElement).value; this.shown = { named: STEP, unnamed: STEP }; }}" />
      </label>
      <div class="columns">
        <section class="d-panel">
          <div class="head"><h2>${this.t('named')}</h2><span class="muted">${payees.length || ''}</span></div>
          ${this.renderNamed(payees, today)}
        </section>
        <section class="d-panel">
          <div class="head"><h2>${this.t('unnamed')}</h2><span class="muted">${unnamed.length || ''}</span></div>
          <div class="tidy">
            <div>
              <div id="tidy">${this.t('tidy')}</div>
              <p class="muted">${this.t('tidy_hint')}</p>
            </div>
            <button class="d-switch" role="switch" aria-checked="${tidy}" aria-labelledby="tidy" ?disabled="${this.busy}" @click="${() => this.setTidy(!tidy)}"></button>
          </div>
          ${this.renderUnnamed(unnamed, today)}
        </section>
      </div>
    `;
  }

  render() {
    return html`
      ${this.isMobile ? html`
        <div class="m-screen">
          ${appBar({ title: this.t('title'), onBack: () => this.goBack() })}
          ${this.renderBody()}
        </div>
      ` : html`
        <div class="d-screen">
          <div class="d-header"><h1>${this.t('title')}</h1></div>
          <div class="scroll">${this.renderBody()}</div>
        </div>
      `}
      <payee-editor
        .editing="${this.editing}"
        .categories="${this.categories}"
        @close="${() => { this.editing = null; }}"
        @saved="${() => { this.editing = null; void this.reload(); }}"
        @changed="${this.reload}"></payee-editor>
    `;
  }

  static styles = [mobileUI, desktopUI, loanStyles, css`
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1280px; box-sizing: border-box; flex-shrink: 0; }
    .scroll > .intro { max-width: 720px; }
    .columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    .head { display: flex; align-items: baseline; gap: 10px; }
    .find {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 44px;
      padding: 0 16px;
      border-radius: 22px;
      background: var(--md-sys-color-surface-container);
      color: var(--md-sys-color-on-surface-variant);
    }
    .scroll > .find { max-width: 560px; }
    .find:focus-within { outline: 2px solid var(--md-sys-color-primary); outline-offset: -1px; }
    .find input { flex: 1; min-width: 0; border: none; outline: none; background: none; appearance: none; font: 400 16px/24px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .find input::placeholder { color: var(--md-sys-color-on-surface-variant); opacity: 1; text-overflow: ellipsis; }

    .tidy { display: flex; align-items: center; gap: 16px; padding-bottom: 14px; border-bottom: 1px solid var(--md-sys-color-outline-variant); }
    .tidy > div { flex: 1; min-width: 0; }
    .tidy .d-switch { border: 2px solid var(--md-sys-color-outline); }
    .tidy .d-switch[aria-checked='true'] { border-color: var(--md-sys-color-primary); }

    li { display: flex; align-items: center; gap: 4px; }
    .row { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; min-height: 52px; color: inherit; text-decoration: none; }
    .row:hover .name { text-decoration: underline; }
    .emoji { display: inline-flex; justify-content: center; width: 24px; flex-shrink: 0; color: var(--md-sys-color-on-surface-variant); }
    .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .name { overflow-wrap: anywhere; }
    .show { align-self: flex-start; margin-inline-start: -16px; }
    @media (max-width: 1000px) { .columns { grid-template-columns: minmax(0, 1fr); } }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-payees': ViewPayees;
  }
}
