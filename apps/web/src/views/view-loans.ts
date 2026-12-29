import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { assetsApi, loansApi, type Asset, type Loan } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI, segmented } from '../styles/desktop-ui';
import { appBar, icon, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { getAppBasePath } from '../utils/router-paths';
import '../components/home-purchase';
import '../components/loan-details';
import '../components/loan-editor';

type Tab = 'mine' | 'buy';

/** Loans: what is owed and how they go on, and what buying a home takes. */
@customElement('view-loans')
export class ViewLoans extends LitElement {
  @state() private tab: Tab = 'mine';
  @state() private loans: Loan[] | null = null;
  @state() private assets: Asset[] = [];
  @state() private loadError = '';
  @state() private selectedId: string | null = null;
  @state() private editing: Loan | 'new' | null = null;
  @state() isMobile = false;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
    const query = new URLSearchParams(window.location.search);
    if (query.get('tab') === 'buy') this.tab = 'buy';
    this.selectedId = query.get('loan');
    // Not before the valuables are here: it suggests the home it paid for.
    void this.load().then(() => { if (query.has('add')) this.editing = 'new'; });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`loans.${key}`, params);
  }

  private async load() {
    try {
      const [loans, assets] = await Promise.all([loansApi.getAll(), assetsApi.getAll()]);
      this.assets = assets;
      this.loans = loans;
      this.loadError = '';
    } catch (e: any) {
      console.error('[Loans] load failed', e);
      this.loadError = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  private goBack() {
    window.location.href = new URL(`${getAppBasePath(document.baseURI)}reports?view=time`, window.location.origin).href;
  }

  private renderMine() {
    if (this.loadError) return html`<p class="error" role="alert">${this.loadError}</p>`;
    if (!this.loans) return html`<div class="m-progress-bar"></div>`;
    if (!this.loans.length) {
      return html`
        <div class="empty">
          ${icon('real_estate_agent', 40)}
          <strong>${this.t('empty_title')}</strong>
          <p>${this.t('empty')}</p>
          <button class="${this.isMobile ? 'm-btn short' : 'd-btn small'}" @click="${() => { this.editing = 'new'; }}">
            ${icon('add', 18)}<span>${this.t('add')}</span>
          </button>
        </div>
      `;
    }
    const loan = this.loans.find((l) => l.id === this.selectedId) ?? this.loans[0];
    return html`
      ${this.loans.length > 1 ? html`
        <div class="picks" role="group" aria-label="${this.t('title')}">
          ${this.loans.map((l) => html`
            <button class="pick ${l === loan ? 'selected' : ''}" aria-pressed="${l === loan}" @click="${() => { this.selectedId = l.id; }}">${l.name}</button>
          `)}
        </div>
      ` : nothing}
      <loan-details
        .loan="${loan}"
        .loans="${this.loans}"
        .assets="${this.assets}"
        @edit="${() => { this.editing = loan; }}"
        @changed="${this.load}"></loan-details>
    `;
  }

  private renderTabs() {
    return segmented<Tab>(
      [{ value: 'mine', label: this.t('tab_mine') }, { value: 'buy', label: this.t('tab_buy') }],
      this.tab,
      (tab) => { this.tab = tab; },
    );
  }

  render() {
    const body = this.tab === 'mine' ? this.renderMine() : html`<home-purchase></home-purchase>`;
    const canAdd = this.tab === 'mine' && !!this.loans?.length;
    const add = () => { this.editing = 'new'; };
    return html`
      ${this.isMobile ? html`
        <div class="m-screen">
          ${appBar({
            title: this.t('title'),
            onBack: () => this.goBack(),
            action: canAdd ? html`<button class="m-icon-btn" title="${this.t('add')}" aria-label="${this.t('add')}" @click="${add}">${icon('add', 24)}</button>` : undefined,
          })}
          ${this.renderTabs()}
          ${body}
        </div>
      ` : html`
        <div class="d-screen">
          <div class="d-header">
            <h1>${this.t('title')}</h1>
            ${this.renderTabs()}
            <div class="d-spacer"></div>
            ${canAdd ? html`<button class="d-btn-tonal" @click="${add}">${icon('add', 18)}<span>${this.t('add')}</span></button>` : nothing}
          </div>
          <div class="scroll">${body}</div>
        </div>
      `}
      <loan-editor
        .editing="${this.editing}"
        .assets="${this.assets}"
        .loans="${this.loans ?? []}"
        @close="${() => { this.editing = null; }}"
        @saved="${(e: CustomEvent<string>) => { this.editing = null; this.selectedId = e.detail; void this.load(); }}"></loan-editor>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    p { margin: 0; }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1280px; box-sizing: border-box; flex-shrink: 0; }
    .d-seg-btn { border: none; }
    .picks { display: flex; flex-wrap: wrap; gap: 8px; }
    .pick {
      height: 36px;
      padding: 0 16px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 18px;
      background: none;
      color: var(--md-sys-color-on-surface);
      font: 500 13px/16px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .pick.selected { border-color: transparent; background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 48px 24px;
      text-align: center;
      color: var(--md-sys-color-on-surface-variant);
      text-wrap: pretty;
    }
    .empty strong { font: 500 16px/24px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .empty p { max-width: 460px; }
    .empty button { flex: none; margin-top: 6px; }
    @media (max-width: 600px) {
      .d-seg { height: 48px; }
      .d-seg .d-seg-btn { flex: 1; height: 40px; justify-content: center; }
      .pick { height: 44px; border-radius: 22px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'view-loans': ViewLoans;
  }
}
