import { LitElement, html, css, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { icon } from '../styles/mobile-ui';
import { countText } from '../utils/suggestions';

/** On the Expenses screen: how many suggestions wait, and the way to them. */
@customElement('suggestion-teaser')
export class SuggestionTeaser extends LitElement {
  @property({ type: Number }) count = 0;

  protected updated() {
    // Leaves no gap in the column it is in.
    this.toggleAttribute('hidden', !this.count);
  }

  render() {
    if (!this.count) return nothing;
    return html`
      <a href="suggestions">
        ${icon('lightbulb', 20)}<span>${countText('waiting', this.count)}</span>${icon('chevron_right', 20)}
      </a>
    `;
  }

  static styles = css`
    :host { display: block; flex-shrink: 0; }
    :host([hidden]) { display: none; }
    a {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 8px 0 14px;
      box-sizing: border-box;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container);
      color: var(--md-sys-color-on-surface);
      font: 500 14px/20px 'Roboto', sans-serif;
      text-decoration: none;
    }
    a:hover { background: var(--md-sys-color-surface-container-high); }
    span:nth-child(2) { flex: 1; min-width: 0; }
    .m-icon {
      font-family: 'Material Symbols Outlined';
      font-weight: normal; font-style: normal; line-height: 1;
      white-space: nowrap; direction: ltr; flex-shrink: 0;
      color: var(--md-sys-color-on-surface-variant);
      -webkit-font-smoothing: antialiased;
    }
  `;
}
