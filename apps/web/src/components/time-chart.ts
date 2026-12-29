import { LitElement, html, css, nothing, svg, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { i18n } from '../i18n/i18n';
import { axisFor, monthTicks, yearTicks } from '../utils/trends';

export interface ChartPoint {
  /** YYYY-MM, for the axis; YYYY in a chart with one point a year. */
  month: string;
  /** The point's name in the tooltip and the table. */
  title: string;
  value: number;
  /** What of `value` is drawn apart, on top; only in bars. */
  apart?: number;
  /** The figure can still change, as in a month that is not over, or has yet to come. */
  open?: boolean;
  /** More figures for the tooltip and the table; the same ones on every point. */
  details?: { label: string; value: number | null }[];
}

/** A level to compare the points with, which may change from month to month. */
export interface ChartReference {
  label: string;
  values: (number | null)[];
}

/** A second line to compare the first one with, named above the chart. */
export interface ChartComparison {
  /** What the chart's own line is called next to it. */
  own: string;
  label: string;
  values: (number | null)[];
}

const HEIGHT = 208;
const AXIS_WIDTH = 52;
const TOP = 18;
const BOTTOM = 26;
const RIGHT = 10;

/**
 * One figure per month, as bars or as a line, with what it is compared to.
 * Point at a month, tap it or use the arrow keys to read it; the same figures
 * are in the table below.
 */
@customElement('time-chart')
export class TimeChart extends LitElement {
  @property() kind: 'bars' | 'line' = 'bars';
  @property({ attribute: false }) points: ChartPoint[] = [];
  @property({ attribute: false }) references: ChartReference[] = [];
  /** Only in a line chart. */
  @property({ attribute: false }) comparison: ChartComparison | null = null;
  /** What the two parts of a bar are called, when `apart` is used. */
  @property({ attribute: false }) parts: { own: string; apart: string } | null = null;
  @property({ attribute: false }) money: (value: number) => string = String;
  /** What the chart shows, for screen readers and the table. */
  @property() label = '';
  /** What `value` is called in the table. */
  @property() valueLabel = '';
  @state() private width = 640;
  @state() private at: number | null = null;

  private resizeObserver?: ResizeObserver;
  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width);
      if (width > 0) this.width = width;
    });
    this.resizeObserver.observe(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
    this.resizeObserver?.disconnect();
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('points')) this.at = null;
  }

  private get plotWidth() {
    return Math.max(80, this.width - AXIS_WIDTH - RIGHT);
  }

  /** The middle of a point's place on the axis. */
  private x(index: number): number {
    const n = this.points.length;
    if (this.kind === 'bars') return AXIS_WIDTH + ((index + 0.5) * this.plotWidth) / n;
    return AXIS_WIDTH + (n > 1 ? (index * this.plotWidth) / (n - 1) : this.plotWidth / 2);
  }

  private pointAt(e: PointerEvent) {
    const box = (e.currentTarget as Element).getBoundingClientRect();
    const along = (e.clientX - box.left - AXIS_WIDTH) / this.plotWidth;
    const n = this.points.length;
    const index = this.kind === 'bars' ? Math.floor(along * n) : Math.round(along * (n - 1));
    this.at = Math.min(n - 1, Math.max(0, index));
  }

  private onKey(e: KeyboardEvent) {
    const last = this.points.length - 1;
    const from = this.at ?? last;
    const to = { ArrowLeft: from - (this.at === null ? 0 : 1), ArrowRight: from + 1, Home: 0, End: last }[e.key];
    if (e.key === 'Escape') this.at = null;
    if (to === undefined) return;
    e.preventDefault();
    this.at = Math.min(last, Math.max(0, to));
  }

  /** A bar from the baseline, rounded at the end that says how much. */
  private bar(x: number, zero: number, end: number, width: number, round = 4) {
    const height = Math.abs(end - zero);
    if (height < 0.5) return nothing;
    const r = Math.min(round, width / 2, height);
    const left = x - width / 2;
    const right = x + width / 2;
    const s = end < zero ? 1 : -1;
    return `M${left},${zero}V${end + s * r}Q${left},${end} ${left + r},${end}H${right - r}Q${right},${end} ${right},${end + s * r}V${zero}Z`;
  }

  /** The part drawn apart: an outline on the rest of the bar, with a gap between them. */
  private renderBar(p: ChartPoint, i: number, zero: number, y: (v: number) => number, width: number) {
    const cls = `bar ${p.open ? 'open' : ''} ${this.at !== null && this.at !== i ? 'back' : ''}`;
    const apart = Math.min(p.value, Math.max(0, p.apart ?? 0));
    if (!apart) return svg`<path class="${cls}" d="${this.bar(this.x(i), zero, y(p.value), width)}"></path>`;
    const rest = p.value - apart;
    const line = width < 6 ? 1 : 1.5;
    const from = y(rest) - (rest > 0 ? 2 : 0) - line / 2;
    const to = Math.min(from - 1, y(p.value) + line / 2);
    return svg`
      <path class="${cls}" d="${this.bar(this.x(i), zero, y(rest), width, 0)}"></path>
      <path class="${cls} apart" style="stroke-width: ${line}" d="${this.bar(this.x(i), from, to, Math.max(1, width - line))}"></path>
    `;
  }

  /**
   * Where the name of a level ends: at the right, or further to the left when
   * bars would stand behind it there. A level that changes is named where it
   * ends, because elsewhere it is another figure.
   */
  private nameEnd(reference: ChartReference, name: string, y: (v: number) => number): number {
    const right = AXIS_WIDTH + this.plotWidth;
    if (this.kind !== 'bars' || new Set(reference.values).size > 1) return right;
    const level = y(reference.values[0]!);
    const half = this.plotWidth / this.points.length / 2;
    const width = name.length * 6.8 + 4;
    const behind = (end: number) => this.points.filter((p, i) =>
      y(p.value) < level - 4 && this.x(i) + half > end - width && this.x(i) - half < end).length;
    const ends = [right, ...this.points.map((_, i) => this.x(i) + half).reverse()].filter((end) => end - width >= AXIS_WIDTH);
    return ends.reduce((best, end) => (behind(end) < behind(best) ? end : best), right);
  }

  private stepped(values: (number | null)[], y: (v: number) => number): string {
    const half = this.kind === 'bars' ? this.plotWidth / this.points.length / 2 : 0;
    let path = '';
    let before: number | null = null;
    values.forEach((value, i) => {
      if (value === null) { before = null; return; }
      const left = this.x(i) - half;
      const right = this.x(i) + half;
      if (before === null) path += `M${left},${y(value)}`;
      else if (before !== value) path += `V${y(value)}`;
      path += `H${right}`;
      before = value;
    });
    return path;
  }

  /** A line through the points that have a value. */
  private through(values: (number | null)[], y: (v: number) => number): string {
    let drawn = false;
    return values.map((v, i) => {
      if (v === null) { drawn = false; return ''; }
      const to = `${drawn ? 'L' : 'M'}${this.x(i).toFixed(1)},${y(v).toFixed(1)}`;
      drawn = true;
      return to;
    }).join('');
  }

  private shortMoney(value: number, step: number): string {
    const digits = step < 1 ? 2 : 0;
    if (Math.abs(value) < 10_000) return value.toLocaleString(i18n.getLocale(), { maximumFractionDigits: digits });
    return value.toLocaleString(i18n.getLocale(), { notation: 'compact', maximumFractionDigits: 1 });
  }

  render() {
    const { points, references, comparison } = this;
    if (!points.length) return nothing;
    const levels = [...references.flatMap((r) => r.values), ...(comparison?.values ?? [])].filter((v): v is number => v !== null);
    const axis = axisFor([...points.map((p) => p.value), ...levels], this.kind === 'bars');
    const y = (v: number) => TOP + (1 - (v - axis.lo) / (axis.hi - axis.lo)) * (HEIGHT - TOP - BOTTOM);
    const step = axis.ticks[1] - axis.ticks[0];
    const right = AXIS_WIDTH + this.plotWidth;
    const zero = y(Math.max(axis.lo, 0));
    const band = this.plotWidth / points.length;
    const barWidth = Math.max(1, Math.min(24, band - 2, band * 0.7));
    const line = this.through(points.map((p) => p.value), y);
    // What has yet to come is dashed, from the last figure that is known.
    const known = this.kind === 'line' ? points.filter((p) => !p.open).length : points.length;
    const past = this.through(points.map((p, i) => (i < known ? p.value : null)), y);
    const ahead = known < points.length ? this.through(points.map((p, i) => (i >= known - 1 ? p.value : null)), y) : '';
    const yearly = !points[0].month.includes('-');
    const ticks = (yearly ? yearTicks : monthTicks)(points.map((p) => p.month), this.plotWidth);
    const resting = Math.max(0, known - 1);
    const at = this.at === null ? null : points[this.at];

    // Named where they end; the higher one above its line and the lower below,
    // so that the names never meet.
    const named = references
      .map((r) => ({ ...r, last: [...r.values].reverse().find((v) => v !== null) ?? null }))
      .filter((r): r is typeof r & { last: number } => r.last !== null)
      .sort((a, b) => b.last - a.last);

    return html`
      ${comparison ? html`
        <div class="legend" aria-hidden="true">
          <span><i></i>${comparison.own}</span>
          <span><i class="compared"></i>${comparison.label}</span>
        </div>
      ` : nothing}
      ${this.parts && points.some((p) => (p.apart ?? 0) > 0) ? html`
        <div class="legend" aria-hidden="true">
          <span><i class="full"></i>${this.parts.own}</span>
          <span><i class="apart"></i>${this.parts.apart}</span>
        </div>
      ` : nothing}
      <div
        class="plot"
        role="group"
        tabindex="0"
        aria-label="${`${this.label}. ${i18n.t('trends.chart_keys')}`}"
        @pointermove="${this.pointAt}"
        @pointerdown="${this.pointAt}"
        @pointerleave="${(e: PointerEvent) => { if (e.pointerType === 'mouse') this.at = null; }}"
        @keydown="${this.onKey}"
        @blur="${() => { this.at = null; }}">
        <svg width="${this.width}" height="${HEIGHT}" aria-hidden="true">
          ${axis.ticks.map((v) => svg`
            <line class="grid ${v === 0 ? 'zero' : ''}" x1="${AXIS_WIDTH}" x2="${right}" y1="${y(v)}" y2="${y(v)}"></line>
            <text class="tick" x="${AXIS_WIDTH - 8}" y="${y(v) + 4}" text-anchor="end">${this.shortMoney(v, step)}</text>
          `)}
          ${ticks.map((t) => svg`
            <text class="tick ${t.year ? 'year' : ''}" x="${this.x(t.index)}" y="${HEIGHT - 6}"
              text-anchor="${this.kind === 'line' && t.index === points.length - 1 ? 'end' : 'middle'}">${t.label}</text>
          `)}

          ${this.kind === 'bars'
            ? points.map((p, i) => this.renderBar(p, i, zero, y, barWidth))
            : svg`
                ${axis.lo <= 0 ? svg`<path class="area" d="${line}V${zero}H${this.x(0)}Z"></path>` : nothing}
                <path class="line" d="${past}"></path>
                ${ahead ? svg`<path class="line ahead" d="${ahead}"></path>` : nothing}
                ${comparison ? svg`<path class="line compared" d="${this.through(comparison.values, y)}"></path>` : nothing}
              `}

          ${named.map((r) => ({ ...r, name: `${r.label} ${this.money(r.last)}` })).map((r, i) => svg`
            ${this.kind === 'bars' ? svg`<path class="reference-gap" d="${this.stepped(r.values, y)}"></path>` : nothing}
            <path class="reference ${i ? 'second' : ''}" d="${this.stepped(r.values, y)}"></path>
            <text class="reference-name" x="${i === 0 ? this.nameEnd(r, r.name, y) : right}" text-anchor="end"
              y="${y(r.last) + (i === 0 ? -6 : 15)}">${r.name}</text>
          `)}

          ${this.kind === 'line' ? svg`
            ${at ? svg`<line class="cross" x1="${this.x(this.at!)}" x2="${this.x(this.at!)}" y1="${TOP}" y2="${HEIGHT - BOTTOM}"></line>` : nothing}
            <circle class="dot" r="5" cx="${this.x(this.at ?? resting)}" cy="${y((at ?? points[resting]).value)}"></circle>
          ` : nothing}
        </svg>
        ${at ? this.renderTooltip(at) : nothing}
      </div>

      <details>
        <summary>${i18n.t('trends.as_table')}</summary>
        <div class="scroll">
          <table>
            <caption>${this.label}</caption>
            <thead>
              <tr>
                <th scope="col">${i18n.t(yearly ? 'trends.year' : 'trends.month')}</th>
                <th scope="col">${this.valueLabel}</th>
                ${(points[0].details ?? []).map((d) => html`<th scope="col">${d.label}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${(yearly ? points : [...points].reverse()).map((p) => html`
                <tr>
                  <th scope="row">${p.title}</th>
                  <td>${this.money(p.value)}</td>
                  ${(p.details ?? []).map((d) => html`<td>${d.value === null ? '–' : this.money(d.value)}</td>`)}
                </tr>
              `)}
            </tbody>
          </table>
        </div>
      </details>
    `;
  }

  private renderTooltip(p: ChartPoint) {
    const x = this.x(this.at!);
    const side = x > this.width / 2 ? `right: ${this.width - x + 12}px` : `left: ${x + 12}px`;
    return html`
      <div class="tooltip" role="status" style="${side}">
        <span class="title">${p.title}</span>
        <strong>${this.money(p.value)}</strong>
        ${(p.details ?? []).map((d) => d.value === null ? nothing : html`
          <span class="detail"><span>${d.label}</span><span>${this.money(d.value)}</span></span>
        `)}
      </div>
    `;
  }

  static styles = css`
    :host { display: block; min-width: 0; font: 400 12px/16px 'Roboto', sans-serif; }
    .plot { position: relative; height: ${HEIGHT}px; border-radius: 8px; touch-action: pan-y; cursor: default; }
    .plot:focus-visible { outline: 2px solid var(--md-sys-color-primary); outline-offset: 2px; }
    svg { display: block; overflow: visible; }

    .grid { stroke: var(--md-sys-color-outline-variant); stroke-width: 1; opacity: 0.5; }
    .grid.zero { opacity: 1; }
    .tick { fill: var(--md-sys-color-on-surface-variant); font: 400 12px/16px 'Roboto', sans-serif; font-variant-numeric: tabular-nums; }
    .tick.year { font-weight: 600; fill: var(--md-sys-color-on-surface); }
    .bar { fill: var(--md-sys-color-primary); transition: opacity 120ms; }
    .bar.apart { fill: none; stroke: var(--md-sys-color-primary); }
    .bar.open { opacity: 0.45; }
    .bar.back { opacity: 0.35; }
    .line { fill: none; stroke: var(--md-sys-color-primary); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .line.ahead { stroke-dasharray: 5 5; }
    .line.compared { stroke: var(--pf-compared); }
    .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 4px; color: var(--md-sys-color-on-surface); font: 400 13px/18px 'Roboto', sans-serif; }
    .legend span { display: inline-flex; align-items: center; gap: 8px; }
    .legend i { width: 18px; height: 0; border-top: 2px solid var(--md-sys-color-primary); }
    .legend i.full, .legend i.apart { box-sizing: border-box; width: 12px; height: 12px; border: 1.5px solid var(--md-sys-color-primary); border-radius: 3px; }
    .legend i.full { background: var(--md-sys-color-primary); }
    .legend i.compared { border-color: var(--pf-compared); }
    .area { fill: var(--md-sys-color-primary); opacity: 0.1; }
    .dot { fill: var(--md-sys-color-primary); stroke: var(--md-sys-color-surface-container-lowest); stroke-width: 2; }
    .cross { stroke: var(--md-sys-color-outline); stroke-width: 1; }
    /* Sets the line apart from the bars it crosses. */
    .reference-gap { fill: none; stroke: var(--md-sys-color-surface-container-lowest); stroke-width: 4; }
    .reference { fill: none; stroke: var(--md-sys-color-on-surface-variant); stroke-width: 1.5; stroke-dasharray: 5 4; }
    .reference.second { stroke-dasharray: 1.5 3.5; stroke-linecap: round; }
    .reference-name {
      fill: var(--md-sys-color-on-surface);
      font: 500 12px/16px 'Roboto', sans-serif;
      paint-order: stroke;
      stroke: var(--md-sys-color-surface-container-lowest);
      stroke-width: 4px;
      stroke-linejoin: round;
    }

    .tooltip {
      position: absolute;
      top: 4px;
      z-index: 2;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 132px;
      max-width: 240px;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--md-sys-color-surface-container-high);
      color: var(--md-sys-color-on-surface);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.24);
      pointer-events: none;
    }
    .tooltip .title { color: var(--md-sys-color-on-surface-variant); }
    .tooltip strong { font: 500 16px/22px 'Roboto', sans-serif; }
    .tooltip .detail { display: flex; justify-content: space-between; gap: 16px; }
    .tooltip .detail > :last-child { font-variant-numeric: tabular-nums; white-space: nowrap; }

    details { margin-top: 4px; }
    summary {
      width: fit-content;
      padding: 6px 0;
      border-radius: 4px;
      color: var(--md-sys-color-primary);
      font: 500 13px/20px 'Roboto', sans-serif;
      cursor: pointer;
    }
    .scroll { max-height: 280px; overflow: auto; }
    table { width: 100%; border-collapse: collapse; font: 400 13px/18px 'Roboto', sans-serif; }
    caption { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    th, td { padding: 6px 8px; text-align: right; font-weight: 400; white-space: nowrap; border-bottom: 1px solid var(--md-sys-color-outline-variant); }
    td { font-variant-numeric: tabular-nums; }
    th:first-child { text-align: left; padding-left: 0; }
    thead th { position: sticky; top: 0; background: var(--md-sys-color-surface-container-lowest); color: var(--md-sys-color-on-surface-variant); }

    @media (prefers-reduced-motion: reduce) { .bar { transition: none; } }
    @media (max-width: 600px) { summary { padding: 12px 0; } }
  `;
}

declare global {
  interface HTMLElementTagNameMap {
    'time-chart': TimeChart;
  }
}
