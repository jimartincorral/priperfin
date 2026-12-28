import { css } from 'lit';

/** A small form in a dialog; a bottom sheet on phones. */
export const dialogStyles = css`
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 1000; }
  .dialog {
    position: fixed;
    z-index: 1001;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(480px, calc(100vw - 32px));
    max-height: calc(100dvh - 48px);
    overflow-y: auto;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 24px;
    border-radius: 28px;
    background: var(--md-sys-color-surface-container-high);
    color: var(--md-sys-color-on-surface);
    font: 400 14px/20px 'Roboto', sans-serif;
  }
  h2 { margin: 0; font: 400 24px/32px 'Roboto', sans-serif; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .field > span:first-child { font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
  .hint { display: block; font: 400 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
  .field input, .field select {
    height: 44px;
    width: 100%;
    min-width: 0;
    padding: 0 12px;
    box-sizing: border-box;
    border: 1px solid var(--md-sys-color-outline);
    border-radius: 8px;
    background: var(--md-sys-color-surface-container-lowest);
    color: var(--md-sys-color-on-surface);
    font: 400 15px/20px 'Roboto', sans-serif;
  }
  .field input:focus, .field select:focus { outline: 2px solid var(--md-sys-color-primary); outline-offset: -1px; }
  .options { display: flex; flex-direction: column; gap: 10px; }
  .check { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
  .check input { width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--md-sys-color-primary); flex-shrink: 0; }
  .error { margin: 0; color: var(--md-sys-color-error); }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  .btn {
    height: 40px;
    padding: 0 20px;
    border: none;
    border-radius: 20px;
    font: 500 14px/20px 'Roboto', sans-serif;
    cursor: pointer;
  }
  .btn.text { background: transparent; color: var(--md-sys-color-primary); }
  .btn.filled { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
  .btn:disabled { opacity: 0.4; cursor: default; }

  @media (max-width: 600px) {
    .dialog {
      top: auto;
      left: 0;
      bottom: 0;
      transform: none;
      width: 100%;
      max-height: 88dvh;
      padding: 24px 20px calc(20px + env(safe-area-inset-bottom, 0px));
      border-radius: 28px 28px 0 0;
    }
    .btn { height: 48px; border-radius: 24px; }
  }
`;
