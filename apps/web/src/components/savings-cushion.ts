import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { cushionApi, type Cushion, type CushionPoint } from '../api/client';
import { i18n } from '../i18n/i18n';
import { desktopUI } from '../styles/desktop-ui';
import { icon, mobileUI } from '../styles/mobile-ui';
import { basisText, goalText, monthsText } from '../utils/cushion';
import { leftOutNote, leftOutText } from '../utils/exceptional';
import { monthName, whole } from '../utils/savings-pace';
import { inRange, type TrendRange } from '../utils/trends';
import type { ChartPoint, ChartReference } from './time-chart';
import './cushion-essentials';
import './cushion-goal';
import './time-chart';

/**
 * In Reports over time: how many months the savings would last, living as now
 * and with only the essentials, and how that changed. It loads and saves by
 * itself, and takes no room while nothing is recorded.
 */
@customElement('savings-cushion')
export class SavingsCushion extends LitElement {
  @property() range: TrendRange = '12';
  @state() private cushion: Cushion | null = null;
  @state() private error = '';
  @state() private dialog: 'essentials' | 'goal' | null = null;

  private onLangChange = () => this.requestUpdate();

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', this.onLangChange);
    void this.load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', this.onLangChange);
  }

  private t(key: string, params?: Record<string, string | number>) {
    return i18n.t(`cushion.${key}`, params);
  }

  async load() {
    try {
      this.cushion = await cushionApi.get();
      this.error = '';
    } catch (e: any) {
      this.error = `${this.t('load_failed')}: ${e?.message ?? e}`;
    }
  }

  protected updated() {
    this.toggleAttribute('hidden', !this.error && !this.cushion?.knownFrom);
  }

  private saved(e: CustomEvent<Cushion>) {
    this.cushion = e.detail;
    this.dialog = null;
  }

  private renderFigure(months: number | null, cost: number, label: string) {
    return html`
      <div class="figure">
        <strong>${monthsText(months ?? 0)}</strong>
        <span>${label}</span>
        <span class="muted">${this.t('a_month', { amount: whole(Math.round(cost)) })}</span>
      </div>
    `;
  }

  private renderChart({ points, goal }: Cushion) {
    const shown = inRange(points, this.range).filter((p) => p.all !== null);
    if (shown.length < 2) return nothing;
    const essential = shown.some((p) => p.essential !== null);
    const label = { all: this.t('chart_all'), essential: this.t('chart_essential') };
    const chart: ChartPoint[] = shown.map((p, i) => {
      const month = p.day.slice(0, 7);
      return {
        month,
        title: i === shown.length - 1 ? i18n.t('trends.today') : i18n.t('trends.end_of', { month: monthName(month) }),
        value: p.all!,
        details: essential ? [{ label: label.essential, value: p.essential }] : undefined,
      };
    });
    const references: ChartReference[] = goal
      // With two lines it has to say which one it is for
      ? [{ label: this.t(!essential ? 'chart_goal' : goal.essential ? 'chart_goal_essential' : 'chart_goal_all'), values: shown.map(() => goal.months) }]
      : [];
    return html`
      <time-chart
        kind="line"
        .points="${chart}"
        .references="${references}"
        .comparison="${essential ? { own: label.all, label: label.essential, values: shown.map((p) => p.essential) } : null}"
        .money="${monthsText}"
        label="${this.t('chart')}"
        valueLabel="${label.all}"></time-chart>
    `;
  }

  private renderKnown(cushion: Cushion) {
    const { monthly, points, goal, source } = cushion;
    const now = points[points.length - 1] as CushionPoint | undefined;
    const goalLine = goalText(cushion);
    return html`
      <div class="figures">
        ${this.renderFigure(now?.all ?? null, monthly.all!, this.t('all'))}
        ${monthly.essential === null
          ? html`<p class="muted ask">${this.t('essentials_unknown')}</p>`
          : this.renderFigure(now?.essential ?? null, monthly.essential, this.t('essential'))}
      </div>
      ${goalLine ? html`<p class="goal">${icon('flag', 20)}<span>${goalLine} <a href="goals">${this.t('open_goals')}</a></span></p>` : nothing}
      ${this.renderChart(cushion)}
      ${source === 'typed' ? html`<p class="muted">${this.t('typed')} <a href="goals">${this.t('open_goals')}</a></p>` : nothing}
      <p class="muted">${basisText(cushion)}</p>
      ${leftOutNote(leftOutText({ out: cushion.exceptional }, (n) => whole(Math.round(n))))}
      <div class="acts">
        <button class="d-btn-text" @click="${() => { this.dialog = 'essentials'; }}">
          ${this.t(monthly.essential === null ? 'choose_essentials' : 'change_essentials')}
        </button>
        <button class="d-btn-text" @click="${() => { this.dialog = 'goal'; }}">${this.t(goal ? 'change_goal' : 'make_goal')}</button>
      </div>
      <cushion-essentials
        .cushion="${this.dialog === 'essentials' ? cushion : null}"
        @saved="${this.saved}"
        @close="${() => { this.dialog = null; }}"></cushion-essentials>
      <cushion-goal
        .cushion="${this.dialog === 'goal' ? cushion : null}"
        @saved="${this.saved}"
        @close="${() => { this.dialog = null; }}"></cushion-goal>
    `;
  }

  render() {
    const { cushion, error } = this;
    if (!error && !cushion?.knownFrom) return nothing;
    return html`
      <section class="d-panel">
        <div>
          <h2>${this.t('title')}</h2>
          <p class="muted">${this.t('hint')}</p>
        </div>
        ${error ? html`<p class="error" role="alert">${error}</p>` : nothing}
        ${!cushion?.knownFrom ? nothing : cushion.monthly.all
          ? this.renderKnown(cushion)
          : html`<p class="muted">${cushion.monthly.all === null
            ? this.t('waiting', { month: monthName(cushion.knownFrom) })
            : i18n.t('trends.nothing_spent')}</p>`}
      </section>
    `;
  }

  static styles = [mobileUI, desktopUI, css`
    :host { display: block; min-width: 0; height: auto; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    :host([hidden]) { display: none; }
    p, h2 { margin: 0; padding: 0; text-wrap: pretty; }
    h2 { font: 500 16px/22px 'Roboto', sans-serif; }
    a { color: var(--md-sys-color-primary); font-weight: 500; }
    button { border: none; }
    .d-panel { height: auto; overflow: visible; padding: 16px 18px; gap: 12px; }
    .muted { font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .error { padding: 10px 14px; border-radius: 12px; background: var(--pf-status-behind-bg); color: var(--pf-status-behind-text); }
    .figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(168px, 100%), 1fr)); gap: 12px 24px; align-items: start; }
    .figure { display: flex; flex-direction: column; min-width: 0; }
    .figure strong { font: 400 28px/34px 'Roboto', sans-serif; }
    .ask { padding-top: 6px; }
    .goal { display: flex; gap: 8px; }
    .goal .m-icon { flex-shrink: 0; color: var(--md-sys-color-primary); }
    .acts { display: flex; flex-wrap: wrap; gap: 4px 8px; margin: 0 -8px; }

    @media (max-width: 600px) {
      .d-panel { padding: 16px; }
      .d-btn-text { min-height: 44px; border-radius: 22px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    'savings-cushion': SavingsCushion;
  }
}
