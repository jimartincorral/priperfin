import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { api } from '../api/client';
import { i18n } from '../i18n/i18n';
import '../components/divide-earlier';
import '../components/rule-editor';
import '../components/suggestion-list';
import type { SuggestionList, SuggestionSection } from '../components/suggestion-list';
import { NOTIFY_EVENT } from '../components/app-toast';
import { partsText } from '../utils/divisions';
import {
  bottomSheet,
  icon,
  mobileUI,
  snackbar,
  watchMobileViewport,
  type SnackbarOptions,
} from '../styles/mobile-ui';

const SECTIONS: SuggestionSection[] = ['rules'];

@customElement('view-rules')
export class ViewRules extends LitElement {
  @state() rules: any[] = [];
  @state() loading = false;
  @state() showEditor = false;
  @state() editingRule: any = null;
  @state() categories: any[] = [];
  @state() applying = false;
  @state() applyingAll = false;
  /** The rule whose earlier payments the user picks from. */
  @state() private dividing: { rule: string; quiet: boolean } | null = null;

  // --- Mobile layer (<= 600px). The desktop list above the breakpoint is untouched. ---
  @state() isMobile = false;
  /** Rule card expanded to show its action row, or null. */
  @state() expandedRuleId: string | null = null;
  @state() ruleToDelete: any = null;
  @state() snack: SnackbarOptions | null = null;

  @state() private pendingConfirm: { message: string; confirmLabel: string } | null = null;
  private confirmResolver: ((ok: boolean) => void) | null = null;
  private unwatchViewport?: () => void;
  private snackTimer?: number;

  static styles = [css`
    :host {
      display: block;
      padding: 0;
    }
    
    .page-header {
      margin-bottom: 24px;
    }

    .page-header + suggestion-list { margin-bottom: 24px; }
    
    .page-title { 
      font: var(--md-sys-typescale-headline-large); 
      margin: 0 0 8px 0;
      color: var(--md-sys-color-on-surface); 
    }
    
    .page-subtitle {
      font: var(--md-sys-typescale-body-medium);
      color: var(--md-sys-color-on-surface-variant);
      margin: 0;
    }
    
    .card { 
      background: var(--md-sys-color-surface-container-low); 
      padding: 24px; 
      border-radius: var(--md-sys-shape-corner-medium); 
      margin-bottom: 24px; 
      box-shadow: 0 1px 3px 0 rgba(0,0,0,0.12); 
    }

    .toolbar { 
      display: flex; 
      justify-content: space-between; 
      align-items: center; 
      margin-bottom: 16px; 
      gap: 16px;
    }

    button {
      height: 40px;
      padding: 0 24px;
      border-radius: 20px;
      border: none;
      font: var(--md-sys-typescale-label-large);
      cursor: pointer;
      background: var(--md-sys-color-primary);
      color: var(--md-sys-color-on-primary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
    }
    
    button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    
    .btn-secondary {
      background: transparent;
      border: 1px solid var(--md-sys-color-outline);
      color: var(--md-sys-color-primary);
    }
    
    .btn-small {
      height: 32px;
      padding: 0 16px;
      font-size: 0.875rem;
    }

    .rule-list { 
      display: flex; 
      flex-direction: column; 
      gap: 8px; 
    }
    
    .rule-item {
      display: flex;
      align-items: center;
      padding: 16px;
      background: var(--md-sys-color-surface);
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 12px;
      gap: 16px;
    }

    .rule-reorder {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .rule-content { 
      flex: 1; 
      min-width: 0;
    }
    
    .rule-name { 
      font: var(--md-sys-typescale-title-medium);
      color: var(--md-sys-color-on-surface); 
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    
    .rule-desc { 
      font: var(--md-sys-typescale-body-small);
      color: var(--md-sys-color-on-surface-variant); 
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    
    .rule-category {
      padding: 4px 8px;
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
      border-radius: 6px;
      font-size: 0.75rem;
      white-space: nowrap;
    }
    
    .parts { flex-basis: 100%; font: 500 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); overflow-wrap: anywhere; }

    .badge {
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 0.7rem;
      font-weight: 500;
      white-space: nowrap;
    }
    
    .badge-disabled {
      background: var(--md-sys-color-surface-variant);
      color: var(--md-sys-color-on-surface-variant);
    }
    
    .badge-auto {
      background: var(--md-sys-color-tertiary-container);
      color: var(--md-sys-color-on-tertiary-container);
    }
    
    .badge-suggest {
      background: var(--md-sys-color-primary-container);
      color: var(--md-sys-color-on-primary-container);
    }

    .actions { 
      display: flex; 
      gap: 8px; 
      flex-wrap: wrap;
    }
    
    .btn-icon {
      padding: 8px;
      width: 36px;
      height: 36px;
      background: transparent;
      color: var(--md-sys-color-on-surface-variant);
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 18px;
    }
    
    .btn-icon:hover { 
      background: var(--md-sys-color-surface-container-highest); 
    }
    
    .empty-state {
      text-align: center;
      padding: 48px 24px;
      color: var(--md-sys-color-on-surface-variant);
    }
    
    .empty-state-icon {
      font-size: 64px;
      margin-bottom: 16px;
      opacity: 0.5;
    }
    
    @media (max-width: 600px) {
      .toolbar {
        flex-direction: column;
        align-items: stretch;
      }

      .rule-item {
        flex-wrap: wrap;
      }

      .actions {
        width: 100%;
        justify-content: flex-end;
      }
    }

    /* ---------- mobile ---------- */

    .u-screen {
      display: flex;
      flex-direction: column;
      min-height: calc(100dvh - 64px - env(safe-area-inset-bottom, 0px));
    }

    /* grow into the spare space but never shrink the cards */
    .u-list { flex: 1 0 auto; display: flex; flex-direction: column; gap: 8px; }

    .u-card {
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 12px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      /* buttons default to align-items: center, which would stop the card's
         rows from spreading to full width */
      align-items: stretch;
      flex-shrink: 0;
      gap: 8px;
      background: none;
      width: 100%;
      box-sizing: border-box;
      text-align: left;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .u-card-line1 { display: flex; align-items: center; gap: 8px; }
    .u-card-index {
      font: 500 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      flex-shrink: 0;
    }
    .u-card-name {
      flex: 1;
      min-width: 0;
      font: 500 16px/24px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .u-card-line2 {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font: 400 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .u-card-line3 { display: flex; align-items: center; gap: 8px; }
    .u-reorder { display: flex; flex-direction: column; gap: 2px; }
    .u-reorder button {
      width: 40px;
      height: 20px;
      padding: 0;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 4px;
      background: transparent;
      color: var(--md-sys-color-on-surface-variant);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .u-badge {
      padding: 2px 8px;
      border-radius: 6px;
      font: 500 11px/16px 'Roboto', sans-serif;
      white-space: nowrap;
    }
    .u-badge.auto {
      background: var(--md-sys-color-tertiary-container);
      color: var(--md-sys-color-on-tertiary-container);
    }
    .u-badge.suggest {
      background: var(--md-sys-color-primary-container);
      color: var(--md-sys-color-on-primary-container);
    }
    .u-badge.off {
      background: var(--md-sys-color-outline-variant);
      color: var(--md-sys-color-on-surface-variant);
    }
  `, mobileUI];

  async connectedCallback() {
    super.connectedCallback();
    this.unwatchViewport = watchMobileViewport(this);
    await this.loadRules();
    await this.loadCategories();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.unwatchViewport?.();
    if (this.snackTimer) window.clearTimeout(this.snackTimer);
  }

  /** Inline snackbar above the nav; replaces alert() on the mobile path. */
  private notify(message: string) {
    if (!this.isMobile) {
      // Desktop: the app-level <app-toast> shows it; no blocking alert().
      window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message } }));
      return;
    }
    if (this.snackTimer) window.clearTimeout(this.snackTimer);
    this.snack = { message };
    this.snackTimer = window.setTimeout(() => { this.snack = null; }, 4000);
  }

  /**
   * Same contract as window.confirm(), but on mobile it resolves through a
   * bottom sheet instead of a native dialog.
   */
  private askConfirm(message: string, confirmLabel?: string): Promise<boolean> {
    if (!this.isMobile) return Promise.resolve(confirm(message));
    return new Promise<boolean>(resolve => {
      this.confirmResolver?.(false); // only one dialog at a time
      this.confirmResolver = resolve;
      this.pendingConfirm = { message, confirmLabel: confirmLabel || i18n.t('common.save') };
    });
  }

  private settleConfirm(ok: boolean) {
    this.pendingConfirm = null;
    const resolve = this.confirmResolver;
    this.confirmResolver = null;
    resolve?.(ok);
  }

  async loadRules() {
    this.loading = true;
    try {
      this.rules = await api.get('/rules');
    } catch (e) {
      console.error(e);
      this.notify(i18n.t('rules.errors.load_failed'));
    } finally {
      this.loading = false;
    }
  }

  /** A rule changed here can settle a suggestion, or give rise to one. */
  private reloadSuggestions() {
    void this.renderRoot?.querySelector<SuggestionList>('suggestion-list')?.load();
  }

  private renderSuggestions() {
    return html`
      <suggestion-list
        folded
        .sections="${SECTIONS}"
        @changed="${() => this.loadRules()}">
      </suggestion-list>
    `;
  }

  async loadCategories() {
    try {
      this.categories = await api.get('/categories');
    } catch (e) {
      console.error(e);
    }
  }

  startCreate() {
    this.editingRule = null;
    this.showEditor = true;
  }

  startEdit(rule: any) {
    this.editingRule = rule;
    this.showEditor = true;
  }

  async deleteRule(id: string) {
    if (!(await this.askConfirm(i18n.t('rules.delete_confirm'), i18n.t('common.delete')))) return;
    try {
      await api.delete(`/rules/${id}`);
      await this.loadRules();
      this.reloadSuggestions();
    } catch (e) {
      console.error(e);
      this.notify(i18n.t('rules.errors.delete_failed'));
    }
  }

  async handleSave(ruleData: any) {
    try {
      const saved = this.editingRule?.id
        ? await api.patch(`/rules/${this.editingRule.id}`, ruleData)
        : await api.post('/rules', ruleData);

      this.showEditor = false;
      if (ruleData.parts && saved.enabled !== false) this.dividing = { rule: saved.id, quiet: true };
      await this.loadRules();
      this.reloadSuggestions();
    } catch (e: any) {
      console.error(e);
      this.notify(i18n.t('rules.errors.save_failed') + ': ' + e.message);
    }
  }

  async toggleEnabled(rule: any) {
    try {
      await api.patch(`/rules/${rule.id}`, { enabled: !rule.enabled });
      await this.loadRules();
      this.reloadSuggestions();
    } catch (e) {
      console.error(e);
    }
  }

  async moveRule(index: number, direction: 'up' | 'down') {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === this.rules.length - 1) return;

    const newIndex = direction === 'up' ? index - 1 : index + 1;
    const newRules = [...this.rules];
    
    [newRules[index], newRules[newIndex]] = [newRules[newIndex], newRules[index]];
    
    const ids = newRules.map(r => r.id);
    this.rules = newRules;
    
    try {
      await api.post('/rules/reorder', { ruleIds: ids });
      await this.loadRules();
    } catch (e) {
      console.error(e);
      await this.loadRules();
    }
  }

  // NEW: Apply rule to existing transactions
  async applyRule(rule: any) {
    if (rule.parts?.length) {
      this.dividing = { rule: rule.id, quiet: false };
      return;
    }
    if (!(await this.askConfirm(i18n.t('rules.apply_confirm'), i18n.t('rules.apply_rule')))) return;
    
    this.applying = true;
    try {
      const result = await api.post(`/rules/${rule.id}/apply`, {});
      const count = result.matchCount || 0;
      this.notify(i18n.t('rules.applied_success').replace('{count}', count.toString()));
      await this.loadRules();
    } catch (e: any) {
      console.error(e);
      this.notify(i18n.t('rules.errors.apply_failed'));
    } finally {
      this.applying = false;
    }
  }

  async applyAllRules() {
    if (!(await this.askConfirm(i18n.t('rules.apply_all_confirm'), i18n.t('rules.apply_all_rules')))) {
      return;
    }
    
    this.applyingAll = true;
    try {
      let totalMatched = 0;
      // What divides payments has the user pick which ones
      const enabledRules = this.rules.filter(r => r.enabled && !r.parts?.length);
      
      for (const rule of enabledRules) {
        try {
          const result = await api.post(`/rules/${rule.id}/apply`, {});
          totalMatched += result.matchCount || result.matched || 0;
        } catch (err) {
          console.error(`Failed to apply rule ${rule.name}`, err);
        }
      }
      
      this.notify(i18n.t('rules.apply_all_success').replace('{count}', totalMatched.toString()));
      await this.loadRules();
    } catch (e) {
      console.error('Failed to apply all rules', e);
      this.notify(i18n.t('rules.errors.apply_failed'));
    } finally {
      this.applyingAll = false;
    }
  }

  formatLastMatched(rule: any) {
    if (!rule.lastMatched) return i18n.t('rules.never_matched');
    
    const date = new Date(rule.lastMatched);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    
    const ago = new Intl.RelativeTimeFormat(i18n.getLocale(), { numeric: 'auto' });
    if (diffDays < 7) return ago.format(-diffDays, 'day');
    if (diffDays < 30) return ago.format(-Math.floor(diffDays / 7), 'week');
    return date.toLocaleDateString(i18n.getLocale());
  }

  // ------------------------------------------------------------------
  // Mobile layout
  // ------------------------------------------------------------------

  private renderMobileRuleCard(rule: any, index: number) {
    const expanded = this.expandedRuleId === rule.id;

    return html`
      <div class="u-card" style="opacity: ${rule.enabled ? 1 : 0.5}"
        @click="${() => { this.expandedRuleId = expanded ? null : rule.id; }}">
        <div class="u-card-line1">
          <span class="u-card-index" title="${i18n.t('rules.priority')}: ${rule.priority}">
            #${index + 1}
          </span>
          <span class="u-card-name">${rule.name}</span>
          ${!rule.enabled
            ? html`<span class="u-badge off">${i18n.t('rules.disabled')}</span>`
            : rule.mode === 'AUTO_APPLY'
              ? html`<span class="u-badge auto">⚡ ${i18n.t('rules.mode_auto_apply')}</span>`
              : html`<span class="u-badge suggest">💡 ${i18n.t('rules.mode_suggest')}</span>`}
        </div>

        <div class="u-card-line2">
          ${rule.category
            ? html`<span class="m-tag">${rule.category.icon} ${rule.category.name}</span>`
            : rule.parts?.length ? html`<span class="parts">🔀 ${partsText(rule.parts, this.categories)}</span>` : nothing}
          <span>
            ${i18n.t('rules.match_count').replace('{count}', rule.matchCount || 0)} ·
            ${this.formatLastMatched(rule)}
          </span>
        </div>

        ${expanded ? html`
          <div class="u-card-line3" @click="${(e: Event) => e.stopPropagation()}">
            <button class="m-btn short outlined" style="flex: 1" ?disabled="${this.applying}"
              @click="${() => this.applyRule(rule)}">
              ${i18n.t('rules.apply_rule')}
            </button>
            <button
              class="m-btn short outlined"
              style="width: 40px; padding: 0"
              title="${i18n.t(rule.enabled ? 'rules.switch_off' : 'rules.switch_on')}"
              @click="${() => this.toggleEnabled(rule)}">
              ${icon(rule.enabled ? 'pause' : 'play_arrow', 18)}
            </button>
            <button
              class="m-btn short outlined"
              style="width: 40px; padding: 0"
              title="${i18n.t('common.edit')}"
              @click="${() => this.startEdit(rule)}">
              ${icon('edit', 18)}
            </button>
            <button
              class="m-btn short outlined"
              style="width: 40px; padding: 0; color: var(--md-sys-color-error); border-color: var(--md-sys-color-error)"
              title="${i18n.t('common.delete')}"
              @click="${() => this.deleteRule(rule.id)}">
              ${icon('delete', 18)}
            </button>
            <div class="u-reorder">
              <button ?disabled="${index === 0}" @click="${() => this.moveRule(index, 'up')}"
                title="${i18n.t('rules.priority_help')}">
                ${icon('keyboard_arrow_up', 16)}
              </button>
              <button
                ?disabled="${index === this.rules.length - 1}"
                @click="${() => this.moveRule(index, 'down')}"
                title="${i18n.t('rules.priority_help')}">
                ${icon('keyboard_arrow_down', 16)}
              </button>
            </div>
          </div>
        ` : nothing}
      </div>
    `;
  }

  private renderDividing() {
    return html`
      <divide-earlier
        .rule="${this.dividing?.rule ?? null}"
        ?quiet="${this.dividing?.quiet}"
        .categories="${this.categories}"
        @close="${() => { this.dividing = null; }}"
        @done="${() => { this.dividing = null; void this.loadRules(); this.reloadSuggestions(); }}"
        @changed="${() => { void this.loadRules(); this.reloadSuggestions(); }}">
      </divide-earlier>
    `;
  }

  private renderConfirmSheet() {
    return bottomSheet({
      open: this.pendingConfirm !== null,
      onDismiss: () => this.settleConfirm(false),
      content: html`
        <div class="m-subtitle" style="white-space: pre-line">${this.pendingConfirm?.message ?? ''}</div>
        <div style="display: flex; gap: 12px;">
          <button class="m-btn outlined" style="flex: 1" @click="${() => this.settleConfirm(false)}">
            ${i18n.t('common.cancel')}
          </button>
          <button class="m-btn" style="flex: 1" @click="${() => this.settleConfirm(true)}">
            ${this.pendingConfirm?.confirmLabel ?? i18n.t('common.save')}
          </button>
        </div>
      `,
    });
  }

  private renderMobile() {
    return html`
      <div class="m-screen u-screen">
        <div class="m-title-row">
          <h1 class="m-title">${i18n.t('rules.title')}</h1>
        </div>
        <p class="m-subtitle">${i18n.t('rules.priority_explanation')}</p>

        <div style="display: flex; gap: 8px;">
          <button
            class="m-btn short outlined"
            style="flex: 1; height: 44px; border-radius: 22px"
            ?disabled="${this.applyingAll}"
            @click="${this.applyAllRules}">
            ${this.applyingAll ? i18n.t('rules.applying_all') : i18n.t('rules.apply_all_rules')}
          </button>
        </div>

        ${this.renderSuggestions()}

        <div class="u-list">
          ${this.loading
            ? html`<div class="m-progress-bar"></div>`
            : this.rules.length === 0
              ? html`
                <div class="m-empty" style="padding-top: 40px">
                  <div class="m-empty-circle">${icon('rule', 40)}</div>
                  <div class="m-empty-title">${i18n.t('rules.no_rules')}</div>
                </div>
              `
              : this.rules.map((rule, index) => this.renderMobileRuleCard(rule, index))}
        </div>

        <!-- Pinned so it never covers the last card -->
        <div class="m-pinned">
          <button class="m-btn form block" @click="${this.startCreate}">
            ${icon('add', 22)} ${i18n.t('mobile.add_rule')}
          </button>
        </div>

        ${this.renderConfirmSheet()}
        ${snackbar(this.snack)}
      </div>

      ${this.showEditor ? html`
        <rule-editor
          .rule="${this.editingRule}"
          .categories="${this.categories}"
          @save="${(e: CustomEvent) => this.handleSave(e.detail)}"
          @cancel="${() => this.showEditor = false}"
        ></rule-editor>
      ` : ''}
      ${this.renderDividing()}
    `;
  }

  render() {
    if (this.isMobile) return this.renderMobile();

    return html`
      <div class="page-header">
        <h1 class="page-title">${i18n.t('rules.title')}</h1>
        <p class="page-subtitle">
          ${i18n.t('rules.intro')}
          ${i18n.t('rules.priority_explanation')}
        </p>
      </div>

      ${this.renderSuggestions()}

      <div class="card">
        <div class="toolbar">
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button class="btn-secondary" @click="${this.applyAllRules}" ?disabled="${this.applyingAll}">
              ${this.applyingAll ? i18n.t('rules.applying_all') : i18n.t('rules.apply_all_rules')}
            </button>
          </div>
          <button @click="${this.startCreate}">+ ${i18n.t('rules.add_rule')}</button>
        </div>

        ${this.loading ? html`
          <div class="empty-state">
            <div>${i18n.t('common.loading')}</div>
          </div>
        ` : ''}

        ${!this.loading && this.rules.length === 0 ? html`
          <div class="empty-state">
            <div class="empty-state-icon">📏</div>
            <div style="font-size: 1.1rem; margin-bottom: 8px;">${i18n.t('rules.no_rules')}</div>
          </div>
        ` : ''}

        <div class="rule-list">
          ${this.rules.map((rule, index) => html`
            <div class="rule-item" style="opacity: ${rule.enabled ? 1 : 0.5}">
              <div style="display: flex; flex-direction: column; align-items: center; gap: 4px; margin-right: 8px;">
                <div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); font-weight: 500;" title="${i18n.t('rules.priority')}: ${rule.priority}">
                  #${index + 1}
                </div>
              </div>
              <div class="rule-reorder">
                <button 
                  class="btn-icon" 
                  @click="${() => this.moveRule(index, 'up')}" 
                  ?disabled="${index === 0}"
                  title="${i18n.t('rules.move_up')}"
                >
                  ▲
                </button>
                <button 
                  class="btn-icon" 
                  @click="${() => this.moveRule(index, 'down')}" 
                  ?disabled="${index === this.rules.length - 1}"
                  title="${i18n.t('rules.move_down')}"
                >
                  ▼
                </button>
              </div>
              
              <div class="rule-content">
                <div class="rule-name">
                  <span>${rule.name}</span>
                  ${!rule.enabled ? html`<span class="badge badge-disabled">${i18n.t('rules.disabled')}</span>` : ''}
                  ${rule.mode === 'AUTO_APPLY' 
                    ? html`<span class="badge badge-auto">⚡ ${i18n.t('rules.mode_auto_apply')}</span>` 
                    : html`<span class="badge badge-suggest">💡 ${i18n.t('rules.mode_suggest')}</span>`
                  }
                </div>
                <div class="rule-desc">
                  ${rule.category
                    ? html`<span class="rule-category">${rule.category.icon} ${rule.category.name}</span>`
                    : rule.parts?.length ? html`<span class="parts">🔀 ${partsText(rule.parts, this.categories)}</span>` : ''}
                  <span>${i18n.t('rules.match_count').replace('{count}', rule.matchCount || 0)}</span>
                  <span>•</span>
                  <span>${i18n.t('rules.last_matched')}: ${this.formatLastMatched(rule)}</span>
                </div>
              </div>

              <div class="actions">
                <button 
                  class="btn-small btn-secondary" 
                  @click="${() => this.applyRule(rule)}"
                  ?disabled="${this.applying}"
                  title="${i18n.t('rules.apply_rule')}"
                >
                  ${i18n.t('rules.apply_rule')}
                </button>
                <button 
                  class="btn-icon" 
                  @click="${() => this.toggleEnabled(rule)}" 
                  title="${i18n.t(rule.enabled ? 'rules.switch_off' : 'rules.switch_on')}"
                >
                  ${rule.enabled ? '⏸' : '▶'}
                </button>
                <button 
                  class="btn-icon" 
                  @click="${() => this.startEdit(rule)}"
                  title="${i18n.t('common.edit')}"
                >
                  ✎
                </button>
                <button 
                  class="btn-icon" 
                  style="color: var(--md-sys-color-error); border-color: var(--md-sys-color-error);" 
                  @click="${() => this.deleteRule(rule.id)}"
                  title="${i18n.t('common.delete')}"
                >
                  🗑
                </button>
              </div>
            </div>
          `)}
        </div>
      </div>

      ${this.showEditor ? html`
        <rule-editor
          .rule="${this.editingRule}"
          .categories="${this.categories}"
          @save="${(e: CustomEvent) => this.handleSave(e.detail)}"
          @cancel="${() => this.showEditor = false}"
        ></rule-editor>
      ` : ''}
      ${this.renderDividing()}
    `;
  }
}
