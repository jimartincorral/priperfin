import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import '../components/suggestion-list';
import { i18n } from '../i18n/i18n';
import { appBar, mobileUI, watchMobileViewport } from '../styles/mobile-ui';
import { desktopUI } from '../styles/desktop-ui';
import { getAppBasePath } from '../utils/router-paths';

/** Everything PriPerFin suggests, in one place to go through. */
@customElement('view-suggestions')
export class ViewSuggestions extends LitElement {
  @state() isMobile = false;

  private unwatchMobile?: () => void;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    this.unwatchMobile = watchMobileViewport(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.unwatchMobile?.();
  }

  private goToExpenses() {
    window.location.href = new URL(getAppBasePath(document.baseURI), window.location.origin).href;
  }

  render() {
    const title = i18n.t('suggestions.title');
    const intro = html`<p class="intro">${i18n.t('suggestions.intro')}</p>`;
    return this.isMobile
      ? html`
        <div class="m-screen">
          ${appBar({ title, onBack: () => this.goToExpenses() })}
          ${intro}
          <suggestion-list></suggestion-list>
        </div>
      `
      : html`
        <div class="d-screen">
          <div class="d-header"><h1>${title}</h1></div>
          <div class="scroll">${intro}<suggestion-list></suggestion-list></div>
        </div>
      `;
  }

  static styles = [css`
    :host { display: block; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .intro { margin: 0; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .scroll > * { width: 100%; max-width: 1100px; flex-shrink: 0; }
  `, mobileUI, desktopUI];
}
