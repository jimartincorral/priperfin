import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { api, goalsApi, savingsApi, type PaidGoal, type SavingsPace, type SavingsPot } from '../api/client';
import '../components/filterable-select';
import '../components/goal-questions';
import '../components/paid-goals';
import '../components/savings-pace';
import '../components/savings-division';
import '../components/savings-sources';
import type { SelectOption } from '../components/filterable-select';
import {
  appBar,
  bottomSheet,
  icon,
  mobileUI,
  skeleton,
  snackbar,
  watchMobileViewport,
  type SnackbarOptions,
} from '../styles/mobile-ui';
import {
  contentWidth,
  desktopUI,
  field as formField,
  footnote,
  paletteColor,
  rankedBar,
  statusPill,
  watchViewportWidth,
} from '../styles/desktop-ui';

import { i18n } from '../i18n/i18n';
import { currencySymbol } from '../utils/currency';
import { sourcesText } from '../utils/savings';
import { forecastText } from '../utils/savings-pace';
import { followsLink, followsText, tagText } from '../utils/goal-payments';
import { NOTIFY_EVENT } from '../components/app-toast';

interface Filter {
  id: string;
  field: string;
  operator: string;
  value: string;
}

@customElement('view-goals')
export class ViewGoals extends LitElement {
  private readonly totalSavingsSettingKey = 'goals_total_savings';

  @state() goals: any[] = [];
  @state() private paid: PaidGoal[] = [];
  @state() categories: any[] = [];
  @state() loading = false;
  @state() currency = 'USD';

  /** What the goals are filled from; `totalSavings` is its total. */
  @state() private pot: SavingsPot | null = null;
  /** What really reaches the followed savings; null when it cannot be told. */
  @state() private pace: SavingsPace | null = null;
  @state() private choosingSources = false;
  @state() totalSavings: number = 0;
  @state() unassigned: number = 0;

  // Inline Editing State

  @state() sortField = 'targetDate';
  @state() sortDirection: 'asc' | 'desc' = 'asc';

  @state() filters: Filter[] = [];
  @state() filterField: string = 'name';
  @state() filterOperator: string = 'contains';
  @state() filterValue: string = '';

  @state() showDistributeMenu: 'unassigned' | 'all' | null = null;
  
  @state() newGoal: any = { name: '', categoryId: '', startDate: '', targetDate: '', targetAmount: 0, isEvergreen: false, targetMonths: null };

  // --- Mobile layer (<= 600px). The desktop table above the breakpoint is untouched. ---
  @state() isMobile = false;
  /** Goal being viewed on the detail screen, or null for the list. */
  @state() detailGoalId: string | null = null;
  @state() showGoalForm = false;
  @state() showDistributeSheet = false;
  @state() private distributeScope: 'unassigned' | 'all' = 'unassigned';
  @state() showContributeSheet = false;
  @state() contributeAmount = '';
  /** Mobile editor for the savings pot; the desktop strip edits it inline. */
  @state() showTotalSavingsSheet = false;
  @state() totalSavingsDraft = '';
  @state() goalToDelete: string | null = null;
  /** Inline validation messages for the mobile goal form, keyed by field. */
  @state() formErrors: Record<string, string> = {};

  // --- Desktop layer (> 600px) ---
  /** Card whose inline expand is open; only one at a time. */
  @state() private openGoalId: string | null = null;
  /** Goal whose inline contribution field is open. */
  @state() private contributeFor: string | null = null;
  @state() private distributeMode: 'byDate' | 'toOnTrack' | 'proportional' = 'toOnTrack';
  @state() private showSortMenu = false;
  @state() private showFilterMenu = false;
  @state() private goalCatMenu = false;
  /** Drives the responsive removal of the side column. */
  @state() viewportWidth = window.innerWidth;
  @state() snack: SnackbarOptions | null = null;

  private unwatchViewport?: () => void;
  private unwatchWidth?: () => void;
  private snackTimer?: number;

  get sortedGoals() {
    let goalsArray = Array.isArray(this.goals) ? [...this.goals] : [];

    // Apply Filters
    if (this.filters.length > 0) {
      goalsArray = goalsArray.filter(g => this.checkFilter(g));
    }

    return goalsArray.sort((a, b) => {
      let valA: any;
      let valB: any;

      if (this.sortField === 'categoryId') {
        const catA = this.categories.find(c => c.id === a.categoryId);
        const catB = this.categories.find(c => c.id === b.categoryId);
        valA = catA ? catA.name : '';
        valB = catB ? catB.name : '';
      } else if (this.sortField === 'status') {
        const getDiff = (g: any) => Number(g.savedAmount || 0) - this.getEffectiveShouldHaveSaved(g);
        valA = getDiff(a);
        valB = getDiff(b);
      } else if (this.sortField === 'targetAmount' || this.sortField === 'savedAmount') {
        // Prisma Decimal arrives over the wire as a string, so comparing the
        // raw field put 10000 before 200. Every other reader of these fields
        // coerces; the sort has to as well.
        valA = Number(a[this.sortField] || 0);
        valB = Number(b[this.sortField] || 0);
      } else if (this.sortField === 'targetDate' || this.sortField === 'startDate') {
        // Effective date, so an evergreen goal (no targetDate) sorts by the
        // date it is actually working towards instead of comparing null
        valA = this.sortField === 'targetDate'
          ? this.getEffectiveTargetDate(a).getTime()
          : new Date(a.startDate || 0).getTime();
        valB = this.sortField === 'targetDate'
          ? this.getEffectiveTargetDate(b).getTime()
          : new Date(b.startDate || 0).getTime();
      } else {
        valA = a[this.sortField];
        valB = b[this.sortField];
      }

      if (valA < valB) return this.sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return this.sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }

  checkFilter(goal: any) {
      return this.filters.every(filter => {
          let goalValue = goal[filter.field];
          
          if (filter.field === 'categoryId') {
             const cat = this.categories.find(c => c.id === goal.categoryId);
             goalValue = cat ? cat.name : ''; 
          } else if (filter.field === 'status') {
             const targetAmount = Number(goal.targetAmount || 0);
             const savedAmount = Number(goal.savedAmount || 0);
             const percent = targetAmount > 0 ? (savedAmount / targetAmount) * 100 : 0;
             const shouldHave = this.getEffectiveShouldHaveSaved(goal);
             const diff = savedAmount - shouldHave;
             
             if (percent >= 100) goalValue = 'completed';
             else if (diff < 0) goalValue = 'at_risk';
             else goalValue = 'on_track';
          }

          let filterVal: any = filter.value;
          let itemVal: any = goalValue;

          // Numeric handling
          if (['targetAmount', 'savedAmount'].includes(filter.field)) {
             itemVal = Number(itemVal || 0);
             filterVal = Number(filterVal);
          } else if (['startDate', 'targetDate'].includes(filter.field)) {
             itemVal = itemVal ? new Date(itemVal).getTime() : 0;
             filterVal = filterVal ? new Date(filterVal).getTime() : 0;
          } else {
             itemVal = String(itemVal || '').toLowerCase();
             filterVal = String(filterVal).toLowerCase();
          }

          switch (filter.operator) {
            case 'contains': return typeof itemVal === 'string' && itemVal.includes(filterVal);
            case 'equals': return itemVal == filterVal;
            case 'gt': return itemVal > filterVal;
            case 'lt': return itemVal < filterVal;
            case 'gte': return itemVal >= filterVal;
            case 'lte': return itemVal <= filterVal;
            default: return true;
          }
      });
  }

  addFilter() {
    // Basic validation
    if (!this.filterValue && this.filterOperator === 'contains') return;

    this.filters = [
      ...this.filters,
      {
        id: Math.random().toString(36).substring(7),
        field: this.filterField,
        operator: this.filterOperator,
        value: this.filterValue
      }
    ];
    this.filterValue = ''; 
    this.saveFilters();
  }

  removeFilter(id: string) {
    this.filters = this.filters.filter(f => f.id !== id);
    this.saveFilters();
  }

  clearFilters() {
    this.filters = [];
    this.saveFilters();
  }

  saveFilters() {
      localStorage.setItem('priperfin_goals_filters', JSON.stringify(this.filters));
  }

  getFieldLabel(field: string) {
      switch(field) {
          case 'name': return i18n.t('goals.goal_name');
          case 'categoryId': return i18n.t('common.category');
          case 'startDate': return i18n.t('goals.start_date');
          case 'targetDate': return i18n.t('goals.target_date');
          case 'targetAmount': return i18n.t('goals.target_amount');
          case 'savedAmount': return i18n.t('goals.current_saved');
          case 'status': return i18n.t('goals.status.on_track');
          default: return field;
      }
  }

  getOperatorLabel(op: string) {
      return i18n.t(`goals.filter.op.${op}`) || op;
  }

  toggleSort(field: string) {
    if (this.sortField === field) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDirection = 'asc';
    }
  }

  getCategoryOptions(): SelectOption[] {
    const options: SelectOption[] = [
      { value: '', label: i18n.t('common.uncategorized') }
    ];
    
    // Goals use simple category list (no hierarchy)
    const goalCategories = this.categories.filter(c => c.type === 'GOAL').sort((a, b) => a.name.localeCompare(b.name));
    
    goalCategories.forEach(cat => {
      options.push({
        value: cat.id,
        label: cat.name,
        icon: cat.icon
      });
    });
    
    return options;
  }

  static styles = [css`
    :host { display: block; }

    /* New / duplicate goal dialog (desktop) */
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
    }
    .modal {
      background: var(--md-sys-color-surface-container-high);
      color: var(--md-sys-color-on-surface);
      padding: 24px;
      border-radius: 28px;
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
      width: calc(100% - 32px);
      max-height: 90vh;
      overflow-y: auto;
      box-sizing: border-box;
    }
    .modal .d-screen { background: transparent; }

    .header-controls {
        display: flex; 
        align-items: center; 
        gap: 2rem; 
        margin-bottom: 24px; 
        background: var(--md-sys-color-surface-container-low); 
        padding: 24px; 
        border-radius: var(--md-sys-shape-corner-medium); 
        box-shadow: 0 1px 3px 0 rgba(0,0,0,0.12), 0 1px 2px 0 rgba(0,0,0,0.24); 
    }
    h1 { font: var(--md-sys-typescale-headline-medium); color: var(--md-sys-color-on-surface); margin: 0; }
    
    .savings-input { display: flex; flex-direction: column; gap: 8px; }
    .savings-input label { font: var(--md-sys-typescale-label-medium); color: var(--md-sys-color-on-surface-variant); text-transform: uppercase; letter-spacing: 0.05em; }
    .savings-input input { 
        font: var(--md-sys-typescale-headline-small); 
        padding: 8px 0;
        border: none;
        border-bottom: 1px solid var(--md-sys-color-outline); 
        border-radius: 4px 4px 0 0; 
        color: var(--md-sys-color-on-surface); 
        width: 140px; 
        background: transparent;
        transition: border-color 0.2s, background-color 0.2s;
    }
    .savings-input input:focus { border-bottom: 2px solid var(--md-sys-color-primary); outline: none; background-color: var(--md-sys-color-surface-container-highest); }
    
    select option {
        background-color: var(--md-sys-color-surface);
        color: var(--md-sys-color-on-surface);
    }

    .unassigned-badge { padding: 8px 16px; border-radius: 20px; font: var(--md-sys-typescale-label-large); display: inline-flex; align-items: center; }
    .unassigned-badge.positive { background: #dcfce7; color: #14532d; }
    .unassigned-badge.negative { background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); }

    /* Buttons */
    button {
        height: 40px;
        padding: 0 24px;
        border-radius: 20px;
        border: none;
        font: var(--md-sys-typescale-label-large);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background-image 0.2s, box-shadow 0.2s;
    }
    .btn-primary {
        background-color: var(--md-sys-color-primary);
        color: var(--md-sys-color-on-primary);
        box-shadow: 0 1px 2px rgba(0,0,0,0.12);
    }
    .btn-primary:hover {
        box-shadow: 0 1px 3px 1px rgba(0,0,0,0.15);
        background-image: linear-gradient(rgba(255,255,255,0.08), rgba(255,255,255,0.08));
    }
    .btn-secondary {
        background-color: var(--md-sys-color-surface-container-high);
        color: var(--md-sys-color-on-surface);
        box-shadow: 0 1px 2px rgba(0,0,0,0.12);
    }
    .btn-secondary:hover {
        box-shadow: 0 1px 3px 1px rgba(0,0,0,0.15);
        background-image: linear-gradient(rgba(0,0,0,0.05), rgba(0,0,0,0.05));
    }
    .btn-secondary:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }
    .btn-warning {
        background-color: var(--md-sys-color-error-container);
        color: var(--md-sys-color-on-error-container);
        box-shadow: 0 1px 2px rgba(0,0,0,0.12);
    }
    .btn-warning:hover {
        box-shadow: 0 1px 3px 1px rgba(0,0,0,0.15);
        background-image: linear-gradient(rgba(0,0,0,0.08), rgba(0,0,0,0.08));
    }
    .btn-danger {
        background-color: var(--md-sys-color-error);
        color: var(--md-sys-color-on-error);
        width: 32px; height: 32px; padding: 0;
    }

    /* Distribute Menu */
    .distribute-menu {
        position: absolute;
        top: 100%;
        right: 0;
        margin-top: 4px;
        background: var(--md-sys-color-surface);
        border: 1px solid var(--md-sys-color-outline);
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 100;
        min-width: 320px;
    }
    .distribute-menu .menu-item {
        padding: 12px 16px;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 4px;
        border-bottom: 1px solid var(--md-sys-color-outline-variant);
    }
    .distribute-menu .menu-item:last-child {
        border-bottom: none;
    }
    .distribute-menu .menu-item:hover {
        background: var(--md-sys-color-surface-container-highest);
    }
    .distribute-menu .menu-item strong {
        color: var(--md-sys-color-on-surface);
        font: var(--md-sys-typescale-label-large);
    }
    .distribute-menu .menu-item span {
        font-size: 0.75rem;
        color: var(--md-sys-color-on-surface-variant);
        font: var(--md-sys-typescale-body-small);
    }


    /* Tables */
    .table-container { 
        overflow-x: auto; -webkit-overflow-scrolling: touch; 
        border-radius: var(--md-sys-shape-corner-large); 
        border: 1px solid var(--md-sys-color-outline-variant);
        margin-bottom: 2rem;
        background: var(--md-sys-color-surface);
    }
    table { width: 100%; min-width: 800px; border-collapse: separate; border-spacing: 0; background: var(--md-sys-color-surface); }
    th, td { padding: 12px 16px; text-align: left; border-bottom: 1px solid var(--md-sys-color-outline-variant); vertical-align: middle; color: var(--md-sys-color-on-surface); }
    th { background: var(--md-sys-color-surface-container); font: var(--md-sys-typescale-title-small); color: var(--md-sys-color-on-surface-variant); text-transform: none; letter-spacing: 0.1px; }
    td { font: var(--md-sys-typescale-body-medium); }
    tr:last-child td { border-bottom: none; }
    tr:hover { background-color: var(--md-sys-color-surface-container-highest); }
    
    .progress-bar { height: 8px; background: var(--md-sys-color-surface-variant); border-radius: 4px; overflow: hidden; width: 100px; display: inline-block; vertical-align: middle; margin-right: 0.5rem; }
    .progress-fill { height: 100%; background: var(--md-sys-color-primary); }
    .status-ok { color: #166534; font: var(--md-sys-typescale-label-medium); }
    .status-behind { color: var(--md-sys-color-error); font: var(--md-sys-typescale-label-medium); }
    .category-tag { display: inline-block; padding: 4px 12px; border-radius: 8px; font: var(--md-sys-typescale-label-small); background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container); }
    
    .col-date { white-space: nowrap; }

    td.editable { cursor: pointer; position: relative; }
    td.editable:hover { background-color: var(--md-sys-color-surface-container-highest); }
    td.editable input, td.editable select { width: 100%; height: 100%; box-sizing: border-box; padding: 4px; font: inherit; border: none; background: transparent; }
    td.editable input:focus, td.editable select:focus { outline: none; border-bottom: 2px solid var(--md-sys-color-primary); }
    
    /* New Line specific styles */
    tr.new-line { background-color: var(--md-sys-color-surface-container-high); }
    tr.new-line input, tr.new-line select { 
        width: 100%; 
        padding: 8px 12px; 
        border: 1px solid var(--md-sys-color-outline); 
        border-radius: 4px; 
        background: var(--md-sys-color-surface);
        color: var(--md-sys-color-on-surface);
        font: var(--md-sys-typescale-body-medium);
    }
    .totals-row { 
        background-color: var(--md-sys-color-surface-container-highest); 
    }
    .totals-row td { 
        border-top: 2px solid var(--md-sys-color-outline);
        color: var(--md-sys-color-primary);
        font: var(--md-sys-typescale-title-small);
    }

    /* Filter Styles */
    .card {
        background: var(--md-sys-color-surface-container-low);
        border-radius: var(--md-sys-shape-corner-medium);
        box-shadow: 0 1px 3px 0 rgba(0,0,0,0.12), 0 1px 2px 0 rgba(0,0,0,0.24);
    }
    
    .filter-controls {
        margin-bottom: 1rem;
        background: var(--md-sys-color-surface-container);
        padding: 16px;
        border-radius: var(--md-sys-shape-corner-medium);
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .filter-row {
        display: flex;
        gap: 12px;
        align-items: center;
        flex-wrap: wrap;
    }
    .filter-row select, .filter-row input {
        height: 36px;
        padding: 0 12px;
        border: 1px solid var(--md-sys-color-outline);
        border-radius: 4px;
        background: var(--md-sys-color-surface);
        color: var(--md-sys-color-on-surface);
    }
    .chip-container {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
    }
    .chip {
        display: inline-flex;
        align-items: center;
        background: var(--md-sys-color-secondary-container);
        color: var(--md-sys-color-on-secondary-container);
        padding: 4px 12px;
        border-radius: 16px;
        font: var(--md-sys-typescale-label-medium);
        gap: 8px;
    }
    .chip button {
        background: none;
        border: none;
        color: inherit;
        cursor: pointer;
        padding: 0;
        font-size: 16px;
        width: auto;
        height: auto;
        display: flex;
    }
    .chip button:hover {
        opacity: 0.7;
        box-shadow: none;
        background: none;
    }

    @media (max-width: 768px) {
        .header-controls {
            flex-direction: column;
            align-items: stretch;
            gap: 16px;
            padding: 16px;
        }
        .table-container {
            border-top-right-radius: 0;
            border-bottom-right-radius: 0;
            border-right: none;
            margin-right: -1rem;
        }
    }

    /* ---------- mobile ---------- */

    /* The screen owns the full column height so the New goal button can pin */
    .g-screen {
      display: flex;
      flex-direction: column;
      min-height: calc(100dvh - 64px - env(safe-area-inset-bottom, 0px));
    }

    .g-tiles {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    /* A tile that is also a tap target: strip the button chrome, keep the tile.
       Explicit column flow - a <button> centres its children otherwise, which
       would put the label beside the figure instead of above it. */
    .g-tile-btn {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      justify-content: center;
      border: none;
      width: 100%;
      text-align: left;
      font: inherit;
      color: inherit;
      cursor: pointer;
    }
    .g-tile-btn:active { background: var(--md-sys-color-surface-container-high); }
    .g-tile-btn .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .g-sources, .g-follow span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
    }
    .g-follow { max-width: 220px; }

    .g-cards {
      display: flex;
      flex-direction: column;
      gap: 12px;
      /* grow into the spare space but never shrink the cards */
      flex: 1 0 auto;
    }

    .g-card {
      background: var(--md-sys-color-surface-container);
      border-radius: 16px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      /* buttons default to align-items: center, which would collapse the
         progress track and stop the rows from spreading */
      align-items: stretch;
      flex-shrink: 0;
      gap: 10px;
      border: none;
      width: 100%;
      box-sizing: border-box;
      text-align: left;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .g-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .g-card-name {
      font: 500 16px/24px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .g-card-amounts {
      display: flex;
      align-items: baseline;
      gap: 8px;
      flex-wrap: wrap;
    }
    .g-card-saved { font: 500 22px/28px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .g-card-of {
      font: 400 14px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .g-card-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font: 400 13px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }

    .g-hero { display: flex; flex-direction: column; gap: 10px; padding: 4px 0 16px; }
    .g-hero-badges { display: flex; align-items: center; gap: 8px; }
    .g-hero-amounts { display: flex; align-items: baseline; gap: 8px; }
    .g-hero-figure { font: 400 40px/48px 'Roboto', sans-serif; }
    .g-hero-of { font: 400 16px/24px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .g-hero-captions {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font: 400 13px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }

    .g-def {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 56px;
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
    }
    .g-def-label { font: 400 15px/22px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .g-def-value { font: 500 15px/22px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }

    .g-hint {
      display: flex;
      align-items: center;
      gap: 12px;
      background: var(--md-sys-color-surface-container);
      border-radius: 16px;
      padding: 14px 16px;
      margin-top: 16px;
      font: 400 14px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .g-hint .m-icon { color: var(--md-sys-color-primary); }

    .g-follows {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      margin-top: 14px;
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .g-follows > span:nth-child(2) { flex: 1 1 240px; min-width: 0; text-wrap: pretty; }
    .g-follows-acts { display: flex; flex-wrap: wrap; gap: 4px 16px; }
    .g-follows a { text-decoration: none; }
    .g-form .g-follows { margin-top: 0; flex-wrap: nowrap; }
    .g-form .g-follows > span:nth-child(2) { flex: 1; }
    input:disabled { opacity: 0.6; cursor: not-allowed; }
    [hidden] { display: none !important; }

    .g-form { display: flex; flex-direction: column; gap: 16px; padding: 8px 0 0; }
    .g-form-row { display: flex; gap: 12px; }
    .g-form-row > * { flex: 1; min-width: 0; }
    .g-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
    }
    .g-toggle-label { font: var(--md-sys-typescale-body-large); color: var(--md-sys-color-on-surface); }
    .g-toggle-caption {
      font: 400 13px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .g-prefix-field {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 56px;
      padding: 0 14px;
      border-radius: 12px;
      border: 1px solid var(--md-sys-color-outline);
      box-sizing: border-box;
    }
    .g-prefix-field:focus-within { border-color: var(--md-sys-color-primary); }
    .g-prefix-field span { color: var(--md-sys-color-on-surface-variant); }
    .g-prefix-field input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--md-sys-color-on-surface);
      font: 500 20px/28px 'Roboto', sans-serif;
    }
    .g-prefix-field input:focus { outline: none; }
    /* ---------- desktop ---------- */

    .dg-anchor { position: relative; display: flex; flex-shrink: 0; }
    .dg-pop {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      z-index: 20;
      min-width: 220px;
      padding: 8px;
      background: var(--md-sys-color-surface-container-lowest);
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 12px;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.2);
      box-sizing: border-box;
    }
    .dg-pop.wide { min-width: 320px; }
    .dg-pop-list { max-height: 260px; overflow-y: auto; }
    .dg-pop-row {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 36px;
      padding: 0 10px;
      border-radius: 8px;
      box-sizing: border-box;
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      cursor: pointer;
    }
    .dg-pop-row:hover { background: var(--md-sys-color-surface-container); }
    .dg-pop-row.selected {
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }

    .dg-sort {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 4px 0 12px;
      border-radius: 18px;
      background: var(--md-sys-color-surface-container);
      box-sizing: border-box;
    }
    .dg-sort-label {
      font: 400 13px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      white-space: nowrap;
    }
    .dg-sort-value {
      display: flex;
      align-items: center;
      gap: 2px;
      height: 28px;
      padding: 0 8px 0 10px;
      border-radius: 14px;
      background: var(--md-sys-color-surface-container-lowest);
      color: var(--md-sys-color-on-surface);
      font: 500 13px/16px 'Roboto', sans-serif;
      white-space: nowrap;
      cursor: pointer;
    }
    .dg-sort-value .m-icon { color: var(--md-sys-color-on-surface-variant); }

    /* Goal cards */
    .dg-card {
      background: var(--md-sys-color-surface-container-lowest);
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 16px;
      overflow: hidden;
    }
    /* A card that is behind the line carries it in its border too */
    .dg-card.behind { border-color: var(--pf-error-border); }
    .g-forecast {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      text-align: start;
    }
    .g-forecast .m-icon { margin-top: 1px; }
    .g-forecast.missed { color: var(--pf-status-behind-text); }
    .dg-row {
      display: grid;
      /* minmax(0, ...) on the meta columns, or they starve column one */
      grid-template-columns: minmax(0, 1fr) minmax(0, 200px) minmax(0, 150px) minmax(0, 132px) 28px;
      align-items: center;
      gap: 12px;
      padding: 6px 14px;
      cursor: pointer;
      background: none;
      width: 100%;
      box-sizing: border-box;
      text-align: left;
      font: inherit;
      color: inherit;
    }
    .dg-row:hover { background: var(--md-sys-color-surface); }
    .dg-title-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      row-gap: 6px;
      min-width: 0;
    }
    .dg-name {
      flex: 1 1 auto;
      min-width: 0;
      font: 500 14px/19px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dg-saved {
      font: 500 15px/20px 'Roboto Mono', ui-monospace, monospace;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
    }
    .dg-monthly {
      font: 500 13px/18px 'Roboto Mono', ui-monospace, monospace;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
    }
    .dg-date {
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
    }
    /* Card-scoped text trims (Option A). Kept under .dg-card so the shared
       .d-tag / .d-panel-caption / .d-micro classes stay full-size elsewhere. */
    .dg-card .d-tag { height: 21px; padding: 0 8px; font-size: 11px; }
    .dg-card .d-panel-caption { font: 400 11px/15px 'Roboto', sans-serif; }
    .dg-card .d-micro { font-size: 10px; }

    .dg-expand {
      padding: 16px;
      border-top: 1px solid var(--md-sys-color-outline-variant);
      background: var(--md-sys-color-surface-container-low);
    }
    .dg-errors {
      margin-top: 12px;
      font: 400 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-error);
    }
    .dg-contribute { display: flex; align-items: center; gap: 8px; }

    /* Distribute modes as radio cards */
    .dg-mode {
      display: flex;
      gap: 10px;
      width: 100%;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid var(--md-sys-color-outline-variant);
      background: var(--md-sys-color-surface-container-lowest);
      box-sizing: border-box;
      text-align: left;
      cursor: pointer;
      color: var(--md-sys-color-on-surface);
    }
    .dg-mode .m-icon { color: var(--md-sys-color-outline); margin-top: 1px; }
    .dg-mode.selected {
      border-color: var(--md-sys-color-primary);
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    .dg-mode.selected .m-icon { color: var(--md-sys-color-primary); }
    .dg-mode-title {
      display: block;
      font: 500 13px/18px 'Roboto', sans-serif;
      color: inherit;
    }
    .dg-mode-desc {
      display: block;
      font: 400 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      text-wrap: pretty;
    }
    .dg-mode.selected .dg-mode-desc { color: inherit; opacity: 0.8; }

    .dg-evergreen {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-top: 14px;
      cursor: pointer;
    }
  `, mobileUI, desktopUI];


  private get onList() { return !this.detailGoalId && !this.showGoalForm; }

  /** Where the list was scrolled to, while a goal or the form covers it. */
  private listScroll = 0;
  private wasOnList = true;

  protected willUpdate() {
    if (this.isMobile && this.wasOnList && !this.onList) this.listScroll = this.parentElement?.scrollTop ?? 0;
  }

  /** On the phone a goal and the form are screens of their own: they open at the top. */
  protected updated(changed: Map<PropertyKey, unknown>) {
    const pane = this.parentElement;
    if (this.isMobile && pane && (changed.has('detailGoalId') || changed.has('showGoalForm'))) {
      pane.scrollTop = this.onList ? this.listScroll : 0;
    }
    this.wasOnList = this.onList;
  }

  async firstUpdated() {
    // Older versions also kept the pot in the browser, where every profile
    // using it would pick it up.
    localStorage.removeItem('priperfin_total_savings');

    const storedCurrency = localStorage.getItem('priperfin_currency');
    if (storedCurrency) this.currency = storedCurrency;

    const savedFilters = localStorage.getItem('priperfin_goals_filters');
    if (savedFilters) {
        try {
            this.filters = JSON.parse(savedFilters);
        } catch (e) {
            console.error('Failed to parse filters', e);
        }
    }

    await this.loadData();
  }

  connectedCallback() {
    super.connectedCallback();
    i18n.addEventListener('lang-change', () => this.requestUpdate());
    document.addEventListener('click', this.handleOutsideClick);
    this.unwatchViewport = watchMobileViewport(this);
    this.unwatchWidth = watchViewportWidth(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', () => this.requestUpdate());
    document.removeEventListener('click', this.handleOutsideClick);
    this.unwatchViewport?.();
    this.unwatchWidth?.();
    if (this.snackTimer) window.clearTimeout(this.snackTimer);
  }

  /** Inline snackbar above the nav; replaces alert() on the mobile path. */
  private notify(message: string, action?: { label: string; run: () => void }) {
    if (!this.isMobile) {
      // Desktop: the app-level <app-toast> shows it; no blocking alert().
      window.dispatchEvent(new CustomEvent(NOTIFY_EVENT, { detail: { message, action } }));
      return;
    }
    if (this.snackTimer) window.clearTimeout(this.snackTimer);
    this.snack = action
      ? { message, actionLabel: action.label, onAction: () => { this.snack = null; action.run(); } }
      : { message };
    this.snackTimer = window.setTimeout(() => { this.snack = null; }, 4000);
  }

  handleOutsideClick = () => {
    if (this.showDistributeMenu) {
      this.showDistributeMenu = null;
    }
  };

  async loadData() {
    this.loading = true;
    try {
      const [goals, paid, allCats, pot] = await Promise.all([
        goalsApi.list(),
        goalsApi.paid(),
        api.get('/categories'),
        savingsApi.get(),
      ]);
      this.paid = paid;
      this.pot = pot;
      this.totalSavings = pot.total;
      this.goals = (Array.isArray(goals) ? goals : []) as any[];
      this.categories = allCats.filter((c: any) => c.type === 'GOAL');
      this.calculateUnassigned();
      void this.loadPace();
    } catch (e) {
      console.error('loadData error:', e);
    } finally {
      this.loading = false;
    }
  }

  /** On its own: the goals are there without it, and it is only advice. */
  private async loadPace() {
    if (!this.followed) {
      this.pace = null;
      return;
    }
    const { pot } = this;
    try {
      const pace = await savingsApi.pace();
      if (pot === this.pot) this.pace = pace;
    } catch (e) {
      console.error('[Goals] pace failed', e);
      if (pot === this.pot) this.pace = null;
    }
  }

  /** When a goal is full at that pace, as a line under it. */
  private renderForecast(goal: any) {
    const found = this.pace?.goals.find((g) => g.goalId === goal.id);
    if (!found) return nothing;
    return html`
      <div class="g-forecast ${found.missed ? 'missed' : ''}">
        ${icon(found.missed ? 'warning' : found.ready ? 'check_circle' : 'schedule', 16)}<span>${forecastText(found)}</span>
      </div>
    `;
  }

  getMonthlySaving(g: any) {
    if (g.settled) return 0;
    const targetAmount = Number(g.targetAmount || 0);
    const savedAmount = Number(g.savedAmount || 0);
    if (targetAmount <= savedAmount) return 0;

    const evergreenMonths = this.getEvergreenTargetMonths(g);
    
    if (g.isEvergreen && evergreenMonths) {
      // For evergreen goals, use targetMonths
      return (targetAmount - savedAmount) / evergreenMonths;
    } else if (g.targetDate) {
      // For timed goals, use complete months only
      const now = new Date();
      const target = new Date(g.targetDate);
      if (target <= now) return targetAmount - savedAmount;
      const fullMonthsRemaining = this.getRemainingFullMonths(now, target);
      return (targetAmount - savedAmount) / Math.max(1, fullMonthsRemaining);
    }
    
    return 0;
  }

  private getEvergreenTargetMonths(goal: any): number {
    const parsed = Number(goal?.targetMonths);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.floor(parsed);
    }
    return 12;
  }

  private getRemainingFullMonths(fromDate: Date, toDate: Date): number {
    if (toDate.getTime() <= fromDate.getTime()) {
      return 0;
    }

    let months =
      (toDate.getFullYear() - fromDate.getFullYear()) * 12 +
      (toDate.getMonth() - fromDate.getMonth());

    if (toDate.getDate() <= fromDate.getDate()) {
      months -= 1;
    }

    return Math.max(0, months);
  }

  calculateUnassigned() {
    const allocated = this.goals.reduce((sum, goal) => sum + Number(goal.savedAmount), 0);
    this.unassigned = this.totalSavings - allocated;
  }

  async handleTotalSavingsChange(e: Event) {
    const val = parseFloat((e.target as HTMLInputElement).value) || 0;
    await this.setTotalSavings(val);
  }

  /** Single write path for the savings pot, shared by both layouts. */
  private async setTotalSavings(val: number) {
    this.totalSavings = val;
    this.calculateUnassigned();

    try {
      await api.post(`/settings/${this.totalSavingsSettingKey}`, {
        value: val.toString(),
      });
    } catch (err) {
      console.error('Failed to persist total savings setting', err);
    }
  }

  private get followed() {
    return this.pot?.source === 'followed';
  }

  /** Nothing to follow without an account or investment. */
  private get canFollow() {
    return !!this.pot?.options.length;
  }

  private renderSources() {
    return html`
      <savings-sources
        .pot="${this.choosingSources ? this.pot : null}"
        @close="${() => { this.choosingSources = false; }}"
        @saved="${() => { this.choosingSources = false; void this.loadData(); }}">
      </savings-sources>
    `;
  }

  private openTotalSavingsSheet() {
    if (this.followed) {
      this.choosingSources = true;
      return;
    }
    this.totalSavingsDraft = this.totalSavings ? String(this.totalSavings) : '';
    this.showTotalSavingsSheet = true;
  }

  private async saveTotalSavings(val: number) {
    this.showTotalSavingsSheet = false;
    await this.setTotalSavings(val);
  }

  // --- Inline Editing Logic ---

  private formatDateForInput(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') {
      const isoDateMatch = value.match(/^(\d{4}-\d{2}-\d{2})/);
      if (isoDateMatch) return isoDateMatch[1];
    }

    const parsed = new Date(value as string);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toISOString().split('T')[0];
  }

  private validateNewGoal(): Record<string, string> {
    const goal = this.newGoal;
    const errors: Record<string, string> = {};

    if (!goal.name) errors.name = i18n.t('goals.errors.name_required');
    if (!goal.targetAmount) errors.targetAmount = i18n.t('goals.errors.target_amount_required');

    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (goal.startDate && !isoDate.test(goal.startDate)) {
      errors.startDate = i18n.t('goals.errors.start_date_format');
    }

    if (goal.isEvergreen) {
      if (!goal.targetMonths || goal.targetMonths <= 0) {
        errors.targetMonths = i18n.t('goals.errors.target_months_required');
      }
    } else if (goal.targetDate && !isoDate.test(goal.targetDate)) {
      errors.targetDate = i18n.t('goals.errors.target_date_format');
    } else if (!goal.targetDate) {
      errors.targetDate = i18n.t('goals.errors.target_date_required');
    } else if (new Date(goal.targetDate) < new Date(goal.startDate)) {
      errors.targetDate = i18n.t('goals.errors.target_before_start');
    }

    return errors;
  }

  async createGoal() {
    // duplicateOf only titles the form; it is not part of the goal
    const { duplicateOf: _duplicateOf, ...payload }: any = { ...this.newGoal };

    const errors = this.validateNewGoal();
    if (Object.keys(errors).length > 0) {
      // Both layouts show the messages under the fields now
      this.formErrors = errors;
      return;
    }
    this.formErrors = {};

    if (payload.isEvergreen) {
      payload.targetDate = null; // Evergreen goals track months, not a date
    } else {
      payload.targetMonths = null;
    }

    // Sanitization
    if (!payload.categoryId) payload.categoryId = null;
    if (isNaN(payload.targetAmount)) payload.targetAmount = 0;
    if (isNaN(payload.savedAmount)) payload.savedAmount = 0;

    try {
      await api.post('/savings-goals', payload);
      // Reset form
      this.newGoal = { name: '', targetAmount: 0, startDate: new Date().toISOString().split('T')[0], targetDate: '', savedAmount: 0, categoryId: '', isEvergreen: false, targetMonths: 12 };
      this.showGoalForm = false;
      // A duplicate made from a goal's detail screen lands back on the list
      this.detailGoalId = null;
      await this.loadData();
    } catch (e: any) {
      console.error('Failed to create goal', e);
      this.notify(i18n.t('goals.errors.create_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  async deleteGoal(id: string) {
    // Mobile confirms in a sheet instead of a native dialog
    if (this.isMobile) {
      this.goalToDelete = id;
      return;
    }
    if (!confirm(i18n.t('common.confirm_delete'))) return;
    await this.performDeleteGoal(id);
  }

  private async performDeleteGoal(id: string) {
    try {
      await api.delete(`/savings-goals/${id}`);
      this.goalToDelete = null;
      if (this.detailGoalId === id) this.detailGoalId = null;
      await this.loadData();
    } catch (e: any) {
      this.notify(i18n.t('goals.errors.delete_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  getCategoryName(id: string) {
    const cat = this.categories.find(c => c.id === id);
    return cat ? cat.name : '';
  }

  // --- Distribution Helper Methods ---

  getEffectiveTargetDate(goal: any): Date {
    const evergreenMonths = this.getEvergreenTargetMonths(goal);
    if (goal.isEvergreen && evergreenMonths) {
      const parsedStart = goal.startDate ? new Date(goal.startDate) : new Date();
      const start = Number.isNaN(parsedStart.getTime()) ? new Date() : parsedStart;
      start.setMonth(start.getMonth() + evergreenMonths);
      return start;
    }
    if (!goal.targetDate) return new Date('9999-12-31');
    const parsedTarget = new Date(goal.targetDate);
    return Number.isNaN(parsedTarget.getTime())
      ? new Date('9999-12-31')
      : parsedTarget;
  }

  getEffectiveShouldHaveSaved(goal: any): number {
    if (goal.settled) return 0;
    const targetAmount = Number(goal.targetAmount || 0);
    if (targetAmount <= 0) return 0;

    // For evergreen goals, calculate based on elapsed time vs targetMonths
    const evergreenMonths = this.getEvergreenTargetMonths(goal);
    if (goal.isEvergreen && evergreenMonths) {
      const parsedStart = goal.startDate ? new Date(goal.startDate) : new Date();
      const start = Number.isNaN(parsedStart.getTime()) ? new Date() : parsedStart;
      const now = new Date();

      const monthDelta =
        (now.getFullYear() - start.getFullYear()) * 12 +
        (now.getMonth() - start.getMonth());
      const hasReachedDayInMonth = now.getDate() >= start.getDate();
      const rawElapsedMonths = monthDelta + (hasReachedDayInMonth ? 1 : 0);
      const hasStarted = now.getTime() >= start.getTime();
      const elapsedMonths = hasStarted ? Math.max(1, rawElapsedMonths) : 0;
      const progress = Math.min(1, Math.max(0, elapsedMonths / evergreenMonths));

      return Number((targetAmount * progress).toFixed(2));
    }

    if (goal.targetDate) {
      const now = new Date();
      const parsedTarget = new Date(goal.targetDate);
      if (Number.isNaN(parsedTarget.getTime())) return 0;

      if (now.getTime() >= parsedTarget.getTime()) {
        return targetAmount;
      }

      const parsedStart = goal.startDate ? new Date(goal.startDate) : now;
      const start = Number.isNaN(parsedStart.getTime()) ? now : parsedStart;
      const totalMonths = this.getRemainingFullMonths(start, parsedTarget);

      if (totalMonths <= 0) {
        return targetAmount;
      }

      const remainingMonths = this.getRemainingFullMonths(now, parsedTarget);
      const elapsedMonths = Math.min(
        totalMonths,
        Math.max(0, totalMonths - remainingMonths),
      );
      const progress = elapsedMonths / totalMonths;

      return Number((targetAmount * progress).toFixed(2));
    }
    
    return 0;
  }

  getDistributableGoals(): any[] {
    return this.goals.filter(g => {
      const target = Number(g.targetAmount || 0);
      const saved = Number(g.savedAmount || 0);
      return target > saved && !g.settled; // Not completed
    });
  }

  // --- Distribution Methods ---

  async distributeByDate(availableFunds: number, resetFirst: boolean) {
    // If resetting, we need to reset ALL goals first, then distribute to distributable ones
    let updates: { id: string; savedAmount: number }[] = [];
    
    if (resetFirst) {
      // Reset all goals to 0, but not what a paid one is still asked about
      updates = this.goals.filter(g => !g.settled).map(g => ({ id: g.id, savedAmount: 0 }));
      // Apply resets first
      for (const { id, savedAmount } of updates) {
        await api.patch(`/savings-goals/${id}`, { savedAmount });
      }
      // Reload data to get fresh state
      await this.loadData();
      updates = [];
    }
    
    const goals = this.getDistributableGoals()
      .sort((a, b) => this.getEffectiveTargetDate(a).getTime() - this.getEffectiveTargetDate(b).getTime());
    
    let remaining = availableFunds;
    let totalAllocated = 0;
    
    for (let i = 0; i < goals.length; i++) {
      const goal = goals[i];
      const isLast = i === goals.length - 1;
      
      if (remaining <= 0) break;
      
      const currentSaved = Number(goal.savedAmount || 0);
      const target = Number(goal.targetAmount);
      const needed = target - currentSaved;
      
      if (needed > 0) {
        let toAdd: number;
        if (isLast) {
          // Last goal gets remaining funds, but never above needed
          toAdd = Math.min(
            needed,
            Math.round((availableFunds - totalAllocated) * 100) / 100,
          );
        } else {
          toAdd = Math.min(remaining, needed);
          toAdd = Math.round(toAdd * 100) / 100; // Round to 2 decimals
        }
        
        const newAmount = Math.round((currentSaved + toAdd) * 100) / 100;
        updates.push({ id: goal.id, savedAmount: newAmount });
        remaining -= toAdd;
        totalAllocated += toAdd;
      }
    }
    
    await this.applyDistribution(updates);
  }

  async distributeToOnTrackByDate(availableFunds: number, resetFirst: boolean) {
    // If resetting, we need to reset ALL goals first, then distribute to distributable ones
    let updates: { id: string; savedAmount: number }[] = [];
    
    if (resetFirst) {
      // Reset all goals to 0, but not what a paid one is still asked about
      updates = this.goals.filter(g => !g.settled).map(g => ({ id: g.id, savedAmount: 0 }));
      // Apply resets first
      for (const { id, savedAmount } of updates) {
        await api.patch(`/savings-goals/${id}`, { savedAmount });
      }
      // Reload data to get fresh state
      await this.loadData();
      updates = [];
    }
    
    const goals = this.getDistributableGoals()
      .sort((a, b) => this.getEffectiveTargetDate(a).getTime() - this.getEffectiveTargetDate(b).getTime());
    
    let remaining = availableFunds;
    let totalAllocated = 0;
    
    for (let i = 0; i < goals.length; i++) {
      const goal = goals[i];
      const isLast = i === goals.length - 1;
      
      if (remaining <= 0) break;
      
      const currentSaved = Number(goal.savedAmount || 0);
      const shouldHave = this.getEffectiveShouldHaveSaved(goal);
      const needed = Math.max(0, shouldHave - currentSaved);
      
      if (needed > 0) {
        let toAdd: number;
        if (isLast) {
          // Last goal gets remaining funds, but never above needed
          toAdd = Math.min(
            needed,
            Math.round((availableFunds - totalAllocated) * 100) / 100,
          );
        } else {
          toAdd = Math.min(remaining, needed);
          toAdd = Math.round(toAdd * 100) / 100; // Round to 2 decimals
        }
        
        const newAmount = Math.round((currentSaved + toAdd) * 100) / 100;
        updates.push({ id: goal.id, savedAmount: newAmount });
        remaining -= toAdd;
        totalAllocated += toAdd;
      }
    }
    
    await this.applyDistribution(updates);
  }

  async distributeProportional(availableFunds: number, resetFirst: boolean) {
    // If resetting, we need to reset ALL goals first, then distribute to distributable ones
    let updates: { id: string; savedAmount: number }[] = [];
    
    if (resetFirst) {
      // Reset all goals to 0, but not what a paid one is still asked about
      updates = this.goals.filter(g => !g.settled).map(g => ({ id: g.id, savedAmount: 0 }));
      // Apply resets first
      for (const { id, savedAmount } of updates) {
        await api.patch(`/savings-goals/${id}`, { savedAmount });
      }
      // Reload data to get fresh state
      await this.loadData();
      updates = [];
    }
    
    const goals = this.getDistributableGoals();
    
    // Calculate total shortfall
    const shortfalls = goals.map(goal => {
      const currentSaved = Number(goal.savedAmount || 0);
      const shouldHave = this.getEffectiveShouldHaveSaved(goal);
      return {
        goal,
        currentSaved,
        shortfall: Math.max(0, shouldHave - currentSaved)
      };
    }).filter(s => s.shortfall > 0);
    
    const totalShortfall = shortfalls.reduce((sum, s) => sum + s.shortfall, 0);
    
    if (totalShortfall === 0) {
      this.notify(i18n.t('goals.distribute.no_goals'));
      this.showDistributeMenu = null;
      return;
    }
    
    let totalAllocated = 0;
    
    // Allocate proportionally, keeping track of remaining funds
    for (let i = 0; i < shortfalls.length; i++) {
      const { goal, currentSaved, shortfall } = shortfalls[i];
      const isLast = i === shortfalls.length - 1;

      let allocation: number;
      if (isLast) {
        // Last goal gets remaining funds, but never above its shortfall
        allocation = Math.min(
          shortfall,
          Math.round((availableFunds - totalAllocated) * 100) / 100,
        );
      } else {
        const proportion = shortfall / totalShortfall;
        allocation = availableFunds * proportion;
        allocation = Math.min(shortfall, Math.round(allocation * 100) / 100); // Round and cap
      }
      
      const newAmount = Math.round((currentSaved + allocation) * 100) / 100;
      updates.push({ id: goal.id, savedAmount: newAmount });
      totalAllocated += allocation;
    }
    
    await this.applyDistribution(updates);
  }

  async applyDistribution(updates: { id: string; savedAmount: number }[]) {
    try {
      for (const { id, savedAmount } of updates) {
        await api.patch(`/savings-goals/${id}`, { savedAmount });
      }
      await this.loadData();
      this.showDistributeMenu = null;
      this.notify(i18n.t('goals.distribute.success'));
    } catch (e) {
      console.error('Distribution failed:', e);
      this.notify(i18n.t('goals.errors.distribute_failed'));
    }
  }

  handleDistribute(mode: 'byDate' | 'toOnTrack' | 'proportional') {
    const isRedistributeAll = this.showDistributeMenu === 'all';
    
    if (isRedistributeAll) {
      const confirmed = confirm(i18n.t('goals.distribute.confirm_redistribute'));
      if (!confirmed) {
        this.showDistributeMenu = null;
        return;
      }
    }
    
    const kept = this.goals.reduce((sum, g) => sum + (g.settled ? Number(g.savedAmount || 0) : 0), 0);
    const availableFunds = isRedistributeAll ? this.totalSavings - kept : this.unassigned;
    
    if (availableFunds <= 0 && !isRedistributeAll) {
      this.notify(i18n.t('goals.distribute.no_unassigned'));
      this.showDistributeMenu = null;
      return;
    }
    
    if (this.getDistributableGoals().length === 0) {
      this.notify(i18n.t('goals.distribute.no_goals'));
      this.showDistributeMenu = null;
      return;
    }
    
    switch (mode) {
      case 'byDate':
        this.distributeByDate(availableFunds, isRedistributeAll);
        break;
      case 'toOnTrack':
        this.distributeToOnTrackByDate(availableFunds, isRedistributeAll);
        break;
      case 'proportional':
        this.distributeProportional(availableFunds, isRedistributeAll);
        break;
    }
  }

  // ------------------------------------------------------------------
  // Mobile layout
  // ------------------------------------------------------------------

  private get symbol() {
    return currencySymbol(this.currency);
  }

  private money(value: number, decimals = 0): string {
    return `${this.symbol}${Math.abs(value).toLocaleString(i18n.getLocale(), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  }

  /**
   * On-track / behind / evergreen / completed, derived from savedAmount versus
   * getEffectiveShouldHaveSaved() — the same rule the desktop table uses.
   */
  private goalStatus(goal: any): {
    kind: 'ok' | 'behind' | 'evergreen' | 'completed';
    label: string;
    fill: string;
    percent: number;
    shouldHavePercent: number;
  } {
    const target = Number(goal.targetAmount || 0);
    const saved = Number(goal.savedAmount || 0);
    const percent = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
    const shouldHave = this.getEffectiveShouldHaveSaved(goal);
    const shouldHavePercent = target > 0 ? Math.min(100, (shouldHave / target) * 100) : 0;
    const diff = saved - shouldHave;

    if (percent >= 100 || goal.settled) {
      return {
        kind: 'completed',
        label: i18n.t(goal.settled ? 'goal_payments.settled' : 'mobile.completed'),
        fill: 'var(--md-sys-color-primary)',
        percent,
        shouldHavePercent,
      };
    }
    if (goal.isEvergreen) {
      return {
        kind: 'evergreen',
        label: `∞ ${i18n.t('mobile.evergreen')}`,
        fill: 'var(--md-sys-color-tertiary)',
        percent,
        shouldHavePercent,
      };
    }
    if (diff < 0) {
      return {
        kind: 'behind',
        label: i18n.t('mobile.behind_by', { amount: this.money(Math.abs(diff)) }),
        fill: 'var(--md-sys-color-error)',
        percent,
        shouldHavePercent,
      };
    }
    return {
      kind: 'ok',
      label: i18n.t('mobile.on_track'),
      fill: 'var(--md-sys-color-primary)',
      percent,
      shouldHavePercent,
    };
  }

  /** Whole months between now and the goal's effective target date. */
  private monthsLeft(goal: any): number {
    return this.getRemainingFullMonths(new Date(), this.getEffectiveTargetDate(goal));
  }

  private timeLeftLabel(goal: any): string {
    const months = this.monthsLeft(goal);
    return months === 1
      ? i18n.t('mobile.month_left')
      : i18n.t('mobile.months_left', { count: months });
  }

  /** Moves funds from the unassigned pool onto a single goal. */
  private async assignToGoal(goal: any, amount: number) {
    const rounded = Math.round(amount * 100) / 100;
    if (rounded <= 0) {
      this.notify(i18n.t('goals.distribute.no_unassigned'));
      return;
    }
    const next = Math.round((Number(goal.savedAmount || 0) + rounded) * 100) / 100;
    try {
      await api.patch(`/savings-goals/${goal.id}`, { savedAmount: next });
      this.showContributeSheet = false;
      this.contributeAmount = '';
      await this.loadData();
    } catch (e: any) {
      this.notify(i18n.t('goals.errors.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  private renderMobileList() {
    const goals = this.sortedGoals;

    return html`
      <div class="m-screen g-screen">
        <div class="m-title-row">
          <h1 class="m-title">${i18n.t('goals.title')}</h1>
        </div>

        <div class="g-tiles">
          <button class="m-tile g-tile-btn" @click="${() => this.openTotalSavingsSheet()}">
            <div class="m-tile-label">${i18n.t('mobile.saved_so_far')}</div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span class="m-tile-value">${this.totalSavings < 0 ? '−' : ''}${this.money(this.totalSavings)}</span>
              ${icon('edit', 16)}
            </div>
            ${this.followed ? html`<div class="m-tile-label g-sources">${sourcesText(this.pot!)}</div>` : nothing}
          </button>
          <div class="m-tile">
            <div class="m-tile-label">${i18n.t('mobile.unassigned')}</div>
            <div style="display: flex; align-items: baseline; gap: 8px;">
              <span
                class="m-tile-value"
                style="color: ${this.unassigned >= 0 ? 'var(--pf-positive)' : 'var(--md-sys-color-error)'}">
                ${this.unassigned < 0 ? '−' : ''}${this.money(this.unassigned)}
              </span>
              <button
                class="m-link"
                @click="${() => {
                  this.distributeScope = this.unassigned > 0 ? 'unassigned' : 'all';
                  this.showDistributeSheet = true;
                }}">
                ${i18n.t('mobile.assign')}
              </button>
            </div>
          </div>
          <div class="m-tile" style="grid-column: 1 / -1">
            <div class="m-tile-label">${i18n.t('mobile.left_to_reach_goals')}</div>
            <span class="m-tile-value">${this.money(this.remainingToGoals)}</span>
          </div>
        </div>

        <goal-questions .goals="${this.goals}" @changed="${() => this.loadData()}"></goal-questions>
        <savings-division .pot="${this.pot}" @changed="${() => this.loadData()}"></savings-division>
        <savings-pace .pace="${this.pace}" .pot="${this.pot}"></savings-pace>

        ${this.loading ? html`
          <div class="g-cards">
            ${[0, 1, 2].map(() => html`
              <div class="g-card" style="cursor: default; gap: 12px;">
                ${skeleton('55%', '16px')}
                ${skeleton('40%', '22px')}
                ${skeleton('100%', '8px', true)}
                ${skeleton('70%', '13px', true)}
              </div>
            `)}
          </div>
        ` : goals.length === 0 ? html`
          <div class="m-empty" style="flex: 1; justify-content: center;">
            <div class="m-empty-circle">${icon('savings', 40)}</div>
            <div class="m-empty-title">${i18n.t('mobile.nothing_here_yet')}</div>
            <div class="m-empty-body">${i18n.t('goals.distribute.no_goals')}</div>
          </div>
        ` : html`
          <div class="g-cards">
            ${goals.map(goal => {
              const status = this.goalStatus(goal);
              const monthly = this.getMonthlySaving(goal);
              return html`
                <button class="g-card" @click="${() => { this.detailGoalId = goal.id; }}">
                  <div class="g-card-head">
                    <span class="g-card-name">${goal.name}</span>
                    <span class="m-pill ${status.kind === 'completed' ? 'ok' : status.kind}">
                      ${status.label}
                    </span>
                  </div>

                  <div class="g-card-amounts">
                    <span class="g-card-saved">${this.money(Number(goal.savedAmount || 0))}</span>
                    <span class="g-card-of">
                      ${i18n.t('mobile.of_amount', { amount: this.money(Number(goal.targetAmount || 0)) })}
                      · ${Math.floor(status.percent)}%
                    </span>
                  </div>

                  <div class="m-track-wrap">
                    <div class="m-track card">
                      <div
                        class="m-track-fill"
                        style="width: ${status.percent}%; background: ${status.fill}"></div>
                    </div>
                    ${status.kind === 'behind' ? html`
                      <div class="m-track-tick" style="left: ${status.shouldHavePercent}%"></div>
                    ` : nothing}
                  </div>

                  <div class="g-card-meta">
                    <span>
                      ${goal.follows ? html`${tagText(goal.follows)} · ` : nothing}${status.kind === 'completed'
                        ? status.label
                        : `${this.timeLeftLabel(goal)} · ${i18n.t('mobile.per_month_needed', {
                            amount: this.money(monthly, 2),
                          })}`}
                    </span>
                    ${icon('chevron_right', 20)}
                  </div>
                  ${this.renderForecast(goal)}
                </button>
              `;
            })}
          </div>
        `}

        <paid-goals .paid="${this.paid}" @changed="${() => this.loadData()}"></paid-goals>

        <!-- Pinned rather than floating so it never covers the last card -->
        <div class="m-pinned">
          <button
            class="m-btn form block"
            @click="${() => {
              this.formErrors = {};
              this.newGoal = {
                name: '',
                targetAmount: 0,
                startDate: new Date().toISOString().split('T')[0],
                targetDate: '',
                savedAmount: 0,
                categoryId: '',
                isEvergreen: false,
                targetMonths: 12,
              };
              this.showGoalForm = true;
            }}">
            ${icon('add', 22)} ${i18n.t('mobile.new_goal')}
          </button>
        </div>

        ${this.renderDistributeSheet()}
        ${this.renderTotalSavingsSheet()}
        ${snackbar(this.snack)}
      </div>
    `;
  }

  private renderMobileDetail() {
    const goal = this.goals.find(g => g.id === this.detailGoalId);
    if (!goal) {
      this.detailGoalId = null;
      return nothing;
    }

    const status = this.goalStatus(goal);
    const saved = Number(goal.savedAmount || 0);
    const target = Number(goal.targetAmount || 0);
    const shouldHave = this.getEffectiveShouldHaveSaved(goal);
    const shortfall = Math.max(0, shouldHave - saved);
    const helpAvailable = Math.min(Math.max(0, this.unassigned), shortfall);
    const category = this.categories.find(c => c.id === goal.categoryId);

    return html`
      <div class="m-screen g-screen">
        ${appBar({
          title: goal.name,
          onBack: () => { this.detailGoalId = null; },
          action: html`
            <button class="m-icon-btn" @click="${() => this.startGoalDuplicate(goal)}"
              title="${i18n.t('goals.duplicate')}" aria-label="${i18n.t('goals.duplicate')}">
              ${icon('content_copy', 24)}
            </button>
            <button class="m-icon-btn danger" @click="${() => this.deleteGoal(goal.id)}"
              title="${i18n.t('common.delete')}">
              ${icon('delete', 24)}
            </button>
          `,
        })}

        <div class="g-hero">
          <div class="g-hero-badges">
            <span class="m-pill ${status.kind === 'completed' ? 'ok' : status.kind}">${status.label}</span>
            ${goal.follows ? html`<span class="m-tag">${tagText(goal.follows)}</span>` : nothing}
            ${category ? html`<span class="m-tag">${category.icon ?? ''} ${category.name}</span>` : nothing}
          </div>

          <div class="g-hero-amounts">
            <span class="g-hero-figure">${this.money(saved)}</span>
            <span class="g-hero-of">${i18n.t('mobile.of_amount', { amount: this.money(target) })}</span>
          </div>

          <div class="m-track-wrap">
            <div class="m-track detail">
              <div class="m-track-fill" style="width: ${status.percent}%; background: ${status.fill}"></div>
            </div>
            ${status.kind === 'behind' ? html`
              <div class="m-track-tick" style="left: ${status.shouldHavePercent}%; top: -2px"></div>
            ` : nothing}
          </div>

          <div class="g-hero-captions">
            <span>${i18n.t('mobile.percent_saved', { percent: Math.floor(status.percent) })}</span>
            ${status.kind !== 'completed' ? html`
              <span>${i18n.t('mobile.should_have_by_now', { amount: this.money(shouldHave) })}</span>
            ` : nothing}
          </div>
          ${this.renderForecast(goal)}
        </div>

        <div>
          <div class="g-def">
            <span class="g-def-label">${i18n.t('goals.monthly_saving_needed')}</span>
            <span class="g-def-value">${this.money(this.getMonthlySaving(goal), 2)}</span>
          </div>
          <div class="g-def">
            <span class="g-def-label">
              ${goal.isEvergreen ? i18n.t('goals.target_months') : i18n.t('goals.target_date')}
            </span>
            <span class="g-def-value">
              ${goal.isEvergreen
                ? `${goal.targetMonths || 12} ${i18n.t('mobile.months')}`
                : (goal.targetDate ? this.formatDateForInput(goal.targetDate) : '—')}
            </span>
          </div>
          <div class="g-def">
            <span class="g-def-label">${i18n.t('goals.start_date')}</span>
            <span class="g-def-value">
              ${goal.startDate ? this.formatDateForInput(goal.startDate) : '—'}
            </span>
          </div>
          <div class="g-def">
            <span class="g-def-label">${i18n.t('mobile.time_left')}</span>
            <span class="g-def-value">${this.timeLeftLabel(goal)}</span>
          </div>
          <div class="g-def" style="border-bottom: none">
            <span class="g-def-label">${i18n.t('mobile.saved_so_far')}</span>
            <span class="g-def-value">${this.money(saved, 2)}</span>
          </div>
        </div>

        ${this.renderFollows(goal)}

        ${helpAvailable > 0 ? html`
          <div class="g-hint">
            ${icon('lightbulb', 20)}
            <span style="flex: 1">
              ${i18n.t('mobile.unassigned_would_fix', { amount: this.money(helpAvailable) })}
            </span>
            <button class="m-link" @click="${() => this.assignToGoal(goal, helpAvailable)}">
              ${i18n.t('mobile.assign')}
            </button>
          </div>
        ` : nothing}

        <div class="m-pinned" style="margin-top: auto">
          ${goal.settled ? html`<div style="flex: 1"></div>` : html`
            <button
              class="m-btn form"
              style="flex: 1"
              @click="${() => { this.contributeAmount = ''; this.showContributeSheet = true; }}">
              ${icon('savings', 22)} ${i18n.t('mobile.add_to_goal')}
            </button>
          `}
          <button
            class="m-btn form outlined"
            style="width: 56px; padding: 0"
            title="${i18n.t('common.edit')}"
            @click="${() => { this.detailGoalId = goal.id; this.showContributeSheet = false; this.startMobileEdit(goal); }}">
            ${icon('edit', 22)}
          </button>
        </div>

        ${this.renderContributeSheet(goal)}
        ${this.renderDeleteSheet()}
        ${snackbar(this.snack)}
      </div>
    `;
  }

  /** On a goal that follows a payment: what sets its amount and date. */
  private renderFollows(goal: any) {
    if (!goal.follows) return nothing;
    return html`
      <div class="g-follows">
        ${icon('link', 20)}
        <span>${followsText(goal.follows)}</span>
        <span class="g-follows-acts">
          <a class="${this.isMobile ? 'm-link' : 'd-btn-text'}" href="${followsLink(goal.follows)}">
            ${i18n.t(`goal_payments.open_${goal.follows.kind}`)}
          </a>
          <button class="${this.isMobile ? 'm-link' : 'd-btn-text'}" @click="${() => this.unfollow(goal.id)}">
            ${i18n.t('goal_payments.unfollow')}
          </button>
        </span>
      </div>
    `;
  }

  private async unfollow(id: string) {
    try {
      await goalsApi.unfollow(id);
      this.notify(i18n.t('goal_payments.unfollowed'));
    } catch (e: any) {
      this.notify(i18n.t('goals.errors.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
    await this.loadData();
    // The open card edits a draft that still has them locked
    const goal = this.goals.find(g => g.id === id);
    if (goal && this.openGoalId === id) this.startGoalEdit(goal);
  }

  /** Seeds the edit draft from a goal; shared by both layouts. */
  private startGoalEdit(goal: any) {
    this.newGoal = {
      id: goal.id,
      name: goal.name || '',
      targetAmount: Number(goal.targetAmount || 0),
      savedAmount: Number(goal.savedAmount || 0),
      categoryId: goal.categoryId || '',
      startDate: goal.startDate ? this.formatDateForInput(goal.startDate) : '',
      targetDate: goal.targetDate ? this.formatDateForInput(goal.targetDate) : '',
      isEvergreen: !!goal.isEvergreen,
      targetMonths: goal.targetMonths ?? 12,
      follows: goal.follows,
    };
    this.formErrors = {};
  }

  /**
   * Opens the new-goal form filled in from an existing goal. The copy starts
   * with nothing saved: savings are shared out of one pot, so copying the
   * amount would assign the same money twice.
   */
  private startGoalDuplicate(goal: any) {
    this.startGoalEdit(goal);
    const { id: _id, follows: _follows, ...draft } = this.newGoal;
    this.newGoal = {
      ...draft,
      name: i18n.t('goals.copy_name', { name: goal.name || '' }),
      savedAmount: 0,
      duplicateOf: goal.id,
    };
    // Desktop edits the open card from the same draft; close it
    this.openGoalId = null;
    this.contributeFor = null;
    this.showGoalForm = true;
  }

  private startMobileEdit(goal: any) {
    this.startGoalEdit(goal);
    this.showGoalForm = true;
  }

  /** Saves the edit draft, creating or updating depending on newGoal.id. */
  private async saveGoalDraft() {
    if (!this.newGoal.id) {
      await this.createGoal();
      return;
    }

    const errors = this.validateNewGoal();
    if (Object.keys(errors).length > 0) {
      this.formErrors = errors;
      return;
    }
    this.formErrors = {};

    const payload: any = {
      name: this.newGoal.name,
      targetAmount: Number(this.newGoal.targetAmount) || 0,
      savedAmount: Number(this.newGoal.savedAmount) || 0,
      categoryId: this.newGoal.categoryId || null,
      isEvergreen: !!this.newGoal.isEvergreen,
      startDate: this.newGoal.startDate
        ? new Date(`${this.newGoal.startDate}T00:00:00.000Z`).toISOString()
        : null,
    };
    if (this.newGoal.isEvergreen) {
      payload.targetMonths = Number(this.newGoal.targetMonths) || 12;
      payload.targetDate = null;
    } else {
      payload.targetMonths = null;
      payload.targetDate = new Date(`${this.newGoal.targetDate}T00:00:00.000Z`).toISOString();
    }

    try {
      await api.patch(`/savings-goals/${this.newGoal.id}`, payload);
      this.showGoalForm = false;
      this.openGoalId = null;
      await this.loadData();
    } catch (e: any) {
      this.notify(i18n.t('goals.errors.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  private renderMobileForm() {
    const editing = !!this.newGoal.id;
    const monthly = this.newGoal.targetAmount ? this.getMonthlySaving(this.newGoal) : 0;

    return html`
      <div class="m-screen g-screen">
        ${appBar({
          title: editing
            ? i18n.t('common.edit')
            : this.newGoal.duplicateOf ? i18n.t('goals.duplicate_goal') : i18n.t('mobile.new_goal'),
          closeIcon: true,
          onBack: () => { this.showGoalForm = false; this.formErrors = {}; },
        })}

        <div class="g-form">
          <div class="m-field-group">
            <label class="m-section-label">${i18n.t('mobile.goal_name')}</label>
            <input
              class="m-field form"
              type="text"
              .value="${this.newGoal.name}"
              @input="${(e: any) => { this.newGoal = { ...this.newGoal, name: e.target.value }; }}" />
            ${this.formErrors.name ? html`<span class="m-field-error">${this.formErrors.name}</span>` : nothing}
          </div>

          <div class="m-field-group">
            <label class="m-section-label">${i18n.t('mobile.target_amount')}</label>
            <div class="g-prefix-field">
              <span>${this.symbol}</span>
              <input
                type="number"
                inputmode="decimal"
                placeholder="0"
                ?disabled="${!!this.newGoal.follows}"
                .value="${this.newGoal.targetAmount || ''}"
                @input="${(e: any) => {
                  this.newGoal = { ...this.newGoal, targetAmount: parseFloat(e.target.value) };
                }}" />
            </div>
            ${this.formErrors.targetAmount
              ? html`<span class="m-field-error">${this.formErrors.targetAmount}</span>`
              : nothing}
          </div>

          <div class="m-field-group">
            <label class="m-section-label">${i18n.t('common.category')}</label>
            <filterable-select
              .value="${this.newGoal.categoryId || ''}"
              .options="${this.getCategoryOptions()}"
              .placeholder="${i18n.t('common.category')}"
              @change="${(e: CustomEvent) => {
                this.newGoal = { ...this.newGoal, categoryId: e.detail.value };
              }}">
            </filterable-select>
          </div>

          <div class="g-toggle-row" ?hidden="${!!this.newGoal.follows}">
            <div>
              <div class="g-toggle-label">${i18n.t('goals.evergreen_goal')}</div>
              <div class="g-toggle-caption">${i18n.t('mobile.evergreen_repeats')}</div>
            </div>
            <button
              class="m-switch"
              role="switch"
              aria-checked="${this.newGoal.isEvergreen}"
              @click="${() => {
                this.newGoal = { ...this.newGoal, isEvergreen: !this.newGoal.isEvergreen };
              }}"></button>
          </div>

          <div class="g-form-row">
            <div class="m-field-group">
              <label class="m-section-label">${i18n.t('goals.start_date')}</label>
              <label class="m-field-with-icon">
                <input
                  class="m-field form"
                  type="text"
                  inputmode="numeric"
                  placeholder="${i18n.t('common.date_format')}"
                  .value="${this.newGoal.startDate || ''}"
                  @input="${(e: any) => {
                    this.newGoal = { ...this.newGoal, startDate: e.target.value };
                  }}" />
                ${icon('calendar_month', 20)}
              </label>
            </div>

            <div class="m-field-group">
              <label class="m-section-label">
                ${this.newGoal.isEvergreen ? i18n.t('goals.target_months') : i18n.t('goals.target_date')}
              </label>
              ${this.newGoal.isEvergreen ? html`
                <input
                  class="m-field form"
                  type="number"
                  inputmode="numeric"
                  placeholder="12"
                  .value="${this.newGoal.targetMonths || ''}"
                  @input="${(e: any) => {
                    this.newGoal = { ...this.newGoal, targetMonths: parseInt(e.target.value, 10) };
                  }}" />
              ` : html`
                <label class="m-field-with-icon">
                  <input
                    class="m-field form"
                    type="text"
                    inputmode="numeric"
                    placeholder="${i18n.t('common.date_format')}"
                    ?disabled="${!!this.newGoal.follows}"
                    .value="${this.newGoal.targetDate || ''}"
                    @input="${(e: any) => {
                      this.newGoal = { ...this.newGoal, targetDate: e.target.value };
                    }}" />
                  ${icon('calendar_month', 20)}
                </label>
              `}
            </div>
          </div>
          ${this.formErrors.targetDate
            ? html`<span class="m-field-error">${this.formErrors.targetDate}</span>`
            : nothing}
          ${this.formErrors.targetMonths
            ? html`<span class="m-field-error">${this.formErrors.targetMonths}</span>`
            : nothing}

          <div class="m-field-group">
            <label class="m-section-label">${i18n.t('mobile.saved_so_far')}</label>
            <div class="g-prefix-field">
              <span>${this.symbol}</span>
              <input
                type="number"
                inputmode="decimal"
                placeholder="0.00"
                .value="${this.newGoal.savedAmount || ''}"
                @input="${(e: any) => {
                  this.newGoal = { ...this.newGoal, savedAmount: parseFloat(e.target.value) };
                }}" />
            </div>
          </div>

          ${this.newGoal.follows ? html`
            <div class="g-follows">${icon('link', 20)}<span>${followsText(this.newGoal.follows)}</span></div>
          ` : nothing}

          <div class="g-hint" style="margin-top: 0" ?hidden="${this.goals.some((g) => g.id === this.newGoal.id && g.settled)}">
            ${icon('calculate', 20)}
            <span>
              ${monthly > 0
                ? `${i18n.t('goals.monthly_saving_needed')}: ${this.money(monthly, 2)}`
                : i18n.t('mobile.pick_target_date_hint')}
            </span>
          </div>
        </div>

        <div class="m-pinned" style="margin-top: auto">
          <button
            class="m-btn form outlined"
            style="flex: 1"
            @click="${() => { this.showGoalForm = false; this.formErrors = {}; }}">
            ${i18n.t('common.cancel')}
          </button>
          <button class="m-btn form" style="flex: 2" @click="${() => this.saveGoalDraft()}">
            ${i18n.t('mobile.save_goal')}
          </button>
        </div>

        ${snackbar(this.snack)}
      </div>
    `;
  }

  private renderDistributeSheet() {
    const modes: { mode: 'byDate' | 'toOnTrack' | 'proportional'; title: string; desc: string }[] = [
      {
        mode: 'byDate',
        title: i18n.t('goals.distribute.fill_by_date'),
        desc: i18n.t('goals.distribute.fill_by_date_desc'),
      },
      {
        mode: 'toOnTrack',
        title: i18n.t('goals.distribute.fill_to_on_track'),
        desc: i18n.t('goals.distribute.fill_to_on_track_desc'),
      },
      {
        mode: 'proportional',
        title: i18n.t('goals.distribute.proportional'),
        desc: i18n.t('goals.distribute.proportional_desc'),
      },
    ];

    return bottomSheet({
      open: this.showDistributeSheet,
      onDismiss: () => { this.showDistributeSheet = false; },
      content: html`
        <div class="m-sheet-title">
          ${i18n.t(this.distributeScope === 'all'
            ? 'goals.distribute.redistribute_all'
            : 'goals.distribute.distribute_unassigned')}
        </div>
        <div class="m-subtitle">
          ${this.distributeScope === 'all'
            ? html`${i18n.t('desktop.savings_pot')}: ${this.money(this.totalSavings, 2)}`
            : html`${i18n.t('mobile.unassigned')}: ${this.money(Math.max(0, this.unassigned), 2)}`}
        </div>
        <div style="display: flex; gap: 8px; margin: 4px 0 8px">
          ${([
            { scope: 'unassigned' as const, label: i18n.t('goals.distribute.scope_unassigned') },
            { scope: 'all' as const, label: i18n.t('goals.distribute.scope_all') },
          ]).map(item => html`
            <button
              class="m-filter-chip ${this.distributeScope === item.scope ? 'selected' : ''}"
              @click="${() => { this.distributeScope = item.scope; }}">
              ${item.label}
            </button>
          `)}
        </div>
        <div>
          ${modes.map(item => html`
            <button
              class="m-row"
              style="align-items: flex-start; padding-top: 12px; padding-bottom: 12px;"
              @click="${() => {
                this.showDistributeSheet = false;
                this.showDistributeMenu = this.distributeScope;
                this.handleDistribute(item.mode);
              }}">
              <span class="m-row-main">
                <span class="m-row-primary">${item.title}</span>
                <span class="m-row-secondary" style="white-space: normal">${item.desc}</span>
              </span>
            </button>
          `)}
        </div>
      `,
    });
  }

  private renderTotalSavingsSheet() {
    const parsed = parseFloat(this.totalSavingsDraft);
    // An empty field is a deliberate "zero it out", so allow it; anything
    // else has to parse, and a negative pot is not a thing.
    const blank = this.totalSavingsDraft.trim() === '';
    const value = blank ? 0 : parsed;
    const valid = blank || (Number.isFinite(parsed) && parsed >= 0);

    return bottomSheet({
      open: this.showTotalSavingsSheet,
      onDismiss: () => { this.showTotalSavingsSheet = false; },
      content: html`
        <div class="m-sheet-title">${i18n.t('goals.edit_total_savings')}</div>
        <div class="m-subtitle">${i18n.t('goals.edit_total_savings_hint')}</div>
        <div class="g-prefix-field" style="background: var(--md-sys-color-surface-container)">
          <span>${this.symbol}</span>
          <input
            type="number"
            inputmode="decimal"
            step="0.01"
            min="0"
            placeholder="0.00"
            .value="${this.totalSavingsDraft}"
            @input="${(e: any) => { this.totalSavingsDraft = e.target.value; }}"
            @keydown="${(e: KeyboardEvent) => {
              if (e.key === 'Enter' && valid) this.saveTotalSavings(value);
            }}" />
        </div>
        <button
          class="m-btn block"
          ?disabled="${!valid}"
          @click="${() => this.saveTotalSavings(value)}">
          ${i18n.t('common.save')}
        </button>
        ${this.canFollow ? html`
          <button
            class="m-btn block outlined"
            @click="${() => { this.showTotalSavingsSheet = false; this.choosingSources = true; }}">
            ${i18n.t('savings.choose')}
          </button>
        ` : nothing}
      `,
    });
  }

  private renderContributeSheet(goal: any) {
    const parsed = parseFloat(this.contributeAmount);
    const valid = Number.isFinite(parsed) && parsed > 0;

    return bottomSheet({
      open: this.showContributeSheet,
      onDismiss: () => { this.showContributeSheet = false; },
      content: html`
        <div class="m-sheet-title">${i18n.t('mobile.add_to_goal')}</div>
        <div class="m-subtitle">${goal.name}</div>
        <div class="g-prefix-field" style="background: var(--md-sys-color-surface-container)">
          <span>${this.symbol}</span>
          <input
            type="number"
            inputmode="decimal"
            placeholder="0.00"
            .value="${this.contributeAmount}"
            @input="${(e: any) => { this.contributeAmount = e.target.value; }}" />
        </div>
        <button
          class="m-btn block"
          ?disabled="${!valid}"
          @click="${() => this.assignToGoal(goal, parsed)}">
          ${i18n.t('common.save')}
        </button>
      `,
    });
  }

  private renderDeleteSheet() {
    return bottomSheet({
      open: !!this.goalToDelete,
      onDismiss: () => { this.goalToDelete = null; },
      content: html`
        <div class="m-sheet-title">${i18n.t('common.delete')}</div>
        <div class="m-subtitle">${i18n.t('common.confirm_delete')}</div>
        <div style="display: flex; gap: 12px;">
          <button class="m-btn outlined" style="flex: 1" @click="${() => { this.goalToDelete = null; }}">
            ${i18n.t('common.cancel')}
          </button>
          <button
            class="m-btn destructive"
            style="flex: 1"
            @click="${() => this.performDeleteGoal(this.goalToDelete!)}">
            ${i18n.t('common.delete')}
          </button>
        </div>
      `,
    });
  }

  private renderMobile() {
    if (this.showGoalForm) return this.renderMobileForm();
    if (this.detailGoalId) return this.renderMobileDetail();
    return this.renderMobileList();
  }

  // ------------------------------------------------------------------
  // Desktop layout (> 600px)
  // ------------------------------------------------------------------

  /** The 360px side column only fits while the cards still get ~640px. */
  private get showSideColumn() {
    return contentWidth(this.viewportWidth) - 380 >= 640;
  }

  /**
   * The goals that are behind the line — `saved < shouldHave`. Every count and
   * hint on the screen is derived from this one set, badge included, so they
   * can never disagree. An evergreen goal can be in here while its pill still
   * reads Evergreen.
   */
  private get behindGoals() {
    return (Array.isArray(this.goals) ? this.goals : []).filter(goal =>
      Number(goal.savedAmount || 0) < this.getEffectiveShouldHaveSaved(goal));
  }

  private get shortfallTotal() {
    return this.behindGoals.reduce((sum, goal) =>
      sum + (this.getEffectiveShouldHaveSaved(goal) - Number(goal.savedAmount || 0)), 0);
  }

  /** A goal's emoji comes from its category, as the rest of the app does. */
  private goalIcon(goal: any): string {
    const category = this.categories.find(c => c.id === goal.categoryId);
    return category?.icon || '🐷';
  }

  private closeDesktopMenus() {
    this.showDistributeMenu = null;
    this.showSortMenu = false;
    this.showFilterMenu = false;
    this.goalCatMenu = false;
  }

  private toggleGoalCard(goal: any) {
    if (this.openGoalId === goal.id) {
      this.openGoalId = null;
      return;
    }
    this.openGoalId = goal.id;
    this.goalCatMenu = false;
    this.contributeFor = null;
    this.startGoalEdit(goal);
  }

  private renderDesktop() {
    const showSide = this.showSideColumn;

    return html`
      <div class="d-screen" @click="${() => this.closeDesktopMenus()}">
        ${this.renderDesktopHeader()}
        ${this.renderDesktopStrip()}

        <div
          class="d-content scroll top"
          style="grid-template-columns: ${showSide ? 'minmax(0, 1fr) 360px' : 'minmax(0, 1fr)'}">
          <div style="min-width: 0; display: flex; flex-direction: column; gap: 6px">
            <goal-questions
              style="margin-bottom: 6px"
              .goals="${this.goals}"
              @changed="${() => this.loadData()}"></goal-questions>
            <savings-division
              style="margin-bottom: 6px"
              .pot="${this.pot}"
              @changed="${() => this.loadData()}"></savings-division>
            <savings-pace style="margin-bottom: 6px" .pace="${this.pace}" .pot="${this.pot}"></savings-pace>
            ${this.loading
              ? this.renderDesktopSkeletons()
              : this.sortedGoals.map(goal => this.renderGoalCard(goal))}

            <button
              class="d-add-row dashed"
              @click="${() => {
                this.formErrors = {};
                this.newGoal = {
                  name: '',
                  targetAmount: 0,
                  startDate: new Date().toISOString().split('T')[0],
                  targetDate: '',
                  savedAmount: 0,
                  categoryId: '',
                  isEvergreen: false,
                  targetMonths: 12,
                };
                this.showGoalForm = true;
              }}">
              ${icon('add', 20)}
              <span>${i18n.t('mobile.new_goal')}</span>
            </button>
            <paid-goals .paid="${this.paid}" @changed="${() => this.loadData()}"></paid-goals>
          </div>

          ${showSide ? this.renderDesktopSide() : nothing}
        </div>

        ${this.showGoalForm ? this.renderDesktopGoalModal() : nothing}
      </div>
    `;
  }

  private renderDesktopSkeletons() {
    return html`
      ${[0, 1, 2].map(index => html`
        <div
          class="d-panel"
          style="padding: 14px 16px; gap: 10px"
          aria-hidden="true">
          ${skeleton('35%', '16px', index % 2 === 1)}
          ${skeleton('100%', '10px', index % 2 === 1)}
        </div>
      `)}
    `;
  }

  private renderDesktopHeader() {
    const sortFields: { value: string; label: string }[] = [
      { value: 'name', label: i18n.t('mobile.goal_name') },
      { value: 'targetDate', label: i18n.t('goals.target_date') },
      { value: 'targetAmount', label: i18n.t('goals.target_amount') },
      { value: 'savedAmount', label: i18n.t('goals.current_saved') },
      { value: 'status', label: i18n.t('goals.status.on_track') },
    ];
    const activeSort = sortFields.find(f => f.value === this.sortField) ?? sortFields[1];

    return html`
      <div class="d-header">
        <h1>${i18n.t('nav.goals')}</h1>

        <div class="dg-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <div class="dg-sort">
            <span class="dg-sort-label">${i18n.t('desktop.sort')}</span>
            <button
              class="dg-sort-value"
              @click="${() => {
                const open = this.showSortMenu;
                this.closeDesktopMenus();
                this.showSortMenu = !open;
              }}">
              <span>${activeSort.label}</span>
              ${icon(this.sortDirection === 'asc' ? 'arrow_upward' : 'arrow_downward', 16)}
            </button>
          </div>
          ${this.showSortMenu ? html`
            <div class="dg-pop">
              ${sortFields.map(sort => html`
                <button
                  class="dg-pop-row ${sort.value === this.sortField ? 'selected' : ''}"
                  @click="${() => { this.toggleSort(sort.value); this.showSortMenu = false; }}">
                  <span style="flex: 1">${sort.label}</span>
                  ${sort.value === this.sortField
                    ? icon(this.sortDirection === 'asc' ? 'arrow_upward' : 'arrow_downward', 16)
                    : nothing}
                </button>
              `)}
            </div>
          ` : nothing}
        </div>

        <div class="dg-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <button
            class="d-btn-outlined"
            @click="${() => {
              const open = this.showFilterMenu;
              this.closeDesktopMenus();
              this.showFilterMenu = !open;
            }}">
            ${icon('filter_list', 16)}
            <span>${i18n.t('filters.filters')}</span>
            ${this.filters.length > 0
              ? html`<span class="d-seg-count">${this.filters.length}</span>`
              : nothing}
          </button>
          ${this.showFilterMenu ? this.renderFilterPopover() : nothing}
        </div>

        <div class="d-spacer"></div>

        <button
          class="d-btn"
          @click="${() => {
            this.formErrors = {};
            this.newGoal = {
              name: '',
              targetAmount: 0,
              startDate: new Date().toISOString().split('T')[0],
              targetDate: '',
              savedAmount: 0,
              categoryId: '',
              isEvergreen: false,
              targetMonths: 12,
            };
            this.showGoalForm = true;
          }}">
          ${icon('add', 20)}
          <span>${i18n.t('mobile.new_goal')}</span>
        </button>
      </div>
    `;
  }

  private renderFilterPopover() {
    return html`
      <div class="dg-pop wide" style="padding: 12px">
        ${this.filters.length > 0 ? html`
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px">
            ${this.filters.map(filter => html`
              <button class="d-chip" @click="${() => this.removeFilter(filter.id)}">
                <span>
                  ${this.getFieldLabel(filter.field)}
                  ${this.getOperatorLabel(filter.operator)}
                  ${filter.value}
                </span>
                ${icon('close', 16)}
              </button>
            `)}
          </div>
        ` : nothing}

        <div class="d-fields" style="grid-template-columns: repeat(3, minmax(90px, 1fr))">
          ${formField(i18n.t('rules.field'), html`
            <select
              class="d-input"
              .value="${this.filterField}"
              @change="${(e: any) => { this.filterField = e.target.value; }}">
              <option value="name">${i18n.t('mobile.goal_name')}</option>
              <option value="categoryId">${i18n.t('common.category')}</option>
              <option value="targetAmount">${i18n.t('goals.target_amount')}</option>
              <option value="savedAmount">${i18n.t('goals.current_saved')}</option>
              <option value="targetDate">${i18n.t('goals.target_date')}</option>
              <option value="status">${i18n.t('goals.status.on_track')}</option>
            </select>
          `)}
          ${formField(i18n.t('goals.filter.operator'), html`
            <select
              class="d-input"
              .value="${this.filterOperator}"
              @change="${(e: any) => { this.filterOperator = e.target.value; }}">
              <option value="contains">${i18n.t('goals.filter.op.contains')}</option>
              <option value="equals">${i18n.t('goals.filter.op.equals')}</option>
              <option value="gt">${i18n.t('goals.filter.op.gt')}</option>
              <option value="lt">${i18n.t('goals.filter.op.lt')}</option>
              <option value="gte">${i18n.t('goals.filter.op.gte')}</option>
              <option value="lte">${i18n.t('goals.filter.op.lte')}</option>
            </select>
          `)}
          ${formField(i18n.t('goals.filter.value'), html`
            <input
              class="d-input"
              type="text"
              .value="${this.filterValue}"
              @input="${(e: any) => { this.filterValue = e.target.value; }}"
              @keydown="${(e: KeyboardEvent) => { if (e.key === 'Enter') this.addFilter(); }}" />
          `)}
        </div>

        <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px">
          ${this.filters.length > 0 ? html`
            <button class="d-btn-text" @click="${() => this.clearFilters()}">
              ${i18n.t('goals.filter.clear_all')}
            </button>
          ` : nothing}
          <button class="d-btn small plain" @click="${() => this.addFilter()}">
            ${i18n.t('goals.filter.add')}
          </button>
        </div>
      </div>
    `;
  }

  /** Money still missing to hit every goal. Overfunded goals count as zero,
      so a surplus on one never hides a gap on another. */
  private get remainingToGoals(): number {
    return (Array.isArray(this.goals) ? this.goals : []).reduce(
      (sum, goal) => sum + (goal.settled ? 0 : Math.max(0, Number(goal.targetAmount || 0) - Number(goal.savedAmount || 0))),
      0,
    );
  }

  private renderDesktopStrip() {
    const assigned = (Array.isArray(this.goals) ? this.goals : [])
      .reduce((sum, goal) => sum + Number(goal.savedAmount || 0), 0);
    const monthlyTotal = (Array.isArray(this.goals) ? this.goals : [])
      .reduce((sum, goal) => sum + this.getMonthlySaving(goal), 0);
    const behind = this.behindGoals.length;
    const onTrack = (Array.isArray(this.goals) ? this.goals : []).filter(g => !g.settled).length - behind;

    return html`
      <div class="d-strip">
        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('desktop.savings_pot')}</div>
            ${this.followed ? html`
              <div class="d-strip-value">${this.totalSavings < 0 ? '−' : ''}${this.money(this.totalSavings, 2)}</div>
            ` : html`
              <div class="d-strip-edit">
                <span class="d-strip-prefix" style="font-size: 15px">${this.symbol}</span>
                <input
                  class="d-strip-input lead"
                  style="width: 124px"
                  type="number"
                  step="0.01"
                  .value="${this.totalSavings}"
                  @input="${this.handleTotalSavingsChange}" />
              </div>
            `}
          </div>
          ${this.canFollow ? html`
            <button
              class="d-btn-tonal tiny g-follow"
              title="${i18n.t(this.followed ? 'savings.change_sources' : 'savings.choose')}"
              @click="${() => { this.choosingSources = true; }}">
              ${icon('account_balance', 16)}
              <span>${this.followed ? sourcesText(this.pot!) : i18n.t('savings.choose')}</span>
            </button>
          ` : nothing}
        </div>

        <div class="d-strip-divider"></div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('desktop.assigned_to_goals')}</div>
            <div class="d-strip-value">${this.money(assigned, 2)}</div>
          </div>
        </div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('mobile.unassigned')}</div>
            <!-- Never Math.abs() this into a lie: over-allocation is real -->
            <div class="d-strip-value ${this.unassigned < 0 ? 'negative' : 'positive'}">
              ${this.unassigned < 0 ? '−' : ''}${this.money(this.unassigned, 2)}
            </div>
          </div>
          <div class="dg-anchor" @click="${(e: Event) => e.stopPropagation()}">
            <button
              class="d-btn-tonal tiny"
              ?disabled="${this.unassigned <= 0}"
              @click="${() => {
                const open = this.showDistributeMenu === 'unassigned';
                this.closeDesktopMenus();
                this.showDistributeMenu = open ? null : 'unassigned';
              }}">
              ${icon('call_split', 16)}
              <span>${i18n.t('mobile.assign')}</span>
            </button>
            ${this.showDistributeMenu === 'unassigned' ? html`
              <div class="dg-pop wide">
                ${this.distributeModes().map(mode => html`
                  <button
                    class="dg-pop-row"
                    style="align-items: flex-start; padding: 8px 10px"
                    @click="${() => {
                      this.showDistributeMenu = 'unassigned';
                      this.handleDistribute(mode.mode);
                    }}">
                    <span style="min-width: 0">
                      <span class="dg-mode-title">${mode.title}</span>
                      <span class="dg-mode-desc">${mode.desc}</span>
                    </span>
                  </button>
                `)}
              </div>
            ` : nothing}
          </div>
        </div>

        <div class="d-strip-divider"></div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('desktop.needed_per_month')}</div>
            <div class="d-strip-value">${i18n.t('goals.amount_per_month', { amount: this.money(monthlyTotal, 2) })}</div>
          </div>
        </div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('desktop.left_to_reach_goals')}</div>
            <div class="d-strip-value">${this.money(this.remainingToGoals, 2)}</div>
          </div>
        </div>

        <div class="d-spacer"></div>

        <div class="d-strip-cell tight" style="gap: 8px">
          ${onTrack > 0
            ? statusPill({
                kind: 'positive',
                glyph: 'check_circle',
                label: i18n.t('desktop.on_track_count', { count: onTrack }),
              })
            : nothing}
          ${behind > 0
            ? statusPill({
                kind: 'warning',
                glyph: 'warning',
                label: i18n.t('desktop.behind_count', { count: behind }),
              })
            : nothing}
        </div>
      </div>
    `;
  }

  private renderGoalCard(goal: any) {
    const status = this.goalStatus(goal);
    const monthly = this.getMonthlySaving(goal);
    const open = this.openGoalId === goal.id;
    const target = Number(goal.targetAmount || 0);
    const saved = Number(goal.savedAmount || 0);

    return html`
      <div class="dg-card ${status.kind === 'behind' ? 'behind' : ''}">
        <div
          class="dg-row"
          role="button"
          tabindex="0"
          @click="${() => this.toggleGoalCard(goal)}">
          <div style="min-width: 0; display: flex; flex-direction: column; gap: 5px">
            <!-- Wrapping is what keeps the name legible as the column narrows -->
            <div class="dg-title-row">
              <span class="d-emoji" style="font-size: 14px">${this.goalIcon(goal)}</span>
              <span class="dg-name">${goal.name}</span>
              <span class="d-tag ${status.kind === 'behind'
                ? 'warning'
                : status.kind === 'evergreen' ? 'tertiary' : 'positive'}">
                ${status.label}
              </span>
              ${goal.follows ? html`
                <span class="d-tag square">${icon('link', 14)}${tagText(goal.follows)}</span>
              ` : nothing}
              ${goal.categoryId ? html`
                <span class="d-tag square">${this.getCategoryName(goal.categoryId)}</span>
              ` : nothing}
            </div>

            <div style="position: relative; height: 10px">
              <div class="d-bar detail">
                <div
                  class="d-bar-fill"
                  style="width: ${status.percent}%; background: ${status.fill}"></div>
              </div>
              ${status.kind === 'behind' ? html`
                <div
                  class="d-bar-tick"
                  style="left: ${status.shouldHavePercent}%"
                  title="${i18n.t('desktop.should_be_here')}"></div>
              ` : nothing}
            </div>
            ${this.renderForecast(goal)}
          </div>

          <div style="min-width: 0">
            <div style="display: flex; align-items: baseline; gap: 6px">
              <span class="dg-saved">${this.money(saved)}</span>
              <span class="d-panel-caption">
                ${i18n.t('mobile.of_amount', { amount: this.money(target) })}
              </span>
            </div>
            <div class="d-panel-caption">
              ${i18n.t('mobile.percent_saved', { percent: Math.floor(status.percent) })}
            </div>
          </div>

          <div style="min-width: 0">
            <div class="d-micro">${i18n.t('desktop.per_month')}</div>
            <div class="dg-monthly">
              ${status.kind === 'completed' ? '—' : this.money(monthly, 2)}
            </div>
          </div>

          <div style="min-width: 0">
            <div class="d-micro">
              ${goal.isEvergreen ? i18n.t('desktop.rolling_window') : i18n.t('goals.target_date')}
            </div>
            <div class="dg-date">
              ${goal.isEvergreen
                ? `${this.getEvergreenTargetMonths(goal)} ${i18n.t('mobile.months')}`
                : this.formatDateForInput(goal.targetDate) || '—'}
            </div>
            <div class="d-panel-caption">
              ${goal.settled ? nothing : status.kind === 'completed' ? i18n.t('desktop.reached') : this.timeLeftLabel(goal)}
            </div>
          </div>

          <div class="d-row-chevron">${icon(open ? 'expand_less' : 'expand_more', 20)}</div>
        </div>

        ${open ? this.renderGoalExpand(goal, status, monthly) : nothing}
      </div>
    `;
  }

  private renderGoalExpand(
    goal: any,
    status: { kind: string },
    monthly: number,
  ) {
    const draft = this.newGoal;
    const shouldHave = this.getEffectiveShouldHaveSaved(goal);
    const diff = Number(goal.savedAmount || 0) - shouldHave;
    const category = this.categories.find(c => c.id === draft.categoryId);

    // Branches on the sign of saved - shouldHave, not on the status kind: an
    // evergreen goal can be behind the line while its pill says Evergreen.
    const paceNote = status.kind === 'completed'
      ? i18n.t('desktop.pace_funded')
      : diff < 0
        ? i18n.t('desktop.pace_behind', {
            shortfall: this.money(Math.abs(diff), 2),
            monthly: this.money(monthly, 2),
          })
        : i18n.t('desktop.pace_ahead', { amount: this.money(diff, 2) });

    return html`
      <div class="dg-expand" @click="${(e: Event) => e.stopPropagation()}">
        <div class="d-fields">
          ${formField(i18n.t('mobile.goal_name'), html`
            <input
              class="d-input"
              type="text"
              .value="${draft.name}"
              @input="${(e: any) => { this.newGoal = { ...draft, name: e.target.value }; }}" />
          `)}

          ${formField(i18n.t('common.category'), html`
            <div class="dg-anchor" style="display: block">
              <button
                class="d-select"
                @click="${(e: Event) => {
                  e.stopPropagation();
                  this.goalCatMenu = !this.goalCatMenu;
                }}">
                <span class="d-emoji">${category?.icon ?? ''}</span>
                <span class="d-select-value ${category ? '' : 'muted'}">
                  ${category?.name ?? i18n.t('common.uncategorized')}
                </span>
                ${icon('expand_more', 20)}
              </button>
              ${this.goalCatMenu ? html`
                <div class="dg-pop" @click="${(e: Event) => e.stopPropagation()}">
                  <div class="dg-pop-list">
                    ${this.getCategoryOptions().map(option => html`
                      <button
                        class="dg-pop-row"
                        @click="${() => {
                          this.newGoal = { ...draft, categoryId: option.value };
                          this.goalCatMenu = false;
                        }}">
                        <span class="d-emoji">${option.icon ?? ''}</span>
                        <span>${option.label}</span>
                      </button>
                    `)}
                  </div>
                </div>
              ` : nothing}
            </div>
          `)}

          ${formField(i18n.t('goals.start_date'), html`
            <input
              class="d-input mono"
              type="text"
              inputmode="numeric"
              placeholder="${i18n.t('common.date_format')}"
              .value="${draft.startDate}"
              @input="${(e: any) => { this.newGoal = { ...draft, startDate: e.target.value }; }}" />
          `)}

          ${draft.isEvergreen
            ? formField(i18n.t('desktop.rolling_window'), html`
              <input
                class="d-input mono"
                type="number"
                min="1"
                .value="${draft.targetMonths ?? 12}"
                @input="${(e: any) => {
                  this.newGoal = { ...draft, targetMonths: parseInt(e.target.value, 10) };
                }}" />
            `)
            : formField(i18n.t('goals.target_date'), html`
              <input
                class="d-input mono"
                type="text"
                inputmode="numeric"
                placeholder="${i18n.t('common.date_format')}"
                ?disabled="${!!draft.follows}"
                .value="${draft.targetDate}"
                @input="${(e: any) => { this.newGoal = { ...draft, targetDate: e.target.value }; }}" />
            `)}

          ${formField(i18n.t('goals.target_amount'), html`
            <input
              class="d-input amount"
              type="number"
              step="0.01"
              ?disabled="${!!draft.follows}"
              .value="${draft.targetAmount}"
              @input="${(e: any) => {
                this.newGoal = { ...draft, targetAmount: parseFloat(e.target.value) };
              }}" />
          `)}

          ${formField(i18n.t('goals.current_saved'), html`
            <input
              class="d-input amount"
              type="number"
              step="0.01"
              .value="${draft.savedAmount}"
              @input="${(e: any) => {
                this.newGoal = { ...draft, savedAmount: parseFloat(e.target.value) };
              }}" />
          `)}
        </div>

        ${this.renderFollows(goal)}

        ${Object.keys(this.formErrors).length > 0 ? html`
          <div class="dg-errors">${Object.values(this.formErrors)[0]}</div>
        ` : nothing}

        <div class="d-actions">
          <button class="d-btn small plain" @click="${() => this.saveGoalDraft()}">
            ${i18n.t('common.save')}
          </button>
          <button class="d-btn-text" @click="${() => this.toggleGoalCard(goal)}">
            ${i18n.t('common.cancel')}
          </button>

          <div class="d-actions-divider"></div>

          ${this.contributeFor === goal.id
            ? html`
              <div class="dg-contribute">
                <input
                  class="d-input amount"
                  style="width: 120px"
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  .value="${this.contributeAmount}"
                  @input="${(e: any) => { this.contributeAmount = e.target.value; }}" />
                <button
                  class="d-btn small plain"
                  ?disabled="${!(parseFloat(this.contributeAmount) > 0)}"
                  @click="${() => this.assignToGoal(goal, parseFloat(this.contributeAmount))}">
                  ${i18n.t('mobile.add_to_goal')}
                </button>
                <button class="d-btn-text" @click="${() => { this.contributeFor = null; }}">
                  ${i18n.t('common.cancel')}
                </button>
              </div>
            `
            : goal.settled ? nothing : html`
              <button
                class="d-btn-tonal"
                @click="${() => { this.contributeFor = goal.id; this.contributeAmount = ''; }}">
                ${icon('add_card', 18)}
                <span>${i18n.t('desktop.add_contribution')}</span>
              </button>
            `}

          <div class="d-spacer"></div>

          <button class="d-btn-text" @click="${() => this.startGoalDuplicate(goal)}">
            ${icon('content_copy', 18)}
            <span>${i18n.t('goals.duplicate')}</span>
          </button>

          <button class="d-btn-text destructive" @click="${() => this.deleteGoal(goal.id)}">
            ${icon('delete', 18)}
            <span>${i18n.t('desktop.delete_goal')}</span>
          </button>
        </div>

        ${goal.settled ? nothing : footnote('insights', paceNote)}
      </div>
    `;
  }

  private distributeModes(): { mode: 'byDate' | 'toOnTrack' | 'proportional'; title: string; desc: string }[] {
    return [
      {
        mode: 'byDate',
        title: i18n.t('goals.distribute.fill_by_date'),
        desc: i18n.t('goals.distribute.fill_by_date_desc'),
      },
      {
        mode: 'toOnTrack',
        title: i18n.t('goals.distribute.fill_to_on_track'),
        desc: i18n.t('goals.distribute.fill_to_on_track_desc'),
      },
      {
        mode: 'proportional',
        title: i18n.t('goals.distribute.proportional'),
        desc: i18n.t('goals.distribute.proportional_desc'),
      },
    ];
  }

  private renderDesktopSide() {
    const behind = this.behindGoals;
    const soonest = [...behind].sort((a, b) =>
      this.getEffectiveTargetDate(a).getTime() - this.getEffectiveTargetDate(b).getTime())[0];

    // Every hint counts the same shortfall set as the summary badge
    const hints: Record<string, string> = {
      byDate: soonest
        ? i18n.t('desktop.hint_by_date', { name: soonest.name })
        : i18n.t('desktop.hint_nothing_behind'),
      toOnTrack: behind.length === 0
        ? i18n.t('desktop.hint_nothing_behind')
        : i18n.t(behind.length === 1 ? 'desktop.hint_on_track_one' : 'desktop.hint_on_track', {
            count: behind.length,
            amount: this.money(this.shortfallTotal, 2),
          }),
      proportional: behind.length === 0
        ? i18n.t('desktop.hint_nothing_behind')
        : i18n.t(behind.length === 1 ? 'desktop.hint_proportional_one' : 'desktop.hint_proportional', {
            count: behind.length,
          }),
    };

    const pace = (Array.isArray(this.goals) ? this.goals : [])
      .map(goal => ({ goal, monthly: this.getMonthlySaving(goal) }))
      .filter(entry => entry.monthly > 0)
      .sort((a, b) => b.monthly - a.monthly);
    const paceTotal = pace.reduce((sum, entry) => sum + entry.monthly, 0);

    return html`
      <div style="display: flex; flex-direction: column; gap: 12px; min-width: 0">
        <div class="d-panel pad">
          <div class="d-panel-title">${i18n.t('desktop.assign_unassigned')}</div>
          <div class="d-panel-caption">
            ${this.unassigned < 0
              ? i18n.t('desktop.pot_over_allocated', { amount: this.money(this.unassigned, 2) })
              : i18n.t('desktop.pot_sitting', { amount: this.money(this.unassigned, 2) })}
          </div>

          <div style="display: flex; flex-direction: column; gap: 6px; margin-top: 14px">
            ${this.distributeModes().map(mode => html`
              <button
                class="dg-mode ${this.distributeMode === mode.mode ? 'selected' : ''}"
                @click="${() => { this.distributeMode = mode.mode; }}">
                ${icon(
                  this.distributeMode === mode.mode ? 'radio_button_checked' : 'radio_button_unchecked',
                  18)}
                <span style="min-width: 0">
                  <span class="dg-mode-title">${mode.title}</span>
                  <span class="dg-mode-desc">${mode.desc}</span>
                </span>
              </button>
            `)}
          </div>

          <div style="display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 14px">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <button
                class="d-btn small plain"
                ?disabled="${this.unassigned <= 0}"
                @click="${() => {
                  this.showDistributeMenu = 'unassigned';
                  this.handleDistribute(this.distributeMode);
                }}">
                ${i18n.t('desktop.preview_split')}
              </button>
              <!-- Stays enabled with nothing unassigned: it resets the goals
                   and splits the whole pot, so it is the way out of a bad split -->
              <button
                class="d-btn-outlined"
                @click="${() => {
                  this.showDistributeMenu = 'all';
                  this.handleDistribute(this.distributeMode);
                }}">
                ${icon('restart_alt', 16)}
                <span>${i18n.t('goals.distribute.redistribute_all')}</span>
              </button>
            </div>
            <span class="d-panel-caption" style="text-wrap: pretty">
              ${hints[this.distributeMode]}
            </span>
            <span class="d-panel-caption" style="text-wrap: pretty">
              ${i18n.t('goals.distribute.redistribute_all_desc', { amount: this.money(this.totalSavings, 2) })}
            </span>
          </div>
        </div>

        <div class="d-panel pad">
          <div class="d-panel-head">
            <span class="d-panel-title">${i18n.t('desktop.monthly_commitment')}</span>
            <div class="d-spacer"></div>
            <span class="dg-monthly">${i18n.t('goals.amount_per_month', { amount: this.money(paceTotal, 2) })}</span>
          </div>
          <div class="d-panel-caption">${i18n.t('desktop.monthly_commitment_sub')}</div>

          <div style="display: flex; flex-direction: column; gap: 11px; margin-top: 14px">
            ${pace.length === 0
              ? html`<div class="d-panel-caption">${i18n.t('desktop.no_data')}</div>`
              : pace.map((entry, index) => rankedBar({
                  emoji: this.goalIcon(entry.goal),
                  name: entry.goal.name,
                  amount: this.money(entry.monthly, 2),
                  // Share of the total commitment drives the bar, so the bars
                  // add up to the figure printed in the header
                  percent: paceTotal > 0 ? (entry.monthly / paceTotal) * 100 : 0,
                  color: paletteColor(index),
                }))}
          </div>
        </div>
      </div>
    `;
  }

  /** New goal / edit as a dialog, replacing the card that pushed the list down. */
  private renderDesktopGoalModal() {
    const draft = this.newGoal;
    const editing = !!draft.id;
    const monthly = draft.targetAmount ? this.getMonthlySaving(draft) : 0;

    return html`
      <div class="modal-overlay" @click="${() => { this.showGoalForm = false; }}">
        <div class="modal" style="max-width: 640px" @click="${(e: Event) => e.stopPropagation()}">
          <h3 style="margin-top: 0">
            ${editing
              ? i18n.t('mobile.save_goal')
              : draft.duplicateOf ? i18n.t('goals.duplicate_goal') : i18n.t('goals.add_goal')}
          </h3>

          <div class="d-screen" style="display: block; height: auto; padding: 0; overflow: visible">
            <div class="d-fields">
              ${formField(i18n.t('mobile.goal_name'), html`
                <input
                  class="d-input"
                  type="text"
                  .value="${draft.name}"
                  @input="${(e: any) => { this.newGoal = { ...draft, name: e.target.value }; }}" />
              `, true)}

              ${formField(i18n.t('common.category'), html`
                <filterable-select
                  .value="${draft.categoryId || ''}"
                  .options="${this.getCategoryOptions()}"
                  .placeholder="${i18n.t('common.category')}"
                  @change="${(e: CustomEvent) => {
                    this.newGoal = { ...draft, categoryId: e.detail.value };
                  }}">
                </filterable-select>
              `)}

              ${formField(i18n.t('goals.target_amount'), html`
                <input
                  class="d-input amount"
                  type="number"
                  step="0.01"
                  .value="${draft.targetAmount || ''}"
                  @input="${(e: any) => {
                    this.newGoal = { ...draft, targetAmount: parseFloat(e.target.value) };
                  }}" />
              `)}

              ${formField(i18n.t('goals.current_saved'), html`
                <input
                  class="d-input amount"
                  type="number"
                  step="0.01"
                  .value="${draft.savedAmount || ''}"
                  @input="${(e: any) => {
                    this.newGoal = { ...draft, savedAmount: parseFloat(e.target.value) };
                  }}" />
              `)}

              ${formField(i18n.t('goals.start_date'), html`
                <input
                  class="d-input mono"
                  type="date"
                  .value="${draft.startDate}"
                  @input="${(e: any) => { this.newGoal = { ...draft, startDate: e.target.value }; }}" />
              `)}

              ${draft.isEvergreen
                ? formField(i18n.t('goals.target_months'), html`
                  <input
                    class="d-input mono"
                    type="number"
                    min="1"
                    .value="${draft.targetMonths ?? 12}"
                    @input="${(e: any) => {
                      this.newGoal = { ...draft, targetMonths: parseInt(e.target.value, 10) };
                    }}" />
                `)
                : formField(i18n.t('goals.target_date'), html`
                  <input
                    class="d-input mono"
                    type="date"
                    .value="${draft.targetDate}"
                    @input="${(e: any) => { this.newGoal = { ...draft, targetDate: e.target.value }; }}" />
                `)}
            </div>

            <label class="dg-evergreen">
              <button
                class="d-checkbox"
                role="checkbox"
                aria-checked="${!!draft.isEvergreen}"
                @click="${() => { this.newGoal = { ...draft, isEvergreen: !draft.isEvergreen }; }}">
                ${draft.isEvergreen ? icon('check', 14) : nothing}
              </button>
              <span>
                <span class="dg-mode-title">${i18n.t('goals.evergreen_goal')}</span>
                <span class="dg-mode-desc">${i18n.t('mobile.evergreen_repeats')}</span>
              </span>
            </label>

            ${draft.targetAmount ? html`
              ${footnote('insights', i18n.t('mobile.per_month_needed', {
                amount: this.money(monthly, 2),
              }))}
            ` : nothing}

            ${Object.keys(this.formErrors).length > 0 ? html`
              <div class="dg-errors">${Object.values(this.formErrors)[0]}</div>
            ` : nothing}

            <div class="d-actions">
              <div class="d-spacer"></div>
              <button class="d-btn-text" @click="${() => { this.showGoalForm = false; }}">
                ${i18n.t('common.cancel')}
              </button>
              <button
                class="d-btn small plain"
                @click="${() => (editing ? this.saveGoalDraft() : this.createGoal())}">
                ${i18n.t('common.save')}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  render() {
    return html`${this.isMobile ? this.renderMobile() : this.renderDesktop()}${this.renderSources()}`;
  }
}
