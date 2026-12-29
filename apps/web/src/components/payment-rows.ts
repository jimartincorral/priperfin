import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit';
import type { InvestmentPayment } from '../api/client';
import { i18n } from '../i18n/i18n';
import { icon } from '../styles/mobile-ui';
import { formatDay } from '../utils/recurring';
import { titleOf } from '../utils/titles';

/**
 * The payments of an investment or a loan: those that look like its own, those
 * in it, and a search to add others. `words` is where the wording is.
 */

/** Listed before "show all". */
const LISTED = 5;

/** What is typed in the search, and what it found. */
export class PaymentSearch implements ReactiveController {
  text = '';
  found: InvestmentPayment[] | null = null;
  /** Every payment is listed. */
  all = false;
  private timer?: number;

  constructor(
    private host: ReactiveControllerHost,
    private search: (text: string) => Promise<InvestmentPayment[]>,
    private failed: (error: any) => void,
  ) {
    host.addController(this);
  }

  hostConnected() {}

  hostDisconnected() {
    window.clearTimeout(this.timer);
  }

  reset() {
    window.clearTimeout(this.timer);
    this.text = '';
    this.found = null;
    this.all = false;
    this.host.requestUpdate();
  }

  showAll() {
    this.all = true;
    this.host.requestUpdate();
  }

  type(text: string) {
    this.text = text;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), 250);
    this.host.requestUpdate();
  }

  async run() {
    const { text } = this;
    try {
      const found = await this.search(text);
      if (text !== this.text) return;
      this.found = found;
      this.host.requestUpdate();
    } catch (e) {
      this.failed(e);
    }
  }
}

interface Rows {
  words: 'investments' | 'loans';
  today: string;
  busy: boolean;
}

const say = (words: string) => (key: string, params?: Record<string, string | number>) => i18n.t(`${words}.${key}`, params);

const row = (p: InvestmentPayment, today: string, figure: unknown, actions: unknown): TemplateResult => html`
  <li>
    <span class="what">
      <span class="text" title="${p.description}">${titleOf(p)}</span>
      <span class="muted">${formatDay(p.day, today)}${p.accountName ? ` · ${p.accountName}` : ''}</span>
    </span>
    <span class="figure">${figure}</span>
    ${actions}
  </li>
`;

const button = (glyph: string, size: number, label: string, p: InvestmentPayment, busy: boolean, run: () => unknown) => html`
  <button class="d-icon-btn small" ?disabled="${busy}" title="${label}" aria-label="${label}: ${titleOf(p)}"
    @click="${run}">${icon(glyph, size)}</button>
`;

/** Payments that look like its own, to add or turn down. */
export function likelyRows(o: Rows & {
  likely: InvestmentPayment[];
  figure: (p: InvestmentPayment) => string;
  add: (ids: string[]) => unknown;
  dismiss: (ids: string[]) => unknown;
}) {
  const t = say(o.words);
  const ids = o.likely.map((p) => p.id);
  if (!ids.length) return nothing;
  const one = ids.length === 1;
  return html`
    <div class="likely">
      <p><strong>${t(one ? 'likely_one' : 'likely', { count: ids.length })}</strong> ${t(one ? 'likely_hint_one' : 'likely_hint')}</p>
      <ul>
        ${o.likely.map((p) => row(p, o.today, o.figure(p), html`
          ${button('check', 20, t('likely_yes'), p, o.busy, () => o.add([p.id]))}
          ${button('close', 20, t('likely_no'), p, o.busy, () => o.dismiss([p.id]))}
        `))}
      </ul>
      ${one ? nothing : html`
        <button class="d-btn-text" ?disabled="${o.busy}" @click="${() => o.add(ids)}">${t('likely_all', { count: ids.length })}</button>
      `}
    </div>
  `;
}

/** The payments in it, and the search to add others. */
export function paymentRows<P extends InvestmentPayment>(o: Rows & {
  payments: P[];
  search: PaymentSearch;
  /** The figure of one that is in it, and of one that could be. */
  figure: (p: P) => unknown;
  foundFigure: (p: InvestmentPayment) => string;
  add: (ids: string[]) => unknown;
  remove: (id: string) => unknown;
}) {
  const t = say(o.words);
  const { search } = o;
  const shown = search.all ? o.payments : o.payments.slice(0, LISTED);
  return html`
    ${o.payments.length ? html`
      <ul>
        ${shown.map((p) => row(p, o.today, o.figure(p), button('link_off', 18, t('payment_remove'), p, o.busy, () => o.remove(p.id))))}
      </ul>
      ${shown.length < o.payments.length ? html`
        <button class="d-btn-text" @click="${() => search.showAll()}">${t('show_all', { count: o.payments.length })}</button>
      ` : nothing}
    ` : html`<p class="muted">${t('payments_none')}</p>`}

    <label class="search">
      <span>${t('payment_find')}</span>
      <input class="d-input" type="search" placeholder="${t('payment_find_placeholder')}"
        .value="${search.text}"
        @focus="${() => { if (!search.found) void search.run(); }}"
        @input="${(e: Event) => search.type((e.target as HTMLInputElement).value)}" />
    </label>
    ${!search.found ? nothing : search.found.length ? html`
      <ul class="found">
        ${search.found.map((p) => row(p, o.today, o.foundFigure(p), button('add', 20, t('payment_add'), p, o.busy, () => o.add([p.id]))))}
      </ul>
    ` : html`<p class="muted">${t('payment_not_found')}</p>`}
  `;
}

export const paymentRowStyles = css`
  .likely { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin: 8px 0 4px; padding: 12px; border-radius: 12px; background: var(--md-sys-color-surface-container); }
  .likely p { font: 400 13px/18px 'Roboto', sans-serif; text-wrap: pretty; }
  .likely strong { font-weight: 500; }
  .likely ul { width: 100%; max-height: 260px; overflow-y: auto; }
  li { display: flex; align-items: center; gap: 4px; min-height: 40px; }
  li .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  li .text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 13px/18px 'Roboto', sans-serif; }
  li .what .muted { font: 400 12px/16px 'Roboto', sans-serif; }
  .figure { margin: 0 4px 0 8px; font: 400 13px/18px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .search { margin-top: 6px; }
  .search > span { display: block; margin-bottom: 4px; font: 500 13px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
  .found { max-height: 280px; overflow-y: auto; }
  @media (max-width: 600px) { li { min-height: 48px; gap: 0; } }
`;
