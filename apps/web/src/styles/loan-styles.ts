import { css } from 'lit';

/** What the parts of the Loans screen have in common. */
export const loanStyles = css`
  :host { display: block; min-width: 0; height: auto; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
  p, h2, h3, h4, ul, dl, dd { margin: 0; padding: 0; }
  ul { list-style: none; }
  button { border: none; }
  .d-panel { height: auto; overflow: visible; padding: 18px 20px; gap: 14px; }
  h2 { font: 500 16px/22px 'Roboto', sans-serif; overflow-wrap: anywhere; }
  h3 { font: 500 14px/20px 'Roboto', sans-serif; }
  .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
  .headline { font: 400 14px/32px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
  .headline strong { font: 400 28px/34px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
  .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }

  dl { display: grid; grid-template-columns: repeat(auto-fill, minmax(148px, 1fr)); gap: 12px 20px; }
  dt { font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
  dd { font: 500 15px/22px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; }

  .fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; align-items: start; }
  .fields > .wide { grid-column: 1 / -1; }
  label { display: block; min-width: 0; }
  label > .label { display: block; margin-bottom: 4px; font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
  .d-input { width: 100%; min-width: 0; box-sizing: border-box; }
  .check { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
  .check input { width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--md-sys-color-primary); flex-shrink: 0; }

  @media (max-width: 600px) {
    .d-panel { padding: 16px; }
    .d-btn.small, .d-btn-tonal, .d-btn-text, .d-btn-outlined { min-height: 44px; border-radius: 22px; }
    .d-icon-btn.small { width: 44px; height: 44px; min-width: 44px; border-radius: 22px; }
    .d-input { height: 44px; font-size: 16px; }
    .check { min-height: 44px; align-items: center; }
    .check input { width: 22px; height: 22px; margin: 0; }
  }
`;
