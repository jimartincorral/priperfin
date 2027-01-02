import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import {
  api,
  assetCostsApi,
  exceptionalApi,
  assetsApi,
  bankSyncApi,
  budgetsApi,
  cashApi,
  investmentsApi,
  loansApi,
  recurringApi,
  bankCheckApi,
  suggestionsApi,
  type Asset,
  type BankCheck,
  type BudgetItem,
  type BudgetReport,
  type CashWallet,
  type Loan,
  type RecurringOverview,
} from '../api/client';
import '../components/csv-wizard';
import '../components/divide-earlier';
import '../components/split-transaction-modal';
import '../components/rule-editor';
import '../components/filterable-select';
import '../components/recurring-editor';
import '../components/suggestion-teaser';
import '../components/balance-from';
import '../components/bank-check-teaser';
import '../components/cash-teaser';
import '../components/loan-teaser';
import '../components/payee-editor';
import '../components/upcoming-payments';
import 'emoji-picker-element';
import { EMOJI_DATA } from '../utils/emoji-data';
import type { SelectOption } from '../components/filterable-select';
import {
  bottomSheet,
  icon,
  mobileUI,
  monthStepper,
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
  periodStepper,
  rankedBar,
  segmented,
  statusPill,
  watchViewportWidth,
} from '../styles/desktop-ui';

import { i18n } from '../i18n/i18n';
import { translateServerError } from '../i18n/server-errors';
import { calculateMonthlyStats, categoryFilter, countedLines, inCategory, lacksCategory } from '../utils/expense-utils';
import { getAppBasePath } from '../utils/router-paths';
import { accountIcon, lotLink, lotOf, withoutWalletSide } from '../utils/cash';
import { currencySymbol } from '../utils/currency';
import { markOf, markText, withMark } from '../utils/exceptional';
import { draftFromTransaction, money, type RecurringDraft } from '../utils/recurring';
import { budgetBarPercent, budgetHint, usedPercent } from '../utils/budgets';
import { byTransaction, countText } from '../utils/suggestions';
import { payeeLink } from '../utils/payees';
import { rowPieces, rowWindow, type RowWindow } from '../utils/row-window';
import { searchLink } from '../utils/search';
import { splitsText } from '../utils/divisions';
import { bankText, titleOf } from '../utils/titles';
import { NOTIFY_EVENT } from '../components/app-toast';


type DateFilterMode = 'month' | 'year' | 'custom' | 'all_time';

/** How long after the last edit what follows from it is worked out again. */
const EXTRAS_AFTER_MS = 3000;

/** Rows appended each time the mobile list reaches its scroll sentinel. */
const MOBILE_PAGE_SIZE = 30;

@customElement('view-expenses')
export class ViewExpenses extends LitElement {
  @state() transactions: any[] = [];
  @state() categories: any[] = [];
  @state() month = new Date().getMonth() + 1;
  @state() year = new Date().getFullYear();
  @state() dateFilterMode: DateFilterMode = 'month';
  @state() customStartDate = '';
  @state() customEndDate = '';
  @state() loading = false;
  @state() bankSyncing = false;

  @state() totalBalance = 0;
  @state() verifiedBalance = 0;
  @state() startingBalance = 0;
  @state() balanceLoading = false;
  @state() showSetBalanceDateModal = false;
  @state() newBalanceDate = new Date().toISOString().split('T')[0];
  @state() newBalanceAmount = 0;
  @state() newBalanceNotes = '';
  @state() accountBalances: any[] = [];
  /** The movement whose balance is being typed in. */
  @state() private balanceFrom: any = null;

  @state() accounts: any[] = [];
  @state() selectedAccountId: string = ''; // Empty = All Accounts

  // Cost Objects (for credit cards)
  @state() costObjects: any[] = [];
  /** What a payment can be a cost of. */
  @state() private assets: Asset[] = [];
  @state() costObjectBreakdown: any[] = [];

  get selectedAccount() {
    return this.accounts.find(a => a.id === this.selectedAccountId) || null;
  }

  get isCredit() {
    return this.selectedAccount?.type === 'CREDIT';
  }

  /**
   * A month's closing figure from its starting one and the net of its
   * transactions. A credit card's figures are the amount owed, so what is
   * spent on it (negative amounts) adds to them; any other balance is money.
   */
  closingBalance(start: number, moved: number): number {
    return this.isCredit ? start - moved : start + moved;
  }

  /** The starting figure that `closingBalance` turns into `closing`. */
  openingBalance(closing: number, moved: number): number {
    return this.isCredit ? closing + moved : closing - moved;
  }

  /**
   * Bank-linked accounts covered by the current selection. Open Banking sync
   * overwrites `balance_verified_account_<id>` with the bank's closing balance
   * on every run, so for these accounts the figure is read-only ground truth
   * rather than something the user asserts.
   */
  get syncedAccounts() {
    const scope = this.selectedAccountId
      ? (this.selectedAccount ? [this.selectedAccount] : [])
      : this.accounts;
    return scope.filter((a: any) => !!a.bankAccountUid);
  }

  get isBankSynced() {
    return this.syncedAccounts.length > 0;
  }

  /**
   * Freshness of the displayed bank balance. For an aggregate this is the
   * *oldest* sync across the linked accounts - the sum is only as current as
   * its stalest member.
   */
  get bankBalanceAsOf(): Date | null {
    const times = this.syncedAccounts
      .map((a: any) => (a.lastSyncedAt ? new Date(a.lastSyncedAt).getTime() : NaN))
      .filter((t: number) => Number.isFinite(t));
    return times.length ? new Date(Math.min(...times)) : null;
  }

  formatSyncTimestamp(date: Date | null): string {
    if (!date) return i18n.t('expenses.never_synced');
    return new Intl.DateTimeFormat(i18n.getLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  /** Footer/subtitle explaining where a synced bank balance came from. */
  bankBalanceCaption(): string {
    const date = this.formatSyncTimestamp(this.bankBalanceAsOf);
    return this.selectedAccountId
      ? i18n.t('expenses.bank_balance_as_of', { date })
      : i18n.t('expenses.bank_balance_aggregate_as_of', {
          count: this.syncedAccounts.length,
          date,
        });
  }

  getYearOptions(): number[] {
    const currentYear = new Date().getFullYear();
    const years: number[] = [];
    // Show years from 5 years ago to current year
    for (let y = currentYear - 5; y <= currentYear; y++) {
      years.push(y);
    }
    return years;
  }

  getCategoryOptions(includeAddNew = false): SelectOption[] {
    const options: SelectOption[] = [
      { value: 'uncategorized', label: i18n.t('common.uncategorized') }
    ];
    
    const expenseCategories = this.categories.filter(c => c.type === 'EXPENSE' || !c.type);
    const parents = expenseCategories.filter(c => !c.parentId).sort((a, b) => a.name.localeCompare(b.name));
    
    parents.forEach(parent => {
      options.push({
        value: parent.id,
        label: parent.name,
        icon: parent.icon,
        indent: 0
      });
      
      const children = expenseCategories.filter(c => c.parentId === parent.id).sort((a, b) => a.name.localeCompare(b.name));
      children.forEach(child => {
        options.push({
          value: child.id,
          label: child.name,
          icon: child.icon,
          indent: 1
        });
      });
    });
    
    if (includeAddNew) {
      options.push({
        value: 'new_category_inline',
        label: `+ ${i18n.t('settings.add_category')}`,
        indent: 0
      });
    }
    
    return options;
  }

  getAccountOptions(): SelectOption[] {
    const options: SelectOption[] = [
      { value: '', label: `🏦 ${i18n.t('reports.all_accounts')}` }
    ];
    
    this.accounts.forEach(account => {
      options.push({
        value: account.id,
        label: account.name,
        icon: accountIcon(account)
      });
    });
    
    return options;
  }

  getCostObjectOptions(): SelectOption[] {
    const options: SelectOption[] = [
      { value: '', label: `-- ${i18n.t('cost_objects.unassigned')} --` }
    ];
    
    this.costObjects.forEach(co => {
      options.push({
        value: co.id,
        label: co.name,
        icon: co.icon
      });
    });
    
    return options;
  }

  @state() currency = 'USD';

  @state() showAddForm = false;
  @state() newTransaction = { date: new Date().toISOString().split('T')[0], description: '', amount: 0, categoryId: '', costObjectId: '', notes: '', exceptional: false };
  @state() transactionMode: 'expense' | 'income' | 'transfer' = 'expense';
  @state() transferForm = {
    date: new Date().toISOString().split('T')[0],
    fromAccountId: '',
    toAccountId: '',
    amount: 0,
    description: '',
    notes: '',
  };
  @state() showWizard = false;
  @state() transactionToDelete: string | null = null;
  @state() showAddCategoryModal = false;
  @state() categoryForm = { name: '', icon: '📁', color: '', type: 'EXPENSE', parentId: '' };
  @state() showEmojiPicker = false;

  @state() showSplitModal = false;
  @state() splitTransaction: any = null;
  /** The new rule whose earlier payments the user picks from. */
  @state() private earlierRule: string | null = null;

  @state() showRuleModal = false;
  @state() ruleTransaction: any = null;

  @state() sortField = 'date';
  @state() sortDirection: 'asc' | 'desc' = 'desc';

  @state() filterText = '';
  @state() filterMinAmount: number | null = null;
  @state() filterMaxAmount: number | null = null;
  @state() filterCategoryId = '';
  @state() filterType: 'all' | 'expense' | 'income' | 'transfer' = 'all';
  @state() filterDateFrom = '';
  @state() filterDateTo = '';

  @state() currentPage = 1;
  @state() pageSize = 20;

  @state() selectedTransactions: Set<string> = new Set();

  // --- Desktop layer (> 600px) ---
  /** Row whose inline expand is open; only one at a time. */
  @state() private openRowId: string | null = null;
  /** Edits held by the open row until Save. */
  @state() private rowDraft: { categoryId: string; date: string; amount: string; notes: string } | null = null;
  /** Category dropdown inside the open row's expand. */
  @state() private rowCatMenu = false;
  @state() private rowCatQuery = '';
  /** Account / period / filter popovers in the header. */
  @state() private showAccountMenu = false;
  @state() private showFilterMenu = false;
  @state() private showPageSizeMenu = false;
  /** Transaction whose in-row category dropdown is open, or null. */
  @state() private catCellFor: string | null = null;
  /** 44px rows comfortable, 36px compact. Remembered per device. */
  @state() private density: 'comfortable' | 'compact' = 'comfortable';
  /** Grouping level of the "Where it went" panel. Remembered per device. */
  @state() private budgetGroupLevel: 'parent' | 'sub' = 'parent';
  /** The period's budgets, or null where a budget cannot be compared. */
  @state() private budgetReport: BudgetReport | null = null;
  /** Drives the responsive drop of the side column; kept in sync on resize. */
  @state() viewportWidth = window.innerWidth;

  // --- Mobile layer (<= 600px). ---
  @state() isMobile = false;
  /** Transaction whose category sheet is open, or null. */
  @state() sheetTx: any = null;
  @state() sheetCategoryQuery = '';
  @state() showFilterSheet = false;
  @state() showReconciliationSheet = false;
  @state() showAccountSheet = false;
  @state() showPeriodSheet = false;
  @state() bulkMode = false;
  /** 'review' shows only rows needing a category; '' shows everything. */
  @state() quickFilter: '' | 'review' | 'uncategorized' = '';
  /** Which bulk picker sheet is open, if any. */
  @state() bulkTarget: 'category' | 'account' | null = null;
  /** How many rows the list currently shows; grows as the sentinel scrolls in. */
  @state() mobileVisibleCount = MOBILE_PAGE_SIZE;
  @state() snack: SnackbarOptions | null = null;

  // Period sheet holds its edits until Apply
  @state() private sheetMode: DateFilterMode = 'month';
  @state() private sheetYear = new Date().getFullYear();
  @state() private sheetMonth = new Date().getMonth() + 1;
  @state() private sheetStartDate = '';
  @state() private sheetEndDate = '';

  private unwatchViewport?: () => void;
  private unwatchWidth?: () => void;
  private snackTimer?: number;
  private longPressTimer?: number;
  private listObserver?: IntersectionObserver;
  private observedSentinel?: Element;

  // Non-reactive property to preserve scroll position across renders
  private _preservedScrollY: number | null = null;
  /** Once the user picks a page size manually, stop defaulting it to the total row count. */
  private _userChosePageSize = false;
  /** The rows there are to list; the balance is worked out from all of them. */
  private get listed(): any[] {
    return this.selectedAccountId ? this.transactions : withoutWalletSide(this.transactions, this.accounts);
  }

  /** What was listed last, and what it was worked out from. */
  private filteredBefore: { from: unknown[]; rows: any[] } | null = null;

  /** Asked for several times while drawing, so it is only worked out when something changed. Never change it. */
  get filteredTransactions() {
    const from = [
      this.transactions, this.accounts, this.categories, this.selectedAccountId,
      this.filterText, this.filterMinAmount, this.filterMaxAmount, this.filterDateFrom, this.filterDateTo,
      this.filterCategoryId, this.filterType, this.sortField, this.sortDirection,
    ];
    if (!this.filteredBefore || from.some((value, i) => value !== this.filteredBefore!.from[i])) {
      this.filteredBefore = { from, rows: this.filterTransactions() };
    }
    return this.filteredBefore.rows;
  }

  private filterTransactions() {
    let filtered = [...this.listed];

    if (this.filterText) {
      const lower = this.filterText.toLowerCase();
      filtered = filtered.filter(t =>
        t.description.toLowerCase().includes(lower) ||
        t.title?.toLowerCase().includes(lower) ||
        (t.notes && t.notes.toLowerCase().includes(lower))
      );
    }

    if (this.filterMinAmount !== null) {
      filtered = filtered.filter(t => Math.abs(t.amount) >= this.filterMinAmount!);
    }

    if (this.filterMaxAmount !== null) {
      filtered = filtered.filter(t => Math.abs(t.amount) <= this.filterMaxAmount!);
    }

    if (this.isValidIsoDate(this.filterDateFrom)) {
      filtered = filtered.filter(t => new Date(t.date).toISOString().split('T')[0] >= this.filterDateFrom);
    }

    if (this.isValidIsoDate(this.filterDateTo)) {
      filtered = filtered.filter(t => new Date(t.date).toISOString().split('T')[0] <= this.filterDateTo);
    }

    if (this.filterCategoryId) {
      const wanted = categoryFilter(this.filterCategoryId, this.categories);
      filtered = filtered.filter(t => inCategory(t, wanted));
    }

    if (this.filterType && this.filterType !== 'all') {
      if (this.filterType === 'transfer') {
        filtered = filtered.filter(t => !!t.isTransfer);
      } else if (this.filterType === 'expense') {
        filtered = filtered.filter(t => !t.isTransfer && t.amount < 0);
      } else if (this.filterType === 'income') {
        filtered = filtered.filter(t => !t.isTransfer && t.amount > 0);
      }
    }

    return filtered.sort((a, b) => {
      // 1. Primary Sort
      let result = this.compare(a, b, this.sortField, this.sortDirection);
      if (result !== 0) return result;

      // 2. Secondary Sort: Date (Always Descending for latest first)
      if (this.sortField !== 'date') {
        result = this.compare(a, b, 'date', 'desc');
        if (result !== 0) return result;
      }

      // 3. Tertiary Sort: Description (Alphabetical)
      if (this.sortField !== 'description') {
        result = this.compare(a, b, 'description', 'asc');
        if (result !== 0) return result;
      }

      return 0;
    });
  }

  get pagedTransactions() {
    const total = this.filteredTransactions.length;
    const safePageSize = Number.isFinite(this.pageSize) && this.pageSize > 0 ? Math.floor(this.pageSize) : 20;
    if (safePageSize !== this.pageSize) this.pageSize = safePageSize;

    const safeCurrentPage = Number.isFinite(this.currentPage) && this.currentPage > 0 ? Math.floor(this.currentPage) : 1;
    if (safeCurrentPage !== this.currentPage) this.currentPage = safeCurrentPage;

    const maxPage = Math.ceil(total / safePageSize) || 1;
    if (this.currentPage > maxPage) this.currentPage = 1;

    const start = (this.currentPage - 1) * safePageSize;
    return this.filteredTransactions.slice(start, start + safePageSize);
  }

  get sortedTransactions() {
    // Legacy getter, replaced by pagedTransactions for render
    return this.pagedTransactions;
  }

  connectedCallback() {
    super.connectedCallback();
    // A taller window shows more rows
    window.addEventListener('resize', this.followScroll);
    this.showWizard = false;
    i18n.addEventListener('lang-change', () => this.requestUpdate());
    this.unwatchViewport = watchMobileViewport(this);
    this.unwatchWidth = watchViewportWidth(this);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    i18n.removeEventListener('lang-change', () => this.requestUpdate());
    this.unwatchViewport?.();
    this.unwatchWidth?.();
    window.removeEventListener('resize', this.followScroll);
    if (this.snackTimer) window.clearTimeout(this.snackTimer);
    if (this.longPressTimer) window.clearTimeout(this.longPressTimer);
    // What is still on its way, or would follow, is for a screen that is gone
    this.loads++;
    window.clearTimeout(this.extrasTimer);
    this.listObserver?.disconnect();
    this.listObserver = undefined;
    this.observedSentinel = undefined;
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
    // Long enough to read what the button does.
    this.snackTimer = window.setTimeout(() => { this.snack = null; }, action ? 8000 : 4000);
  }

  @state() private pendingConfirm: { message: string; confirmLabel: string } | null = null;
  private confirmResolver: ((ok: boolean) => void) | null = null;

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

  toggleSelection(id: string) {
    const newSet = new Set(this.selectedTransactions);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    this.selectedTransactions = newSet;
    this.requestUpdate();
  }

  toggleSelectAll(e: Event) {
    const checked = (e.target as HTMLInputElement).checked;
    if (checked) {
      this.selectedTransactions = new Set(this.pagedTransactions.map(t => t.id));
    } else {
      this.selectedTransactions = new Set();
    }
    // Force update to reflect state change if Lit doesn't detect Set mutation (it usually doesn't deeply watch Sets)
    this.requestUpdate();
  }

  async deleteSelected() {
    const confirmed = await this.askConfirm(
      i18n.t(
        this.selectedTransactions.size === 1 ? 'expenses.delete_selected_confirm_one' : 'expenses.delete_selected_confirm',
        { n: this.selectedTransactions.size },
      ),
      i18n.t('common.delete'),
    );
    if (!confirmed) return;

    const ids = [...this.selectedTransactions];
    this.selectedTransactions = new Set();
    try {
      await this.deleteAll(ids);
    } catch (e: any) {
      this.notify(`${i18n.t('expenses.delete_failed')}: ${e.message || i18n.t('common.unknown_error')}`);
    }
  }

  async bulkUpdateCategory(categoryId: string) {
    if (!categoryId) return;
    const ids = [...this.selectedTransactions];
    this.selectedTransactions = new Set();
    try {
      await this.edit(ids, () => ({ categoryId }), async () => {
        for (const id of ids) await api.patch(`/transactions/${id}`, { categoryId });
      });
      void this.loadBudgets();
    } catch (e: any) {
      this.notify(`${i18n.t('expenses.save_changes_failed')}: ${e.message || i18n.t('common.unknown_error')}`);
      // Some of them may have been saved
      void this.loadData(true, true);
    }
  }

  async bulkUpdateAccount(accountId: string) {
    if (!accountId) return;
    try {
      await api.post('/transactions/bulk-assign-account', {
        transactionIds: Array.from(this.selectedTransactions),
        accountId: accountId === 'unassigned' ? null : accountId,
      });
      this.selectedTransactions = new Set();
      await this.loadData(true, true);
    } catch (e: any) {
      this.notify(i18n.t('bulk_actions.assign_account_failed') + ': ' + e.message);
    }
  }

  /** Bills and subscriptions; the screen works without them if it fails. */
  @state() private recurring: RecurringOverview | null = null;
  /** The transaction being marked as recurring, as the editor's fields. */
  @state() private recurringDraft: RecurringDraft | null = null;
  /** The payment whose shop or person is being given a name. */
  @state() private naming: { transactionId: string } | null = null;

  private async loadRecurring() {
    try {
      this.recurring = await recurringApi.getOverview();
    } catch (e) {
      console.error('Failed to load recurring payments', e);
    }
  }

  /** How many suggestions wait, for the way to the Suggestions screen. */
  @state() private bankChecks: BankCheck[] = [];
  @state() private suggestionCount = 0;
  /** The suggested category of each transaction that has none. */
  @state() private suggested = byTransaction(null);

  /** Only for the reminder that a variable rate is about to be reviewed. */
  @state() private loans: Loan[] = [];

  private async loadLoans() {
    try {
      this.loans = await loansApi.getAll();
    } catch (e) {
      console.error('Failed to load the loans', e);
    }
  }

  /** What is not explained of the cash that was taken out. */
  @state() private wallets: CashWallet[] = [];

  private async loadCash() {
    try {
      this.wallets = (await cashApi.get()).wallets;
    } catch (e) {
      console.error('Failed to load the cash', e);
    }
  }

  private async loadAssets() {
    try {
      this.assets = await assetsApi.getAll();
    } catch (e) {
      console.error('Failed to load the home and valuables', e);
    }
  }

  private async loadBankChecks() {
    try {
      this.bankChecks = await bankCheckApi.getAll();
    } catch (e) {
      console.error('Failed to compare with the bank', e);
    }
  }

  /**
   * How far the accounts on show are from their bank now, or empty when they
   * match. Not the two figures next to it: ours is for the period on screen,
   * the bank's for today. Several accounts are counted, as their differences
   * added up would mean nothing.
   */
  private get bankDifference(): string {
    const shown = new Set(this.syncedAccounts.map((a: any) => a.id));
    const off = this.bankChecks.filter(c => c.balance.state === 'OFF' && shown.has(c.accountId));
    if (off.length > 1) return i18n.t('desktop.accounts_off', { n: off.length });
    return off.length ? i18n.t('desktop.off_by', { amount: this.money(off[0].balance.difference) }) : '';
  }

  private async loadSuggestions() {
    try {
      const suggestions = await suggestionsApi.getAll();
      this.suggestionCount = suggestions.total;
      this.suggested = byTransaction(suggestions);
    } catch (e) {
      console.error('Failed to load suggestions', e);
    }
  }

  /** What a row without a category would get, and why. */
  private suggestionFor(tx: any) {
    const found = tx.categoryId ? undefined : this.suggested.get(tx.id);
    const category = found && this.categories.find(c => c.id === found.categoryId);
    return found && category ? { ...found, category } : null;
  }

  /** Turns it down for this payee, not only for the row it was shown on. */
  private async rejectSuggestion(key: string) {
    const send = async (undo: boolean) => {
      try {
        await suggestionsApi.dismiss(key, undo);
      } catch (e: any) {
        this.notify(`${i18n.t('suggestions.save_failed')}: ${e.message}`);
      }
      await this.loadSuggestions();
    };
    await send(false);
    this.notify(i18n.t('suggestions.dismissed'), {
      label: i18n.t('suggestions.undo'),
      run: () => void send(true),
    });
  }

  /** After a category was chosen: offers it for the rest from that payee. */
  private async offerSimilar(txId: string) {
    const change = async (send: () => Promise<unknown>) => {
      try {
        await send();
      } catch (e: any) {
        this.notify(`${i18n.t('suggestions.save_failed')}: ${e.message}`);
      }
      await this.loadData(true, true);
    };
    const apply = () => change(async () => {
      const done = await suggestionsApi.applyToSimilar(txId);
      this.notify(countText('done_categorised', done.transactionIds.length), {
        label: i18n.t('suggestions.undo'),
        run: () => void change(() => suggestionsApi.undoCategories([done])),
      });
    });
    try {
      const { payee, transactionIds } = await suggestionsApi.similar(txId);
      if (!transactionIds.length) return;
      this.notify(countText('apply_similar', transactionIds.length, { payee }), {
        label: i18n.t('suggestions.apply'),
        run: () => void apply(),
      });
    } catch (e) {
      console.error('Failed to look for similar transactions', e);
    }
  }

  /** The recurring payment a transaction is one of, if any. */
  private recurringOf(tx: any) {
    return this.recurring?.payments.find(r => r.payments.some(p => p.id === tx.id));
  }

  private navigateToRecurring() {
    window.location.href = new URL(`${getAppBasePath(document.baseURI)}recurring`, window.location.origin).href;
  }

  async loadBalances() {
    this.balanceLoading = true;

    try {
      // One /settings read instead of per-key lookups: the aggregate bank
      // balance needs every linked account's `balance_verified_account_<id>`.
      // The opening balance comes from the API, which works it out the way
      // the Simulator does (starting balances set, else initial balances,
      // plus every transaction since). Unknown stays unknown: a failed read
      // shows "—" rather than a balance that starts from zero.
      const accountParam = this.selectedAccountId ? { accountId: this.selectedAccountId } : {};
      const [balData, allSettings, opening] = await Promise.all([
        api.get('/transactions/balance', accountParam),
        api.get('/settings').catch(() => []),
        api.get(`/monthly-balances/opening/${this.getPeriodStartDate()}`, accountParam).catch((e: unknown) => {
          console.error('Failed to load the opening balance', e);
          return null;
        }),
      ]);

      this.totalBalance = balData.total ?? balData.balance ?? 0;
      this.verifiedBalance = this.computeBankBalance(
        new Map<string, string>(
          (Array.isArray(allSettings) ? allSettings : []).map((setting: any) => [
            setting.key,
            setting.value,
          ]),
        ),
      );

      const balance = Number(opening?.balance);
      this.startingBalance = Number.isFinite(balance) ? balance : NaN;
    } catch (e) {
      console.error('Failed to load balances', e);
      this.startingBalance = NaN;
    } finally {
      this.balanceLoading = false;
    }
  }

  /**
   * The first day of what is on screen, which the system balance opens with:
   * the month, the year, the custom range's start (the very beginning when it
   * has none) or, for all time, the month of the latest transaction, the only
   * one that view's balance covers.
   */
  getPeriodStartDate(): string {
    switch (this.dateFilterMode) {
      case 'year':
        return `${this.year}-01-01`;
      case 'custom':
        return this.customStartDate || '1970-01-01';
      default: {
        const { year, month } = this.getBalanceReferenceMonthYear();
        return `${year}-${String(month).padStart(2, '0')}-01`;
      }
    }
  }

  getBalanceReferenceMonthYear() {
    if (this.dateFilterMode === 'all_time' && this.transactions.length > 0) {
      const latestTxDate = this.transactions
        .map((t: any) => new Date(t.date))
        .sort((a, b) => b.getTime() - a.getTime())[0];
      return {
        month: latestTxDate.getMonth() + 1,
        year: latestTxDate.getFullYear(),
      };
    }

    return { month: this.month, year: this.year };
  }

  getVerifiedBalanceSettingKey() {
    const accountKey = this.selectedAccountId || 'all';
    return `balance_verified_account_${accountKey}`;
  }

  readVerifiedSetting(settings: Map<string, string>, accountKey: string): number | null {
    const { year, month } = this.getBalanceReferenceMonthYear();
    const raw =
      settings.get(`balance_verified_account_${accountKey}`) ??
      settings.get(`balance_verified_${accountKey}_${year}_${month}`);
    if (raw === undefined || raw === null || raw === '') return null;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  /**
   * For a bank-linked selection, sum only what sync wrote per account. Manual
   * accounts are deliberately excluded so the figure means exactly "what the
   * bank says" - which is also why no discrepancy is offered in that mode.
   */
  computeBankBalance(settings: Map<string, string>): number {
    if (this.isBankSynced) {
      return this.syncedAccounts.reduce(
        (sum: number, account: any) => sum + (this.readVerifiedSetting(settings, account.id) ?? 0),
        0,
      );
    }
    return this.readVerifiedSetting(settings, this.selectedAccountId || 'all') ?? 0;
  }

  async handleStartingBalanceChange(e: any) {
    const newVal = parseFloat(e.target.value);
    if (isNaN(newVal)) return;

    this.startingBalance = newVal;
    const monthKey = `${this.year}-${String(this.month).padStart(2, '0')}`;
    const startBalanceKey = `starting_balance_all_${monthKey}`;
    try {
      if (this.selectedAccountId) {
        await api.post('/monthly-balances', {
          month: monthKey,
          balance: newVal,
          accountId: this.selectedAccountId,
        });
      } else {
        await api.post(`/settings/${startBalanceKey}`, { value: newVal.toString() });
      }
    } catch (e) {
      console.error('Failed to save monthly balance', e);
    }
  }

  getMonthKey(dateValue: string) {
    // Transaction dates are stored as UTC midnight; read them back in UTC so
    // the 1st of a month never lands in the previous month west of UTC.
    const date = new Date(dateValue);
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  }

  /**
   * The balance typed in or synced last. A card is set by what is owed on it,
   * which banks often report as a negative balance.
   */
  private get knownBalance(): number {
    const balance = this.verifiedBalance || 0;
    return this.isCredit ? Math.abs(balance) : balance;
  }

  /** Works the starting balances out from the real one right after a movement. */
  async setStartingBalanceFromTransaction(tx: any, anchorBalanceAfter: number) {
    this.balanceFrom = null;
    try {
      const allTxs = await api.get('/transactions', {
        filterMode: 'all_time',
        ...(this.selectedAccountId ? { accountId: this.selectedAccountId } : {}),
      });

      const sortedTxs = [...allTxs].sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
      const anchorIndex = sortedTxs.findIndex((item: any) => item.id === tx.id);
      if (anchorIndex === -1) {
        this.notify(i18n.t('expenses.set_from_movement_failed'));
        return;
      }

      const anchorMonth = this.getMonthKey(tx.date);
      const txUntilAnchorInMonth = sortedTxs.filter((item: any, index: number) => index <= anchorIndex && this.getMonthKey(item.date) === anchorMonth);
      const movementUntilAnchor = txUntilAnchorInMonth.reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);
      const anchorMonthStart = this.openingBalance(anchorBalanceAfter, movementUntilAnchor);

      const monthKeys = Array.from(new Set(sortedTxs
        .slice(anchorIndex)
        .map((item: any) => this.getMonthKey(item.date))))
        .sort();

      let rollingMonthStart = anchorMonthStart;
      for (const monthKey of monthKeys) {
        if (this.selectedAccountId) {
          await api.post('/monthly-balances', {
            month: monthKey,
            balance: rollingMonthStart,
            accountId: this.selectedAccountId,
          });
        } else {
          await api.post(`/settings/starting_balance_all_${monthKey}`, {
            value: rollingMonthStart.toString(),
          });
        }

        const monthlyNet = sortedTxs
          .filter((item: any) => this.getMonthKey(item.date) === monthKey)
          .reduce((sum: number, item: any) => sum + Number(item.amount || 0), 0);

        rollingMonthStart = this.closingBalance(rollingMonthStart, monthlyNet);
      }

      await this.loadData(true, true);
      this.notify(i18n.t('expenses.set_from_movement_done'));
    } catch (e: any) {
      console.error('Failed to set balances from movement', e);
      this.notify(`${i18n.t('expenses.set_from_movement_failed')}: ${e.message || i18n.t('common.unknown_error')}`);
    }
  }

  async saveNewCategory() {
    if (!this.categoryForm.name) {
      this.notify(i18n.t('expenses.category_name_required'));
      return;
    }

    try {
      const payload = {
        name: this.categoryForm.name,
        icon: this.categoryForm.icon,
        // color: this.categoryForm.color, // Color is optional/removed from UI
        type: this.categoryForm.type,
        parentId: this.categoryForm.parentId || null
      };
      await api.post('/categories', payload);
      this.showAddCategoryModal = false;
      this.categoryForm = { name: '', icon: '📁', color: '#006493', type: 'EXPENSE', parentId: '' };
      await this.loadData(true, true);
    } catch (e: any) {
      console.error('Failed to save category', e);
      this.notify(i18n.t('categories.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  get monthlyStats() {
    return calculateMonthlyStats(this.transactions, this.categories);
  }

  getPageSizeOptions() {
    const defaultSizes = [20, 50, 100, 200];
    const totalRows = this.filteredTransactions.length;
    const currentPageSize = Number(this.pageSize);
    const sizes = [
      ...defaultSizes,
      totalRows,
      currentPageSize,
    ].filter(size => Number.isFinite(size) && size > 0) as number[];
    return Array.from(new Set(sizes)).sort((a, b) => a - b);
  }

  isValidIsoDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    // Parse as UTC: comparing a local-midnight parse against the UTC date
    // string rejected every date in time zones east of UTC.
    const parsed = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return false;
    return parsed.toISOString().slice(0, 10) === value;
  }

  normalizeDateInput(value: string) {
    return value
      .trim()
      .replace(/[./\s]+/g, '-')
      .replace(/[^\d-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  async updateVerifiedBalance(e: any) {
    // Bank-linked accounts get their balance from sync; a manual write would be
    // clobbered on the next run, so the input is not rendered for them.
    if (this.isBankSynced) return;
    const newVal = parseFloat(e.target.value);
    if (isNaN(newVal)) return;

    this.verifiedBalance = newVal;
    const verifiedBalanceKey = this.getVerifiedBalanceSettingKey();

    try {
      await api.post(`/settings/${verifiedBalanceKey}`, { value: newVal.toString() });
    } catch (e) {
      console.error('Failed to save balance', e);
    }
  }

  async handleDescriptionBlur(e: any) {
    const desc = e.target.value;
    if (!desc || this.newTransaction.categoryId) return; // Don't overwrite if set

    try {
      const { categoryId } = await suggestionsApi.forDescription(desc);
      // Something may have been picked while this was on its way.
      if (categoryId && !this.newTransaction.categoryId) {
        this.newTransaction = { ...this.newTransaction, categoryId };
      }
    } catch (e) {
      console.error('Failed to get suggestion', e);
    }
  }

  compare(a: any, b: any, field: string, direction: 'asc' | 'desc') {
    let valA = a[field];
    let valB = b[field];

    if (field === 'categoryId') {
      const catA = this.categories.find(c => c.id === a.categoryId);
      const catB = this.categories.find(c => c.id === b.categoryId);
      valA = catA ? catA.name : '';
      valB = catB ? catB.name : '';
    }

    // Handle numeric fields (amount)
    if (field === 'amount') {
      valA = Number(valA) || 0;
      valB = Number(valB) || 0;
    }
    // Safe lowercasing for strings
    else if (typeof valA === 'string') {
      valA = valA.toLowerCase();
    }
    if (typeof valB === 'string' && field !== 'amount') {
      valB = valB.toLowerCase();
    }

    if (valA < valB) return direction === 'asc' ? -1 : 1;
    if (valA > valB) return direction === 'asc' ? 1 : -1;
    return 0;
  }

  toggleSort(field: string) {
    if (this.sortField === field) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDirection = 'asc';
    }
  }

  static styles = [css`
    :host { display: block; }

    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
    h1 { font: var(--md-sys-typescale-headline-medium); color: var(--md-sys-color-on-surface); margin: 0; }

    /* Filters: Outlined inputs */
    .filters { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    select, input {
        height: 36px;
        padding: 0 12px;
        border: 1px solid var(--md-sys-color-outline);
        border-radius: 4px;
        background-color: var(--md-sys-color-surface-container);
        color: var(--md-sys-color-on-surface);
        font-size: 14px;
        box-sizing: border-box;
        transition: border-color 0.2s;
    }
    input:focus, select:focus {
        border-color: var(--md-sys-color-primary);
        outline: 1px solid var(--md-sys-color-primary);
    }

    input[type="checkbox"] {
        accent-color: var(--md-sys-color-primary);
    }

    .form-group { margin-bottom: 16px; }
    label { display: block; margin-bottom: 8px; font: var(--md-sys-typescale-label-medium); color: var(--md-sys-color-on-surface-variant); }

    select option {
        background-color: var(--md-sys-color-surface-container) !important;
        color: var(--md-sys-color-on-surface) !important;
    }
    
    /* Target the dropdown list container for browsers that support it */
    select:not([multiple]):not([size]) {
        background-image: none;
    }
    
    /* Buttons: MD3 configurations */
    button {
        height: 36px;
        padding: 0 20px;
        border-radius: 18px; /* Stadium shape */
        border: none;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: background-image 0.2s, box-shadow 0.2s, background-color 0.2s;
    }
    
    /* Filled Button (Primary) */
    .btn-primary {
        background-color: var(--md-sys-color-primary);
        color: var(--md-sys-color-on-primary);
        box-shadow: 0 1px 2px rgba(0,0,0,0.12); /* Elevation 1 */
    }
    .btn-primary:hover {
        box-shadow: 0 1px 3px 1px rgba(0,0,0,0.15); /* Elevation 2 */
        background-image: linear-gradient(rgba(255,255,255,0.08), rgba(255,255,255,0.08));
    }
    
    /* Tonal Button (Secondary) */
    .btn-secondary {
        background-color: var(--md-sys-color-secondary-container);
        color: var(--md-sys-color-on-secondary-container);
    }
    .btn-secondary:hover {
        box-shadow: 0 1px 2px rgba(0,0,0,0.12);
        background-image: linear-gradient(rgba(29, 25, 43, 0.08), rgba(29, 25, 43, 0.08));
    }

    .btn-danger {
        background-color: var(--md-sys-color-error);
        color: var(--md-sys-color-on-error);
        width: 32px; height: 32px; padding: 0;
    }

    .action-buttons {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }

    .action-icon {
        width: 32px;
        height: 32px;
        min-width: 32px;
        padding: 0;
        border-radius: 16px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }

    /* Cards: Elevated */
    .card {
        background: var(--md-sys-color-surface-container-low);
        border-radius: var(--md-sys-shape-corner-medium);
        padding: 16px;
        box-shadow: 0 1px 3px 0 rgba(0,0,0,0.12), 0 1px 2px 0 rgba(0,0,0,0.24); /* Elevation 1 */
        margin-bottom: 16px;
        display: flex; gap: 20px; align-items: center;
        overflow: hidden; /* Prevent overflow causing scrollbars */
    }
    .card h2 { margin: 0; font: var(--md-sys-typescale-title-small); color: var(--md-sys-color-on-surface-variant); }
    .card .balance { font: var(--md-sys-typescale-display-small); color: var(--md-sys-color-on-surface); line-height: 1.2; margin-top: 4px; }
    
    /* Badges */
    .category-badge { display: inline-flex; align-items: center; gap: 0.5rem; padding: 6px 12px; border-radius: 8px; font: var(--md-sys-typescale-label-medium); color: white; }
    
    /* Table */
    .table-container { 
        overflow-x: auto; -webkit-overflow-scrolling: touch; 
        border-radius: var(--md-sys-shape-corner-large); 
        border: 1px solid var(--md-sys-color-outline-variant);
        background: var(--md-sys-color-surface);
    }
    table { width: 100%; min-width: 600px; border-collapse: separate; border-spacing: 0; background: var(--md-sys-color-surface); table-layout: auto; }
    th, td { padding: 6px 10px; text-align: left; border-bottom: 1px solid var(--md-sys-color-outline-variant); vertical-align: middle; position: relative; color: var(--md-sys-color-on-surface); font-size: 14px; }
    th { background: var(--md-sys-color-surface-container); font: var(--md-sys-typescale-title-small); color: var(--md-sys-color-on-surface-variant); text-transform: none; letter-spacing: 0.1px; font-size: 14px; font-weight: 500; }
    
    td { font: var(--md-sys-typescale-body-medium); }

    .resizer { position: absolute; right: 0; top: 0; height: 100%; width: 5px; background: transparent; cursor: col-resize; user-select: none; touch-action: none; }
    .resizer:hover, .resizing .resizer { background: var(--md-sys-color-primary); }
    tr:last-child td { border-bottom: none; }
    tr:nth-child(even) { background-color: var(--md-sys-color-surface-container-high); } /* Striped rows */
    tr:hover { background-color: var(--md-sys-color-surface-container-highest); }

    .amount { font-family: 'Roboto Mono', monospace; font-weight: 500; white-space: nowrap; }
    .amount.negative { color: var(--md-sys-color-on-surface); } /* Neutral for negative */
    .amount.positive { color: #16a34a; } /* Custom green for income still ok */
    
    .col-description { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 300px; }
    .col-date { white-space: nowrap; }
    .col-notes { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px; }

    .pagination-controls { display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-top: 12px; }
    .pagination-controls button { width: 32px; height: 32px; padding: 0; border-radius: 16px; min-width: 32px; }

    @media (max-width: 768px) {
        .header { flex-direction: column; align-items: flex-start; gap: 16px; }
        .filters { flex-wrap: wrap; width: 100%; gap: 12px; }
        .filters button, .filters select { flex-grow: 1; }
        .card { flex-wrap: wrap; gap: 16px !important; padding: 16px; }
        .card > div { flex: 1 1 auto; }
        .card .balance { font-size: 28px; }
        .col-description { max-width: 150px; } 
        .table-container {
            border-top-right-radius: 0;
            border-bottom-right-radius: 0;
            border-right: none;
            margin-right: -1rem; /* Bleed into the padding area */
        }
    }
    
    td.editable { cursor: pointer; position: relative; transition: background-color 0.2s; }
    td.editable:hover { background-color: var(--md-sys-color-surface-container-highest); }
    td.editable input, td.editable select { width: 100%; height: 100%; box-sizing: border-box; background: transparent; border: none; padding: 0; font: inherit; }
    td.editable input:focus, td.editable select:focus { outline: none; border-bottom: 2px solid var(--md-sys-color-primary); border-radius: 0; }
    td.editable filterable-select { display: block; }

    .modal-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
    .modal { background: var(--md-sys-color-surface-container-high); padding: 24px; border-radius: 28px; box-shadow: 0 4px 8px rgba(0,0,0,0.2); max-width: 400px; width: 100%; color: var(--md-sys-color-on-surface); }
    .modal h3 { font: var(--md-sys-typescale-headline-small); margin-top: 0; color: var(--md-sys-color-on-surface); margin-bottom: 16px; }
    .modal p { color: var(--md-sys-color-on-surface-variant); font: var(--md-sys-typescale-body-medium); margin-bottom: 24px; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; }

    .vertical-divider { width: 1px; height: 40px; background: var(--md-sys-color-outline-variant); }
    .amount-input { font: var(--md-sys-typescale-headline-medium); color: var(--md-sys-color-on-surface); border: none; border-bottom: 1px solid var(--md-sys-color-outline); width: 140px; padding: 4px; outline: none; background: transparent; height: auto; }
    .amount-input:focus { border-bottom: 2px solid var(--md-sys-color-primary); }
    .alert-error { margin-left: auto; padding: 1rem; background: var(--md-sys-color-error-container); border-radius: 8px; color: var(--md-sys-color-on-error-container); display: flex; align-items: center; gap: 1rem; }
    .alert-success { margin-left: auto; padding: 1rem; background: #dcfce7; border-radius: 8px; color: #14532d; display: flex; align-items: center; gap: 1rem; }

    emoji-picker {
        position: relative;
        width: 350px;
        height: 300px;
        margin-top: 8px;
        --emoji-size: 1.5rem;
        background: var(--md-sys-color-surface-container-high);
        border: 1px solid var(--md-sys-color-outline-variant);
        border-radius: 8px;
    }

    /* ---------- mobile ---------- */

    .x-screen {
      display: flex;
      flex-direction: column;
      min-height: calc(100dvh - 64px - env(safe-area-inset-bottom, 0px));
    }

    .x-summary {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 4px 0;
    }
    .x-recurring { max-width: 100%; flex-shrink: 0; }
    .x-recurring > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .x-summary-label { font: 500 12px/16px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .x-summary-net { font: 500 20px/28px 'Roboto', sans-serif; }
    .x-summary-right {
      text-align: right;
      border: none;
      background: none;
      padding: 0;
      cursor: pointer;
      color: inherit;
      font: inherit;
    }
    .x-summary-diff { font: 500 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-error); }

    /* Reserve room for the FAB so no row sits underneath it.
       flex: 1 0 auto grows into spare space without shrinking the rows. */
    .x-list { padding-bottom: 88px; flex: 1 0 auto; }

    .x-date-header {
      position: sticky;
      top: 0;
      z-index: 1;
      margin: 0 -16px;
      padding: 8px 16px 4px;
      background: var(--md-sys-color-surface);
      font: 500 12px/16px 'Roboto', sans-serif;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--md-sys-color-outline);
    }

    .x-row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 64px;
      padding: 12px 16px;
      margin: 0 -16px;
      width: calc(100% + 32px);
      box-sizing: border-box;
      border: none;
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
      background: none;
      text-align: left;
      color: inherit;
      font: inherit;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .x-row.highlight { background: var(--md-sys-color-surface-container); }
    /* Bank sync: not booked by the bank yet */
    .pending-chip {
      display: inline-block;
      vertical-align: 1px;
      margin-right: 6px;
      padding: 0 6px;
      border-radius: 6px;
      border: 1px dashed var(--md-sys-color-outline);
      color: var(--md-sys-color-on-surface-variant);
      font: 500 11px/16px 'Roboto', sans-serif;
      letter-spacing: 0.02em;
    }
    .pending-chip.mark { border-style: solid; }
    .amount-pending { opacity: 0.7; font-style: italic; }
    .x-asset { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin-top: 12px; font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .x-asset > span { white-space: nowrap; }
    .x-asset > select { width: auto; min-width: 0; max-width: 320px; }
    .x-asset > select.m-field { flex: 1 1 220px; max-width: none; }
    .x-mark { display: flex; align-items: flex-start; gap: 10px; margin-top: 12px; font: 400 14px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); cursor: pointer; }
    .x-mark input { flex-shrink: 0; width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--md-sys-color-primary); }
    .x-mark .hint { display: block; font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); text-wrap: pretty; }
    .x-payee { display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; margin-top: 12px; font: 400 13px/18px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .x-payee .bank { flex-basis: 100%; overflow-wrap: anywhere; }
    .x-payee a, .x-payee button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      min-height: 32px;
      padding: 0;
      border: none;
      background: none;
      color: var(--md-sys-color-primary);
      font: 500 13px/18px 'Roboto', sans-serif;
      text-align: start;
      text-decoration: none;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    .x-payee a:hover, .x-payee button:hover { text-decoration: underline; }
    .m-sheet .x-payee, .x-sheet-header + .x-payee { margin: -4px 0 4px; }
    @media (max-width: 600px) { .x-payee a, .x-payee button { min-height: 44px; } }
    .x-pending-note {
      margin: 0 0 12px;
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .x-row-main { flex: 1; min-width: 0; }
    .x-row-desc {
      font: var(--md-sys-typescale-body-large);
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .x-row-cat {
      font: 500 13px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .x-suggestion {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 2px;
    }
    .x-suggestion-name {
      font: italic 500 13px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-primary);
    }
    .x-accept {
      height: 32px;
      padding: 0 12px;
      border: none;
      border-radius: 16px;
      background: var(--md-sys-color-primary);
      color: var(--md-sys-color-on-primary);
      font: 500 13px/16px 'Roboto', sans-serif;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .x-avatar-suggest {
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
      font: 500 18px/1 'Roboto', sans-serif;
    }

    /* bulk select */
    .x-bulk-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: -12px -16px 0;
      padding: 4px 8px;
      min-height: 56px;
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    .x-bulk-bar .m-icon-btn { color: inherit; width: 48px; height: 48px; }
    .x-bulk-title { flex: 1; font: 500 18px/24px 'Roboto', sans-serif; }
    .x-bulk-action {
      background: none;
      border: none;
      color: inherit;
      font: 500 14px/20px 'Roboto', sans-serif;
      cursor: pointer;
      padding: 0 12px;
    }
    .x-check {
      width: 40px;
      height: 40px;
      border-radius: 20px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      box-sizing: border-box;
      border: 2px solid var(--md-sys-color-outline);
    }
    .x-check.on {
      background: var(--md-sys-color-primary);
      color: var(--md-sys-color-on-primary);
      border-color: var(--md-sys-color-primary);
    }
    .x-bulk-actions {
      position: sticky;
      bottom: 0;
      display: flex;
      gap: 12px;
      margin: 8px -16px 0;
      padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
      /* The handoff names #001e30, which is the light palette's
         on-primary-container; primary-container is the equivalent deep blue in
         the dark palette and stays sane when the theme flips. */
      background: var(--md-sys-color-primary-container);
      border-top: 1px solid var(--md-sys-color-outline-variant);
    }

    /* transaction sheet */
    .x-sheet-header {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .x-sheet-header .m-avatar { width: 44px; height: 44px; border-radius: 22px; font-size: 20px; }
    .x-sheet-desc { font: 500 18px/24px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface); }
    .x-sheet-meta { font: 400 13px/20px 'Roboto', sans-serif; color: var(--md-sys-color-on-surface-variant); }
    .x-cat-row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 56px;
      padding: 0 12px;
      border: none;
      border-radius: 12px;
      background: none;
      width: 100%;
      box-sizing: border-box;
      text-align: left;
      color: var(--md-sys-color-on-surface);
      font: var(--md-sys-typescale-body-large);
      cursor: pointer;
    }
    .x-cat-row.selected {
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    .x-cat-row.child { padding-left: 32px; }

    .x-recon-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-height: 52px;
      border-bottom: 1px solid var(--md-sys-color-surface-container-highest);
    }

    /* skeletons */
    .x-skeleton-row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 64px;
      padding: 12px 0;
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
    }
    .x-skeleton-main { flex: 1; display: flex; flex-direction: column; gap: 8px; }

    /* ---------- desktop ---------- */

    /* Anchored popovers replace the phone's bottom sheets: account picker,
       period picker, the filter panel and the category dropdown. */
    .dx-anchor { position: relative; display: flex; flex-shrink: 0; }
    .dx-pop {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      z-index: 20;
      min-width: 240px;
      padding: 8px;
      background: var(--md-sys-color-surface-container-lowest);
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 12px;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.2);
      box-sizing: border-box;
    }
    .dx-pop.right { left: auto; right: 0; }
    .dx-pop.wide { min-width: 320px; }
    .dx-pop-list { max-height: 268px; overflow-y: auto; }
    .dx-pop-row {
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
    .dx-pop-row:hover { background: var(--md-sys-color-surface-container); }
    .dx-pop-row.selected {
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    .dx-pop-row.child { padding-left: 26px; }
    .dx-pop-search {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 38px;
      padding: 0 10px;
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
      margin-bottom: 4px;
    }
    .dx-pop-search .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .dx-pop-search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      outline: none;
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
    }
    .dx-pop-title {
      font: 500 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      padding: 4px 10px 8px;
    }
    .dx-month-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 0 6px 6px; }
    .dx-month {
      height: 36px;
      border-radius: 8px;
      background: var(--md-sys-color-surface-container);
      color: var(--md-sys-color-on-surface);
      font: 400 13px/18px 'Roboto', sans-serif;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .dx-month.selected { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
    .dx-month.future { color: var(--md-sys-color-outline); }
    .dx-year-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 6px 6px;
      font: 500 14px/20px 'Roboto', sans-serif;
    }

    /* The category cell doubles as a one-click editor, as the row expand does
       for everything else. */
    .dx-cat-cell {
      position: relative;
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      height: 100%;
      margin-right: 12px;
      padding: 0 8px;
      border-radius: 8px;
      box-sizing: border-box;
      cursor: pointer;
      background: none;
      font: inherit;
      color: inherit;
      text-align: left;
    }
    .dx-cat-cell:hover { background: var(--md-sys-color-surface-container-highest); }
    .dx-cat-name {
      font: 400 14px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dx-cat-empty {
      font: italic 400 14px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-outline);
    }
    .dx-suggestion {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      padding: 0 4px 0 10px;
      border-radius: 13px;
      background: var(--md-sys-color-tertiary-container);
      color: var(--md-sys-color-on-tertiary-container);
      font: 500 12px/16px 'Roboto', sans-serif;
      white-space: nowrap;
      max-width: 100%;
    }
    .dx-suggestion > span:first-child { overflow: hidden; text-overflow: ellipsis; }
    .dx-suggestion button { display: inline-flex; padding: 0; }
    .dx-accept { color: var(--pf-positive); }
    .dx-reject { color: var(--md-sys-color-outline); }
  `, mobileUI, desktopUI];

  async firstUpdated() {
    const storedCurrency = localStorage.getItem('priperfin_currency');
    if (storedCurrency) this.currency = storedCurrency;

    const storedDensity = localStorage.getItem('priperfin_row_density');
    if (storedDensity === 'compact' || storedDensity === 'comfortable') {
      this.density = storedDensity;
    }

    const storedGroupLevel = localStorage.getItem('priperfin_budget_group_level');
    if (storedGroupLevel === 'parent' || storedGroupLevel === 'sub') {
      this.budgetGroupLevel = storedGroupLevel;
    }

    this.loadFiltersFromURL();
    const wanted = new URLSearchParams(window.location.search).get('tx');
    await this.loadData();
    if (wanted) await this.openTransaction(wanted);
  }

  /** What was typed here, in every year instead of the one on screen. */
  private searchAllYears() {
    if (!this.filterText.trim()) return;
    const path = `${getAppBasePath(document.baseURI)}${searchLink(this.filterText)}`;
    window.location.href = new URL(path, window.location.origin).href;
  }

  /** Opens one by itself, for a link to it from the search over all years. */
  private async openTransaction(id: string) {
    const rows = this.filteredTransactions;
    const index = rows.findIndex((t) => t.id === id);
    if (index < 0) return;
    if (this.isMobile) {
      this.openTransactionSheet(rows[index]);
      return;
    }
    this.currentPage = Math.floor(index / this.pageSize) + 1;
    if (this.openRowId !== id) this.toggleRow(rows[index]);
    await this.updateComplete;
    this.renderRoot.querySelector('.d-row.open')?.scrollIntoView({ block: 'center' });
  }

  loadFiltersFromURL() {
    const params = new URLSearchParams(window.location.search);
    
    if (params.has('mode')) {
      this.dateFilterMode = params.get('mode') as DateFilterMode;
    }
    if (params.has('month')) {
      this.month = parseInt(params.get('month')!);
    }
    if (params.has('year')) {
      this.year = parseInt(params.get('year')!);
    }
    if (params.has('startDate')) {
      this.customStartDate = params.get('startDate')!;
    }
    if (params.has('endDate')) {
      this.customEndDate = params.get('endDate')!;
    }
    if (params.has('accountId')) {
      this.selectedAccountId = params.get('accountId')!;
    }
    if (params.has('categoryId')) {
      this.filterCategoryId = params.get('categoryId')!;
    }
  }

  updateURL() {
    const params = new URLSearchParams();
    
    params.set('mode', this.dateFilterMode);
    
    if (this.dateFilterMode === 'month') {
      params.set('month', this.month.toString());
      params.set('year', this.year.toString());
    } else if (this.dateFilterMode === 'year') {
      params.set('year', this.year.toString());
    } else if (this.dateFilterMode === 'custom') {
      if (this.customStartDate) params.set('startDate', this.customStartDate);
      if (this.customEndDate) params.set('endDate', this.customEndDate);
    }
    
    if (this.selectedAccountId) {
      params.set('accountId', this.selectedAccountId);
    }
    
    if (this.filterCategoryId) {
      params.set('categoryId', this.filterCategoryId);
    }
    
    const newURL = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState({}, '', newURL);
  }

  updated(changedProperties: Map<string, any>) {
    super.updated(changedProperties);

    if (this.isMobile) this.setupInfiniteScroll();

    // Restore scroll position if preserved
    if (this._preservedScrollY !== null) {
      const scrollTarget = this._preservedScrollY;
      console.log('[ViewExpenses] Restoring scroll to:', scrollTarget);

      // Use multiple RAFs and setTimeout to ensure DOM is fully settled
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTimeout(() => {
            window.scrollTo(0, scrollTarget);
            console.log('[ViewExpenses] Scroll restored. Current scrollY:', window.scrollY);
          }, 10);
        });
      });
      this._preservedScrollY = null;
    }
  }

  renderAddCategoryModal() {
    if (!this.showAddCategoryModal) return '';
    return html`
        <div class="modal-overlay" @click="${() => this.showAddCategoryModal = false}">
            <div class="modal" @click="${(e: Event) => e.stopPropagation()}" style="max-width: 450px;">
                <h3>${i18n.t('settings.new_category')}</h3>
                <div style="display: grid; gap: 1rem;">
                    <div class="form-group">
                        <label>${i18n.t('settings.type')}</label>
                        <select .value="${this.categoryForm.type}" 
                            @change="${(e: any) => this.categoryForm = { ...this.categoryForm, type: e.target.value }}">
                            <option value="EXPENSE">${i18n.t('settings.expense_categories')}</option>
                            <option value="GOAL">${i18n.t('settings.goal_categories')}</option>
                            <option value="INCOME">${i18n.t('expenses.filter_income')}</option>
                        </select>
                    </div>

                    <div class="form-group">
                        <label>${i18n.t('settings.category_name')}</label>
                        <input type="text" placeholder="${i18n.t('categories.name_placeholder')}" .value="${this.categoryForm.name}" 
                            @input="${(e: any) => this.categoryForm = { ...this.categoryForm, name: e.target.value }}" />
                    </div>

                    <div class="form-group">
                        <label>${i18n.t('settings.parent_group')}</label>
                        <select .value="${this.categoryForm.parentId}" 
                            @change="${(e: any) => this.categoryForm = { ...this.categoryForm, parentId: e.target.value }}">
                            <option value="">${i18n.t('desktop.top_level')}</option>
                            ${this.categories.filter(c => !c.parentId && (c.type === this.categoryForm.type || !c.type)).map(c => html`
                                <option value="${c.id}">${c.icon} ${c.name}</option>
                            `)}
                        </select>
                    </div>
                    
                    <div style="display: flex; gap: 1rem;">
                        <div class="form-group">
                            <label>${i18n.t('settings.icon')}</label>
                            <div style="position: relative;">
                                <div style="display: flex; gap: 0.5rem; align-items: center;">
                                    <input type="text" placeholder="Emoji" style="width: 60px; text-align: center;" .value="${this.categoryForm.icon}" 
                                        @input="${(e: any) => this.categoryForm = { ...this.categoryForm, icon: e.target.value }}" />
                                    <button type="button" @click="${() => this.showEmojiPicker = !this.showEmojiPicker}" title="${i18n.t('common.pick_emoji')}">😀</button>
                                </div>
                                ${this.showEmojiPicker ? html`
                                    <div style="position: absolute; z-index: 2000; bottom: 100%; left: 0; margin-bottom: 8px;">
                                        <div style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 1000;" @click="${() => this.showEmojiPicker = false}"></div>
                                        <emoji-picker data-source="${EMOJI_DATA}" style="position: relative; z-index: 1001;" @click="${(e: Event) => e.stopPropagation()}" @emoji-click="${(e: any) => {
          console.log('Expense Emoji clicked:', e.detail);
          this.categoryForm = { ...this.categoryForm, icon: e.detail.unicode };
          this.showEmojiPicker = false;
        }}"></emoji-picker>
                                    </div>
                                ` : ''}
                            </div>
                        </div>
                        
                        <!-- Color input removed -->
                    </div>
                </div>
                <div class="modal-actions" style="margin-top: 1rem;">
                    <button class="btn-secondary" @click="${() => this.showAddCategoryModal = false}">${i18n.t('common.cancel')}</button>
                    <button class="btn-primary" @click="${this.saveNewCategory}">${i18n.t('common.save')}</button>
                </div>
            </div>
        </div>
      `;
  }

  /** Counts the loads, so that what an earlier one brings is not shown after a later one. */
  private loads = 0;
  /** Counts edits as they are shown and again once saved, see `edit`. */
  private edits = 0;
  private extrasTimer?: number;

  /**
   * In the background what is there stays on screen until it is replaced, for
   * after an edit. What the screen adds to the transactions then follows once
   * the user pauses.
   */
  async loadData(preserveScroll = false, isBackground = false) {
    const load = ++this.loads;
    const scrollPos = window.scrollY;
    if (!isBackground) this.loading = true;
    this.updateURL(); // Save filters to URL
    try {
      // Build query params based on filter mode
      const txQuery: any = { filterMode: this.dateFilterMode };

      switch (this.dateFilterMode) {
        case 'month':
          txQuery.month = this.month;
          txQuery.year = this.year;
          break;
        case 'year':
          txQuery.year = this.year;
          break;
        case 'custom':
          if (this.customStartDate) txQuery.startDate = this.customStartDate;
          if (this.customEndDate) txQuery.endDate = this.customEndDate;
          break;
        case 'all_time':
          // No date params
          break;
      }

      if (this.selectedAccountId) {
        txQuery.accountId = this.selectedAccountId;
      }

      // Fetch data independently to prevent one failure from blocking others
      const ask = () => Promise.allSettled([
        api.get('/transactions', txQuery),
        api.get('/categories'),
        api.get('/accounts'),
        api.get('/cost-objects')
      ]);
      let edits: number;
      let answers: Awaited<ReturnType<typeof ask>>;
      do {
        edits = this.edits;
        answers = await ask();
        if (load !== this.loads) return;
        // Edited meanwhile: the list may be from before that
      } while (edits !== this.edits);
      const [txsResult, catsResult, acctsResult, costObjsResult] = answers;

      if (txsResult.status === 'fulfilled') {
        this.transactions = txsResult.value;

        // Default the page size to the total row count so all rows show on one
        // page, until the user picks a specific size from the menu.
        if (!this._userChosePageSize) {
          const totalRows = this.filteredTransactions.length;
          if (totalRows > 0) {
            this.pageSize = totalRows;
            this.currentPage = 1;
          }
        }
      } else {
        console.error('Failed to load transactions', txsResult.reason);
        this.notify(i18n.t('expenses.load_failed'));
      }

      if (catsResult.status === 'fulfilled') this.categories = catsResult.value;
      if (acctsResult.status === 'fulfilled') this.accounts = acctsResult.value;
      if (costObjsResult.status === 'fulfilled') this.costObjects = costObjsResult.value;

      await Promise.all([this.loadBalances(), this.loadBudgets()]);
      if (load !== this.loads) return;
      if (isBackground) this.loadExtrasSoon();
      else this.loadExtras();

      // Load cost object breakdown for credit accounts
      if (this.selectedAccountId && this.isCredit) {
        this.costObjectBreakdown = await api.get('/reports/cost-object-breakdown', {
          accountId: this.selectedAccountId
        });
      } else {
        this.costObjectBreakdown = [];
      }

      // Calculate and update totalBalance to match monthly ending balance
      // This will use the already loaded this.transactions and this.categories.
      // An opening balance that could not be worked out (NaN) leaves the total
      // unknown, shown as "—", instead of the period's net alone.
      const { year: balanceYear, month: balanceMonth } = this.getBalanceReferenceMonthYear();
      const periodNet = this.dateFilterMode === 'all_time'
        ? this.transactions
          .filter((t: any) => {
            const txDate = new Date(t.date);
            return txDate.getUTCFullYear() === balanceYear && txDate.getUTCMonth() + 1 === balanceMonth;
          })
          .reduce((sum: number, t: any) => sum + Number(t.amount || 0), 0)
        : this.transactions.reduce((sum: number, t: any) => sum + Number(t.amount || 0), 0);
      const monthlyEndingBalance = this.closingBalance(this.startingBalance, periodNet);
      this.totalBalance = monthlyEndingBalance;

      if (preserveScroll) {
        await this.updateComplete;
        // Use double RAF to ensure DOM is fully painted
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            window.scrollTo(0, scrollPos);
          });
        });
      }
    } catch (e) {
      console.error('Failed to load data', e);
    } finally {
      // Also when this one took over from one that was not in the background
      if (load === this.loads) this.loading = false;
    }
  }

  /**
   * What the screen adds to the transactions. Asked for once those are there:
   * the server does one thing at a time and a browser sends only a few
   * requests at once, so before them these would keep the list waiting.
   */
  private loadExtras() {
    window.clearTimeout(this.extrasTimer);
    void this.loadRecurring();
    void this.loadSuggestions();
    void this.loadBankChecks();
    void this.loadLoans();
    void this.loadCash();
    void this.loadAssets();
  }

  /**
   * The same after an edit. Working them out again keeps the server busy for a
   * while, and with it the next edit, so they wait until the user pauses.
   */
  private loadExtrasSoon() {
    window.clearTimeout(this.extrasTimer);
    this.extrasTimer = window.setTimeout(() => this.loadExtras(), EXTRAS_AFTER_MS);
  }

  /**
   * Shows other fields of some transactions at once and then saves them. What
   * cannot be saved goes back to what it was, and the error to the caller.
   */
  private async edit(ids: string[], fields: (tx: any) => Record<string, unknown>, save: () => Promise<unknown>) {
    const were = new Map<string, Record<string, unknown>>();
    const show = (change: (tx: any) => Record<string, unknown> | undefined) => {
      this.edits++;
      const changed = (tx: any) => ({ ...tx, ...change(tx) });
      this.transactions = this.transactions.map(tx => (ids.includes(tx.id) ? changed(tx) : tx));
      if (this.sheetTx && ids.includes(this.sheetTx.id)) this.sheetTx = changed(this.sheetTx);
    };
    show(tx => {
      const now = fields(tx);
      were.set(tx.id, Object.fromEntries(Object.keys(now).map(field => [field, tx[field]])));
      return now;
    });
    try {
      await save();
      this.edits++;
      this.loadExtrasSoon();
    } catch (e) {
      show(tx => were.get(tx.id));
      throw e;
    }
  }

  /** Takes transactions off the screen at once and then deletes them. */
  private async deleteAll(ids: string[]) {
    const were = this.transactions;
    this.edits++;
    this.transactions = were.filter(tx => !ids.includes(tx.id));
    try {
      for (const id of ids) await api.delete(`/transactions/${id}`);
    } catch (e) {
      this.transactions = were;
      throw e;
    } finally {
      this.edits++;
      // Also the other side of a transfer, what is left in a wallet, balances
      void this.loadData(true, true);
    }
  }

  /**
   * The period's budgets. The server works them out because they depend on more
   * than the transactions on screen: what earlier months left over, and for a
   * yearly budget the rest of the year.
   */
  private async loadBudgets() {
    if (!this.canCompareBudget) {
      this.budgetReport = null;
      return;
    }
    const params: Record<string, unknown> = { filterMode: this.dateFilterMode, year: this.year };
    if (this.dateFilterMode === 'month') params.month = this.month;
    if (this.selectedAccountId) params.accountId = this.selectedAccountId;
    try {
      this.budgetReport = await budgetsApi.getReport(params);
    } catch (e) {
      console.error('Failed to load budgets', e);
      this.budgetReport = null;
    }
  }

  async updateCategory(txId: string, chosen: string | null) {
    const categoryId = chosen === 'uncategorized' ? null : chosen || null;
    try {
      await this.edit([txId], () => ({ categoryId }), () => api.patch(`/transactions/${txId}`, { categoryId }));
      void this.loadBudgets();
      if (categoryId) await this.offerSimilar(txId);
    } catch (e: any) {
      console.error('Failed to update category', e);
      this.notify(`${i18n.t('suggestions.save_failed')}: ${e.message}`);
    }
  }

  async deleteTransaction(id: string) {
    this.transactionToDelete = id;
  }

  async confirmDelete() {
    if (!this.transactionToDelete) return;
    const id = this.transactionToDelete;
    this.transactionToDelete = null;
    try {
      await this.deleteAll([id]);
    } catch (e: any) {
      console.error('Failed to delete transaction', e);
      this.notify(i18n.t('expenses.delete_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  async unlinkTransfer(tx: any) {
    const { id, investment, loan } = tx;
    const confirmed = await this.askConfirm(
      investment ? i18n.t('investments.unlink_confirm', { name: investment.name })
        : loan ? i18n.t('loans.unlink_confirm', { name: loan.name })
        : i18n.t('transfers.unlink_confirm'),
      this.unlinkLabel(tx),
    );
    if (!confirmed) return;

    try {
      if (investment) await investmentsApi.removePayment(investment.id, id);
      else if (loan) await loansApi.removePayment(loan.id, id);
      else await api.post(`/transactions/${id}/unlink-transfer`, {});
      this.sheetTx = null;
      this.openRowId = null;
      this.notify(i18n.t('common.saved'));
      await this.loadData(true, true);
    } catch (e: any) {
      console.error('Failed to unlink transfer', e);
      this.notify(i18n.t('transfers.unlink_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  openSplitModal(transaction: any) {
    this.splitTransaction = transaction;
    this.showSplitModal = true;
  }

  closeSplitModal() {
    this.showSplitModal = false;
    this.splitTransaction = null;
  }

  async handleSplitSave(e: CustomEvent<{ ruleId: string | null }>) {
    this.closeSplitModal();
    this.earlierRule = e.detail.ruleId;
    await this.loadData(true, true);
  }

  async handleWizardImport(e: CustomEvent) {
    const { result } = e.detail;
    console.log('[View Expenses] Import result:', result);

    const count = result.count ?? result.newCount ?? 0;
    this.notify(i18n.t(count === 1 ? 'expenses.imported_one' : 'expenses.imported', { n: count }));
    await this.loadData(true, true);
  }

  async handleBankSync() {
    this.bankSyncing = true;
    try {
      const result = await bankSyncApi.syncTransactions(this.selectedAccountId || undefined);
      const newCount = result?.newCount ?? 0;
      const duplicateCount = result?.duplicateCount ?? 0;
      const expiredAcc = result?.accountsSynced?.find((a: any) => a.status === 'EXPIRED');
      const errorAcc = result?.accountsSynced?.find((a: any) => a.status === 'ERROR');

      if (expiredAcc) {
        this.notify(`⚠️ ${expiredAcc.accountName}: ${i18n.t(expiredAcc.reason === 'REVOKED' ? 'bank_sync.sync_revoked_warning' : 'bank_sync.sync_expired_warning')}`);
      } else if (errorAcc && newCount === 0 && duplicateCount === 0) {
        this.notify(`⚠️ ${errorAcc.accountName}: ${errorAcc.message ? translateServerError(errorAcc.message) : i18n.t('bank_sync.sync_failed')}`);
      } else {
        const msg = i18n.t('bank_sync.sync_success')
          .replace('{newCount}', String(newCount))
          .replace('{duplicateCount}', String(duplicateCount));
        this.notify(msg);
      }
      await this.loadData(true, true);
    } catch (e: any) {
      console.error('Bank sync failed', e);
      this.notify(i18n.t('bank_sync.sync_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    } finally {
      this.bankSyncing = false;
    }
  }

  // Helper to handle select change
  async handleCategoryChange(e: Event, tx: any) {
    await this.updateCategory(tx.id, (e.target as HTMLSelectElement).value);
  }

  async createTransaction() {
    try {
      if (this.transactionMode === 'transfer') {
        if (!this.transferForm.fromAccountId || !this.transferForm.toAccountId) {
          this.notify(i18n.t('transfers.choose_accounts'));
          return;
        }
        if (this.transferForm.fromAccountId === this.transferForm.toAccountId) {
          this.notify(i18n.t('transfers.same_account_error'));
          return;
        }
        if (!this.transferForm.amount || this.transferForm.amount <= 0) {
          this.notify(i18n.t('expenses.validation_amount'));
          return;
        }
        await api.post('/transactions/transfer', {
          date: new Date(this.transferForm.date).toISOString(),
          fromAccountId: this.transferForm.fromAccountId,
          toAccountId: this.transferForm.toAccountId,
          amount: Math.abs(this.transferForm.amount),
          description: this.transferForm.description || undefined,
          notes: this.transferForm.notes || undefined,
        });
        this.showAddForm = false;
        this.transferForm = {
          date: new Date().toISOString().split('T')[0],
          fromAccountId: this.selectedAccountId || '',
          toAccountId: '',
          amount: 0,
          description: '',
          notes: '',
        };
        await this.loadData(true, true);
        return;
      }

      let amount = this.newTransaction.amount;
      if (this.transactionMode === 'expense' && amount > 0) {
        amount = -amount;
      } else if (this.transactionMode === 'income' && amount < 0) {
        amount = Math.abs(amount);
      }

      await api.post('/transactions', {
        ...this.newTransaction,
        amount,
        date: new Date(this.newTransaction.date).toISOString(),
        // The DTO validates these as UUIDs unless they are null or absent,
        // so empty strings from the form have to be normalised away
        categoryId: this.newTransaction.categoryId || null,
        costObjectId: this.newTransaction.costObjectId || null,
        accountId: this.selectedAccountId || null
      });
      this.showAddForm = false;
      this.newTransaction = { date: new Date().toISOString().split('T')[0], description: '', amount: 0, categoryId: '', costObjectId: '', notes: '', exceptional: false };
      await this.loadData(true, true);
    } catch (e: any) {
      console.error('Failed to create transaction', e);
      this.notify(i18n.t('expenses.create_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
    }
  }

  /**
   * Writes one field of one transaction, and offers the category for the rest
   * from that payee when one was set. Shared by the inline row expand and
   * the mobile transaction sheet.
   */
  async saveField(id: string, field: string, value: any) {
    if (value === null || value === undefined) return;

    try {
      const payload: any = {};
      let localValue: any = value;

      if (field === 'date') {
        payload[field] = new Date(value).toISOString();
        localValue = payload[field];
      } else if (field === 'amount') {
        payload[field] = parseFloat(value);
        localValue = payload[field];
      } else if (field === 'categoryId' && (value === 'uncategorized' || value === '')) {
        payload[field] = null;
        localValue = null;
      } else if (field === 'costObjectId' && value === '') {
        payload[field] = null;
        localValue = null;
      } else {
        payload[field] = value;
      }

      await this.edit([id], () => ({ [field]: localValue }), () => api.patch(`/transactions/${id}`, payload));
      this._preservedScrollY = null;

      if (field === 'date' || field === 'amount') {
        // Also the order, the balances and the other side of a transfer
        void this.loadData(true, true);
      } else if (field === 'categoryId') {
        void this.loadBudgets();
        if (localValue) void this.offerSimilar(id);
      }
    } catch (e: any) {
      console.error('Failed to save field', e);
      this.notify(i18n.t('expenses.save_changes_failed') + ': ' + (e.message || JSON.stringify(e)));
      this._preservedScrollY = null;
    }
  }

  openCreateRuleModal(transaction: any) {
      this.ruleTransaction = transaction;
      this.showRuleModal = true;
  }

  async handleRuleSave(e: CustomEvent) {
      try {
          // Create the rule
          const rule = await api.post('/rules', e.detail);
          
          // What divides payments: the user picks which earlier ones
          if (e.detail.parts) this.earlierRule = rule.id;
          // Ask if user wants to apply to historical transactions
          else if (await this.askConfirm(i18n.t('rules.rule_created'), i18n.t('rules.apply_rule'))) {
              try {
                  const result = await api.post(`/rules/${rule.id}/apply`, {});
                  const count = result.matchCount || result.matched || 0;
                  if (count > 0) {
                      this.notify(i18n.t('rules.rule_applied_count').replace('{count}', count.toString()));
                  } else {
                      this.notify(i18n.t('rules.no_matches'));
                  }
              } catch (err) {
                  console.error('Failed to apply rule', err);
                  this.notify(i18n.t('rules.errors.apply_failed'));
              }
          }
          
          this.showRuleModal = false;
          await this.loadData(true, true);
      } catch (e: any) {
          console.error(e);
          this.notify(i18n.t('rules.errors.save_failed') + ': ' + e.message);
      }
  }


  // ==================================================================
  // Mobile layout
  // ==================================================================

  private get symbol() {
    return currencySymbol(this.currency);
  }

  private money(value: number, decimals = 2): string {
    return `${this.symbol}${Math.abs(value).toLocaleString(i18n.getLocale(), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  }

  // ---- period stepper ----

  /** The stepper's centre label for the active period. */
  periodLabel(): string {
    switch (this.dateFilterMode) {
      case 'month': {
        const name = new Date(this.year, this.month - 1, 1)
          .toLocaleString(i18n.getLocale(), { month: 'long' });
        return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${this.year}`;
      }
      case 'year':
        return String(this.year);
      case 'custom':
        return this.customStartDate && this.customEndDate
          ? `${this.customStartDate} – ${this.customEndDate}`
          : i18n.t('filters.mode_custom');
      default:
        return i18n.t('mobile.all_time_label');
    }
  }

  /** Moves the period one step. Custom ranges shift by their own span. */
  stepPeriod(direction: -1 | 1) {
    if (this.dateFilterMode === 'month') {
      const next = this.month + direction;
      if (next < 1) { this.month = 12; this.year -= 1; }
      else if (next > 12) { this.month = 1; this.year += 1; }
      else { this.month = next; }
    } else if (this.dateFilterMode === 'year') {
      this.year += direction;
    } else if (this.dateFilterMode === 'custom') {
      if (!this.customStartDate || !this.customEndDate) return;
      const start = new Date(`${this.customStartDate}T00:00:00Z`);
      const end = new Date(`${this.customEndDate}T00:00:00Z`);
      const span = end.getTime() - start.getTime() + 86400000;
      this.customStartDate = new Date(start.getTime() + direction * span).toISOString().split('T')[0];
      this.customEndDate = new Date(end.getTime() + direction * span).toISOString().split('T')[0];
    } else {
      return; // all_time has no steps
    }
    this.mobileVisibleCount = MOBILE_PAGE_SIZE;
    this.loadData(false);
  }

  private isAtLatestPeriod(): boolean {
    const now = new Date();
    if (this.dateFilterMode === 'month') {
      return this.year > now.getFullYear()
        || (this.year === now.getFullYear() && this.month >= now.getMonth() + 1);
    }
    if (this.dateFilterMode === 'year') return this.year >= now.getFullYear();
    return this.dateFilterMode === 'all_time';
  }

  openPeriodSheet() {
    this.sheetMode = this.dateFilterMode;
    this.sheetYear = this.year;
    this.sheetMonth = this.month;
    this.sheetStartDate = this.customStartDate;
    this.sheetEndDate = this.customEndDate;
    this.showPeriodSheet = true;
  }

  applyPeriodSheet() {
    this.dateFilterMode = this.sheetMode;
    this.year = this.sheetYear;
    this.month = this.sheetMonth;
    this.customStartDate = this.sheetStartDate;
    this.customEndDate = this.sheetEndDate;
    this.showPeriodSheet = false;
    this.mobileVisibleCount = MOBILE_PAGE_SIZE;

    this.loadData(false);
  }

  // ---- list data ----

  /** Rows needing attention: uncategorized, whether or not one is suggested. */
  private get needsReviewTransactions() {
    return this.transactions.filter(lacksCategory);
  }

  /**
   * The rows the mobile list shows: the shared filter pipeline, narrowed by the
   * active quick-filter chip and capped at the current scroll window.
   */
  private get mobileTransactions() {
    let rows = this.filteredTransactions;
    if (this.quickFilter === 'review' || this.quickFilter === 'uncategorized') {
      rows = rows.filter(lacksCategory);
    }
    // Newest first regardless of the desktop sort, which the phone doesn't expose
    return [...rows].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }

  /** Groups the visible window into date sections for the sticky headers. */
  private mobileSections(): { key: string; label: string; rows: any[] }[] {
    const visible = this.mobileTransactions.slice(0, this.mobileVisibleCount);
    const sections: { key: string; label: string; rows: any[] }[] = [];

    visible.forEach(tx => {
      const date = new Date(tx.date);
      const key = date.toISOString().split('T')[0];
      let section = sections.find(s => s.key === key);
      if (!section) {
        section = {
          key,
          label: date.toLocaleDateString(i18n.getLocale(), {
            weekday: 'short',
            day: 'numeric',
            month: 'long',
            timeZone: 'UTC',
          }),
          rows: [],
        };
        sections.push(section);
      }
      section.rows.push(tx);
    });

    return sections;
  }

  /** Appends the next window once the sentinel scrolls into view. */
  private setupInfiniteScroll() {
    const sentinel = this.shadowRoot?.querySelector('#m-sentinel');
    if (!sentinel) {
      this.listObserver?.disconnect();
      this.listObserver = undefined;
      this.observedSentinel = undefined;
      return;
    }
    if (this.observedSentinel === sentinel) return;

    this.listObserver?.disconnect();
    this.listObserver = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      if (this.mobileVisibleCount >= this.mobileTransactions.length) return;
      this.mobileVisibleCount += MOBILE_PAGE_SIZE;
    }, { rootMargin: '200px' });
    this.listObserver.observe(sentinel);
    this.observedSentinel = sentinel;
  }

  private unlinkLabel(tx: any): string {
    return i18n.t(tx.investment ? 'investments.unlink' : tx.loan ? 'loans.unlink' : 'transfers.unlink');
  }

  /** How much of a loan payment is spending, in words. */
  private loanNote(tx: any): string {
    const { name } = tx.loan;
    const [{ amount }] = countedLines(tx);
    const debt = Math.abs(Number(tx.debtPart) || 0);
    if (!debt) return i18n.t('loans.paid_none_note', { name });
    if (!amount) return i18n.t('loans.paid_all_note', { name });
    return i18n.t('loans.paid_note', { name, interest: this.money(Math.abs(amount)), debt: this.money(debt) });
  }

  /** Where the money of a transfer goes or comes from: an account, an investment or a loan. */
  private transferText(tx: any): { icon: string; name: string; notice: string } {
    const out = Number(tx.amount) < 0;
    if (tx.investment) {
      const { name } = tx.investment;
      return {
        icon: '📈',
        name: i18n.t(out ? 'investments.paid_into' : 'investments.paid_from', { name }),
        notice: i18n.t('investments.paid_notice', { name }),
      };
    }
    if (tx.loan) {
      return {
        icon: '📉',
        name: i18n.t('loans.paid_to', { name: tx.loan.name }),
        notice: this.loanNote(tx),
      };
    }
    const account = tx.transferAccount?.name || i18n.t('transfers.transfer');
    return {
      icon: this.accounts.find(a => a.id === tx.transferAccountId)?.isWallet ? '👛' : '🔄',
      name: i18n.t(out ? 'transfers.transfer_to' : 'transfers.transfer_from', { account }),
      notice: i18n.t('transfers.linked_notice', { account }),
    };
  }

  /** What it means that cash is not explained, or was there already. */
  private cashNote(tx: any): string {
    if (!lotOf(tx)) return i18n.t('cash.row_extra_note', { name: tx.account?.name ?? '' });
    const category = this.categories.find(c => c.id === tx.categoryId);
    return category ? i18n.t('cash.row_note', { category: category.name }) : i18n.t('cash.row_note_none');
  }

  private cashLink(tx: any): string {
    const lot = lotOf(tx);
    return lot ? lotLink(lot) : this.walletLink(tx.accountId);
  }

  private categoryLabel(tx: any): { icon: string; name: string } | null {
    if (tx.cashKey) {
      return lotOf(tx)
        ? { icon: '❔', name: i18n.t('cash.row_left') }
        : { icon: '👛', name: i18n.t('cash.row_extra') };
    }
    if (tx.isTransfer) return this.transferText(tx);
    if (tx.splits && tx.splits.length > 0) {
      return { icon: '🔀', name: `${i18n.t('mobile.split')} (${tx.splits.length})` };
    }
    const category = this.categories.find(c => c.id === tx.categoryId);
    if (!category) return null;
    return { icon: category.icon || '', name: category.name };
  }

  // ---- screens ----

  private renderMobileHeader() {
    return html`
      <div class="m-title-row">
        <h1 class="m-title">${i18n.t('nav.expenses')}</h1>
        <div class="m-title-actions">
          <a class="m-icon-btn" href="search" style="text-decoration: none"
            title="${i18n.t('search.all_years')}" aria-label="${i18n.t('search.all_years')}">
            ${icon('search', 24)}
          </a>
          <!-- Same action as the desktop toolbar's sync button; without it the
               mobile layout could only reach a sync from the empty state. -->
          <button
            class="m-icon-btn ${this.bankSyncing ? 'spinning' : ''}"
            ?disabled="${this.bankSyncing}"
            @click="${this.handleBankSync}"
            title="${i18n.t('bank_sync.sync_all')}"
            aria-label="${i18n.t('bank_sync.sync_all')}">
            ${icon('sync', 24)}
          </button>
          <button class="m-icon-btn" @click="${() => { this.showFilterSheet = true; }}"
            title="${i18n.t('mobile.filters')}">
            ${icon('filter_list', 24)}
          </button>
        </div>
      </div>

      ${monthStepper({
        label: this.periodLabel(),
        open: this.showPeriodSheet,
        onPrev: () => this.stepPeriod(-1),
        onNext: () => this.stepPeriod(1),
        nextDisabled: this.isAtLatestPeriod(),
        onLabel: () => this.openPeriodSheet(),
      })}
    `;
  }

  /** The wallet on screen: it is counted under Cash, not checked with a bank. */
  private get selectedWallet(): any {
    return this.selectedAccount?.isWallet ? this.selectedAccount : null;
  }

  private walletLink = (id: string) => `cash?${new URLSearchParams({ wallet: id })}`;

  private renderMobileSummary() {
    const net = this.monthlyStats.income - this.monthlyStats.expense;
    const totalBalance = Number.isFinite(this.totalBalance) ? this.totalBalance : null;
    const wallet = this.selectedWallet;
    const verified = Number.isFinite(this.verifiedBalance) ? this.verifiedBalance : null;
    // A discrepancy only means something when the bank figure is one the user
    // asserted. For synced accounts it is the bank's own closing balance as of
    // the last sync, so it is shown as a fact rather than as an alert.
    const bankSynced = this.isBankSynced;
    const difference = !bankSynced && !wallet && totalBalance !== null && verified !== null ? verified - totalBalance : null;
    const balanced = difference !== null && Math.abs(difference) < 0.01;

    return html`
      <div class="x-summary">
        <div>
          <div class="x-summary-label">${i18n.t('mobile.net_this_month')}</div>
          <div
            class="x-summary-net"
            style="color: ${net >= 0 ? 'var(--pf-positive)' : 'var(--md-sys-color-error)'}">
            ${net >= 0 ? '+' : '−'}${this.money(net)}
          </div>
        </div>

        ${wallet ? html`
          <a class="x-summary-right" style="text-decoration: none" href="${this.walletLink(wallet.id)}">
            <div class="x-summary-label">${i18n.t('cash.count_held')}</div>
            <div class="x-summary-diff" style="color: var(--md-sys-color-on-surface)">
              ${totalBalance === null ? '—' : this.money(totalBalance)}
            </div>
          </a>
        ` : nothing}

        ${bankSynced && verified !== null ? html`
          <button class="x-summary-right" @click="${() => { this.showReconciliationSheet = true; }}">
            <div class="x-summary-label">${i18n.t('expenses.verified_balance')}</div>
            <div class="x-summary-diff" style="color: var(--md-sys-color-on-surface)">
              ${verified < 0 ? '−' : ''}${this.money(verified)}
            </div>
          </button>
        ` : nothing}

        ${difference !== null && !balanced ? html`
          <button class="x-summary-right" @click="${() => { this.showReconciliationSheet = true; }}">
            <div class="x-summary-label">${i18n.t('mobile.bank_differs_by')}</div>
            <div class="x-summary-diff">
              ${this.money(difference)} · ${i18n.t('expenses.review')}
            </div>
          </button>
        ` : nothing}
      </div>
    `;
  }

  private renderMobileChips() {
    const reviewCount = this.needsReviewTransactions.length;
    const activeCategory = this.categories.find(c => c.id === this.filterCategoryId);

    return html`
      <div class="m-chip-row">
        ${reviewCount > 0 ? html`
          <button
            class="m-filter-chip ${this.quickFilter === 'review' ? 'selected' : ''}"
            @click="${() => {
              this.quickFilter = this.quickFilter === 'review' ? '' : 'review';
              this.mobileVisibleCount = MOBILE_PAGE_SIZE;
            }}">
            ${i18n.t('mobile.needs_review')}
            <span class="m-chip-count">${reviewCount}</span>
          </button>
        ` : nothing}

        <button class="m-filter-chip" @click="${() => { this.showFilterSheet = true; }}">
          ${activeCategory
            ? html`${activeCategory.icon ?? ''} ${activeCategory.name}`
            : i18n.t('filters.all_categories')}
          ${icon('expand_more', 18)}
        </button>

        <button
          class="m-filter-chip ${this.filterCategoryId === 'uncategorized' ? 'selected' : ''}"
          @click="${() => {
            this.filterCategoryId = this.filterCategoryId === 'uncategorized' ? '' : 'uncategorized';
            this.mobileVisibleCount = MOBILE_PAGE_SIZE;
          }}">
          ${i18n.t('common.uncategorized')}
        </button>

        <button class="m-filter-chip" @click="${() => { this.bulkMode = true; }}">
          ${icon('checklist', 18)} ${i18n.t('mobile.select_mode')}
        </button>
      </div>
    `;
  }

  private renderMobileRow(tx: any) {
    const category = this.categoryLabel(tx);
    const suggestion = this.suggestionFor(tx);
    const amount = Number(tx.amount) || 0;
    const selected = this.selectedTransactions.has(tx.id);

    return html`
      <div
        class="x-row ${(suggestion && !this.bulkMode) || (this.bulkMode && selected) ? 'highlight' : ''}"
        role="button"
        tabindex="0"
        @click="${() => {
          if (this.bulkMode) this.toggleSelection(tx.id);
          else this.openTransactionSheet(tx);
        }}"
        @touchstart="${() => this.startLongPress(tx)}"
        @touchend="${() => this.cancelLongPress()}"
        @touchmove="${() => this.cancelLongPress()}"
        @contextmenu="${(e: Event) => { e.preventDefault(); this.enterBulkMode(tx); }}">

        ${this.bulkMode
          ? html`<span class="x-check ${selected ? 'on' : ''}">
              ${selected ? icon('check', 22) : nothing}
            </span>`
          : html`<span class="m-avatar ${suggestion ? 'x-avatar-suggest' : ''}">
              ${suggestion ? '?' : (category?.icon || '')}
            </span>`}

        <div class="x-row-main">
          <div class="x-row-desc">${this.pendingChip(tx)}${this.exceptionalChip(tx)}${titleOf(tx)}</div>
          ${suggestion && !this.bulkMode ? html`
            <div class="x-suggestion">
              <span class="x-suggestion-name">${suggestion.category.name}?</span>
              <button
                class="x-accept"
                @click="${(e: Event) => {
                  e.stopPropagation();
                  this.updateCategory(tx.id, suggestion.categoryId);
                }}">
                ${icon('check', 16)} ${i18n.t('mobile.accept')}
              </button>
            </div>
          ` : html`
            <!-- name only; the avatar already carries the category emoji -->
            <div class="x-row-cat">
              ${category ? category.name : i18n.t('common.uncategorized')}
            </div>
          `}
        </div>

        <span class="m-amount ${amount >= 0 ? 'positive' : ''} ${tx.pending ? 'amount-pending' : ''}">
          ${amount < 0 ? '−' : '+'}${Math.abs(amount).toFixed(2)}
        </span>
      </div>
    `;
  }

  /** "Pending" tag for a bank-synced transaction the bank hasn't booked yet. */
  private pendingChip(tx: any) {
    if (!tx.pending) return nothing;
    return html`<span class="pending-chip" title="${i18n.t('bank_sync.pending_hint')}">${i18n.t('bank_sync.pending')}</span>`;
  }

  /** Tag for one the user marked, or a part of it. */
  private exceptionalChip(tx: any) {
    const text = tx.isTransfer ? null : markText(tx);
    return text ? html`<span class="pending-chip mark" title="${text}">${i18n.t('exceptional.mark')}</span>` : nothing;
  }

  /** Long-press is the primary way in; the chip row offers a discoverable one. */
  private startLongPress(tx: any) {
    if (this.bulkMode) return;
    this.cancelLongPress();
    this.longPressTimer = window.setTimeout(() => this.enterBulkMode(tx), 500);
  }

  private cancelLongPress() {
    if (this.longPressTimer) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = undefined;
    }
  }

  private enterBulkMode(tx: any) {
    this.cancelLongPress();
    this.bulkMode = true;
    this.selectedTransactions = new Set([tx.id]);
  }

  private exitBulkMode() {
    this.bulkMode = false;
    this.selectedTransactions = new Set();
  }

  private renderMobileList() {
    const sections = this.mobileSections();
    const total = this.mobileTransactions.length;

    if (this.loading) return this.renderMobileSkeletons();

    if (total === 0) {
      return html`
        <div class="m-empty" style="flex: 1; justify-content: center;">
          <div class="m-empty-circle">${icon('receipt_long', 40)}</div>
          <div class="m-empty-title">${i18n.t('mobile.nothing_here_yet')}</div>
          <div class="m-empty-body">
            ${i18n.t('mobile.no_transactions_for', { period: this.periodLabel() })}
          </div>
          <div class="m-empty-actions">
            <button class="m-btn tall" @click="${() => { this.showAddForm = true; }}">
              ${icon('add', 22)} ${i18n.t('mobile.add_transaction')}
            </button>
            <button
              class="m-btn tall tonal"
              ?disabled="${this.bankSyncing}"
              @click="${this.handleBankSync}">
              ${icon('sync', 22)} ${i18n.t('bank_sync.sync_all')}
            </button>
            <button class="m-btn tall outlined" @click="${() => { this.showWizard = true; }}">
              ${icon('upload_file', 22)} ${i18n.t('expenses.import_csv')}
            </button>
          </div>
        </div>
      `;
    }

    return html`
      <div class="x-list">
        ${sections.map(section => html`
          <div class="x-date-header">${section.label}</div>
          ${section.rows.map(tx => this.renderMobileRow(tx))}
        `)}
        ${this.mobileVisibleCount < total ? html`<div id="m-sentinel" style="height: 1px"></div>` : nothing}
      </div>
    `;
  }

  private renderMobileSkeletons() {
    return html`
      <div class="x-list">
        <div class="x-summary">
          <div style="display: flex; flex-direction: column; gap: 8px;">
            ${skeleton('96px', '12px')}
            ${skeleton('128px', '20px')}
          </div>
          ${skeleton('88px', '14px')}
        </div>
        ${[0, 1, 2, 3, 4, 5].map(() => html`
          <div class="x-skeleton-row">
            <div class="m-skeleton-circle"></div>
            <div class="x-skeleton-main">
              ${skeleton('60%', '14px')}
              ${skeleton('35%', '12px', true)}
            </div>
            ${skeleton('68px', '14px', true)}
          </div>
        `)}
      </div>
    `;
  }

  private renderBulkBar() {
    const size = this.selectedTransactions.size;
    const visible = this.mobileTransactions.slice(0, this.mobileVisibleCount);

    return html`
      <div class="x-bulk-bar">
        <button class="m-icon-btn" @click="${() => this.exitBulkMode()}" aria-label="${i18n.t('common.cancel')}">
          ${icon('close', 24)}
        </button>
        <span class="x-bulk-title">${i18n.t('mobile.selected_count', { count: size })}</span>
        <button
          class="x-bulk-action"
          @click="${() => { this.selectedTransactions = new Set(visible.map(t => t.id)); }}">
          ${i18n.t('mobile.select_all')}
        </button>
      </div>
    `;
  }

  private renderBulkActions() {
    const disabled = this.selectedTransactions.size === 0;
    return html`
      <div class="x-bulk-actions">
        <button
          class="m-btn"
          style="flex: 1"
          ?disabled="${disabled}"
          @click="${() => { this.bulkTarget = 'category'; }}">
          ${icon('sell', 20)} ${i18n.t('common.category')}
        </button>
        <button
          class="m-btn tonal"
          style="flex: 1"
          ?disabled="${disabled}"
          @click="${() => { this.bulkTarget = 'account'; }}">
          ${icon('account_balance', 20)} ${i18n.t('mobile.account')}
        </button>
        <button
          class="m-btn destructive"
          style="width: 48px; padding: 0"
          ?disabled="${disabled}"
          title="${i18n.t('bulk_actions.delete_selected')}"
          @click="${this.deleteSelected}">
          ${icon('delete', 20)}
        </button>
      </div>
    `;
  }

  /** Picker for the bulk Category / Account actions. */
  private renderBulkPickerSheet() {
    const isCategory = this.bulkTarget === 'category';
    const options: SelectOption[] = isCategory
      ? this.getCategoryOptions(false).filter(o => o.value !== 'uncategorized')
      : [
        { value: 'unassigned', label: i18n.t('bulk_actions.unassign') },
        ...this.accounts.map(account => ({
          value: account.id,
          label: account.name,
          icon: accountIcon(account),
        })),
      ];

    return bottomSheet({
      open: this.bulkTarget !== null,
      onDismiss: () => { this.bulkTarget = null; },
      content: html`
        <div class="m-sheet-title">
          ${isCategory ? i18n.t('bulk_actions.select_category') : i18n.t('bulk_actions.select_account')}
        </div>
        <div>
          ${options.map(option => html`
            <button
              class="x-cat-row ${option.indent ? 'child' : ''}"
              @click="${async () => {
                this.bulkTarget = null;
                if (isCategory) await this.bulkUpdateCategory(option.value);
                else await this.bulkUpdateAccount(option.value);
                this.exitBulkMode();
              }}">
              <span class="m-avatar small">${option.icon ?? ''}</span>
              <span style="flex: 1; min-width: 0">${option.label}</span>
            </button>
          `)}
        </div>
      `,
    });
  }

  // ---- transaction sheet ----

  private openTransactionSheet(tx: any) {
    this.sheetTx = tx;
    this.sheetCategoryQuery = '';
  }

  private renderTransactionSheet() {
    const tx = this.sheetTx;
    if (!tx) return nothing;

    const account = this.accounts.find(a => a.id === tx.accountId);
    const amount = Number(tx.amount) || 0;

    if (tx.cashKey) {
      return bottomSheet({
        open: true,
        onDismiss: () => { this.sheetTx = null; },
        content: html`
          <div class="x-sheet-header">
            <span class="m-avatar">${lotOf(tx) ? '❔' : '👛'}</span>
            <div style="flex: 1; min-width: 0">
              <div class="x-sheet-desc">${titleOf(tx)}</div>
              <div class="x-sheet-meta">
                ${new Date(tx.date).toLocaleDateString(i18n.getLocale(), {
                  weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
                })}
                ${account ? html` · ${accountIcon(account)} ${account.name}` : nothing}
              </div>
            </div>
            <span class="m-amount ${amount >= 0 ? 'positive' : ''}" style="font-size: 18px">
              ${amount < 0 ? '−' : '+'}${Math.abs(amount).toFixed(2)}
            </span>
          </div>
          <div style="background: var(--md-sys-color-surface-container); border-radius: 12px; padding: 16px; margin: 12px 0;">
            <div style="font-weight: 500; margin-bottom: 4px">${this.categoryLabel(tx)?.name}</div>
            <div style="font-size: 13px; color: var(--md-sys-color-on-surface-variant)">${this.cashNote(tx)}</div>
          </div>
          <div style="display: flex; gap: 12px; margin-top: 16px">
            <button class="m-btn outlined" style="flex: 1" @click="${() => { this.sheetTx = null; }}">${i18n.t('common.close')}</button>
            <a class="m-btn" style="flex: 1; text-decoration: none" href="${this.cashLink(tx)}">${i18n.t(lotOf(tx) ? 'cash.lot_say' : 'cash.open')}</a>
          </div>
        `,
      });
    }

    if (tx.isTransfer) {
      const transfer = this.transferText(tx);

      return bottomSheet({
        open: true,
        onDismiss: () => { this.sheetTx = null; },
        content: html`
          <div class="x-sheet-header">
            <span class="m-avatar">${transfer.icon}</span>
            <div style="flex: 1; min-width: 0">
              <div class="x-sheet-desc">${titleOf(tx)}</div>
              <div class="x-sheet-meta">
                ${new Date(tx.date).toLocaleDateString(i18n.getLocale(), {
                  weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
                })}
                ${account ? html` · ${accountIcon(account)} ${account.name}` : nothing}
              </div>
            </div>
            <span class="m-amount ${amount >= 0 ? 'positive' : ''}" style="font-size: 18px">
              ${amount < 0 ? '−' : '+'}${Math.abs(amount).toFixed(2)}
            </span>
          </div>

          <div style="background: var(--md-sys-color-surface-container); border-radius: 12px; padding: 16px; margin: 12px 0;">
            <div style="display: flex; align-items: center; gap: 8px; font-weight: 500; margin-bottom: 4px;">
              <span>${transfer.icon}</span>
              <span>${transfer.name}</span>
            </div>
            <div style="font-size: 13px; color: var(--md-sys-color-on-surface-variant)">
              ${transfer.notice}
            </div>
          </div>

          <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 16px;">
            <div style="display: flex; gap: 12px;">
              <button
                class="m-btn outlined"
                style="flex: 1; color: var(--md-sys-color-error);"
                @click="${async () => {
                  await this.unlinkTransfer(tx);
                }}">
                ${icon('link_off', 20)} ${this.unlinkLabel(tx)}
              </button>
              <button
                class="m-btn outlined"
                style="flex: 1; color: var(--md-sys-color-error);"
                @click="${() => {
                  this.sheetTx = null;
                  this.deleteTransaction(tx.id);
                }}">
                ${icon('delete', 20)} ${i18n.t('common.delete')}
              </button>
            </div>
            <button class="m-btn" style="width: 100%" @click="${() => { this.sheetTx = null; }}">
              ${i18n.t('common.close')}
            </button>
          </div>
        `,
      });
    }

    const query = this.sheetCategoryQuery.trim().toLowerCase();
    const options = this.getCategoryOptions(false)
      .filter(o => o.value !== 'uncategorized')
      .filter(o => !query || o.label.toLowerCase().includes(query));

    return bottomSheet({
      open: true,
      onDismiss: () => { this.sheetTx = null; },
      content: html`
        <div class="x-sheet-header">
          <span class="m-avatar">${this.categoryLabel(tx)?.icon || ''}</span>
          <div style="flex: 1; min-width: 0">
            <div class="x-sheet-desc">${titleOf(tx)}</div>
            <div class="x-sheet-meta">
              ${new Date(tx.date).toLocaleDateString(i18n.getLocale(), {
                weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
              })}
              ${account ? html` · ${accountIcon(account)} ${account.name}` : nothing}
              ${tx.pending ? html` · ${i18n.t('bank_sync.pending')}` : nothing}
            </div>
          </div>
          <span class="m-amount ${amount >= 0 ? 'positive' : ''} ${tx.pending ? 'amount-pending' : ''}" style="font-size: 18px">
            ${amount < 0 ? '−' : '+'}${Math.abs(amount).toFixed(2)}
          </span>
        </div>

        ${this.renderPayee(tx)}
        ${tx.pending ? html`<p class="x-pending-note">${i18n.t('bank_sync.pending_hint')}</p>` : nothing}
        ${tx.loan ? html`<p class="x-pending-note">📉 ${this.loanNote(tx)}</p>` : nothing}
        ${tx.splits?.length ? html`<p class="x-pending-note">🔀 ${this.partsNote(tx)}</p>` : nothing}

        <label class="m-field-with-icon">
          <input
            class="m-field filled"
            style="padding-left: 44px; padding-right: 14px"
            type="text"
            placeholder="${i18n.t('mobile.search_categories')}"
            .value="${this.sheetCategoryQuery}"
            @input="${(e: any) => { this.sheetCategoryQuery = e.target.value; }}" />
          <span class="m-icon" style="left: 14px; right: auto; font-size: 20px">search</span>
        </label>

        <div style="overflow-y: auto; min-height: 0">
          ${options.map(option => html`
            <button
              class="x-cat-row ${option.indent ? 'child' : ''} ${option.value === tx.categoryId ? 'selected' : ''}"
              @click="${async () => {
                this.sheetTx = null;
                await this.updateCategory(tx.id, option.value);
              }}">
              <span class="m-avatar small">${option.icon ?? ''}</span>
              <span style="flex: 1; min-width: 0">${option.label}</span>
              ${option.value === tx.categoryId ? icon('check', 20) : nothing}
            </button>
          `)}
        </div>

        <div style="display: flex; flex-wrap: wrap; gap: 12px;">
          <button
            class="m-btn outlined"
            style="flex: 1"
            @click="${() => { this.sheetTx = null; this.openCreateRuleModal(tx); }}">
            ${icon('rule', 20)} ${i18n.t('mobile.rule')}
          </button>
          ${tx.loan ? nothing : html`
            <button
              class="m-btn outlined"
              style="flex: 1"
              @click="${() => { this.sheetTx = null; this.openSplitModal(tx); }}">
              ${icon('call_split', 20)} ${i18n.t('mobile.split')}
            </button>
          `}
          <button class="m-btn" style="flex: 1" @click="${() => { this.sheetTx = null; }}">
            ${i18n.t('common.save')}
          </button>
        </div>
        ${tx.loan ? html`
          <button class="m-btn outlined block" @click="${() => this.unlinkTransfer(tx)}">
            ${icon('link_off', 20)} ${this.unlinkLabel(tx)}
          </button>
        ` : nothing}
        ${this.renderExceptionalField(tx)}
        ${this.renderAssetField(tx, 'm-field filled')}
        ${this.renderRecurringAction(tx, 'm-btn outlined block', 20)}
      `,
    });
  }

  // ---- sheets ----

  private renderMobilePeriodSheet() {
    const now = new Date();
    const modes: { value: DateFilterMode; label: string }[] = [
      { value: 'month', label: i18n.t('filters.mode_month') },
      { value: 'year', label: i18n.t('filters.mode_year') },
      { value: 'custom', label: i18n.t('filters.mode_custom') },
      { value: 'all_time', label: i18n.t('filters.mode_all_time') },
    ];

    return bottomSheet({
      open: this.showPeriodSheet,
      onDismiss: () => { this.showPeriodSheet = false; },
      content: html`
        <div class="m-sheet-title">${i18n.t('mobile.period')}</div>

        <div style="display: flex; flex-wrap: wrap; gap: 8px;">
          ${modes.map(mode => html`
            <button
              class="m-filter-chip"
              style="${this.sheetMode === mode.value
                ? 'background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); border-color: transparent'
                : ''}"
              @click="${() => { this.sheetMode = mode.value; }}">
              ${mode.label}
            </button>
          `)}
        </div>

        ${this.sheetMode === 'month' || this.sheetMode === 'year' ? html`
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <button class="m-icon-btn" @click="${() => { this.sheetYear -= 1; }}">
              ${icon('chevron_left', 22)}
            </button>
            <span style="font: 500 16px/24px 'Roboto', sans-serif">${this.sheetYear}</span>
            <button
              class="m-icon-btn"
              ?disabled="${this.sheetYear >= now.getFullYear()}"
              @click="${() => { this.sheetYear += 1; }}">
              ${icon('chevron_right', 22)}
            </button>
          </div>
        ` : nothing}

        ${this.sheetMode === 'month' ? html`
          <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;">
            ${Array.from({ length: 12 }, (_, i) => i + 1).map(m => {
              const name = new Date(this.sheetYear, m - 1, 1)
                .toLocaleString(i18n.getLocale(), { month: 'short' })
                .replace('.', '');
              const selected = this.sheetMonth === m;
              const future = this.sheetYear > now.getFullYear()
                || (this.sheetYear === now.getFullYear() && m > now.getMonth() + 1);
              return html`
                <button
                  style="height: 48px; border: none; border-radius: 12px; cursor: pointer;
                    background: ${selected ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-container)'};
                    color: ${selected
                      ? 'var(--md-sys-color-on-primary)'
                      : future ? 'var(--md-sys-color-on-surface-variant)' : 'var(--md-sys-color-on-surface)'};
                    font: var(--md-sys-typescale-body-large)"
                  @click="${() => { this.sheetMonth = m; }}">
                  ${name.charAt(0).toUpperCase()}${name.slice(1)}
                </button>
              `;
            })}
          </div>
        ` : nothing}

        ${this.sheetMode === 'custom' ? html`
          <div style="display: flex; gap: 12px;">
            <label class="m-field-with-icon" style="flex: 1">
              <input
                class="m-field"
                type="text"
                inputmode="numeric"
                placeholder="${i18n.t('common.date_format')}"
                .value="${this.sheetStartDate}"
                @input="${(e: any) => { this.sheetStartDate = this.normalizeDateInput(e.target.value); }}" />
              ${icon('calendar_month', 20)}
            </label>
            <label class="m-field-with-icon" style="flex: 1">
              <input
                class="m-field"
                type="text"
                inputmode="numeric"
                placeholder="${i18n.t('common.date_format')}"
                .value="${this.sheetEndDate}"
                @input="${(e: any) => { this.sheetEndDate = this.normalizeDateInput(e.target.value); }}" />
              ${icon('calendar_month', 20)}
            </label>
          </div>
        ` : nothing}

        <button class="m-btn block" @click="${() => this.applyPeriodSheet()}">
          ${i18n.t('mobile.apply')}
        </button>
      `,
    });
  }

  private renderMobileFilterSheet() {
    // The count reflects the filters as edited, before the sheet is dismissed
    const count = this.mobileTransactions.length;

    return bottomSheet({
      open: this.showFilterSheet,
      onDismiss: () => { this.showFilterSheet = false; },
      content: html`
        <div class="m-sheet-title-row">
          <span class="m-sheet-title">${i18n.t('mobile.filters')}</span>
          <button
            class="m-link"
            @click="${() => {
              this.filterCategoryId = '';
              this.filterType = 'all';
              this.filterMinAmount = null;
              this.filterMaxAmount = null;
              this.filterDateFrom = '';
              this.filterDateTo = '';
              this.filterText = '';
              this.quickFilter = '';
            }}">
            ${i18n.t('mobile.clear_all')}
          </button>
        </div>

        <div class="m-field-group">
          <span class="m-section-label">${i18n.t('transfers.type_all')}</span>
          <select
            class="m-field"
            style="border-radius: 12px; width: 100%;"
            .value="${this.filterType}"
            @change="${(e: any) => {
              this.filterType = e.target.value;
              this.mobileVisibleCount = MOBILE_PAGE_SIZE;
            }}">
            <option value="all">${i18n.t('transfers.type_all')}</option>
            <option value="expense">${i18n.t('transfers.type_expense')}</option>
            <option value="income">${i18n.t('transfers.type_income')}</option>
            <option value="transfer">${i18n.t('transfers.type_transfer')}</option>
          </select>
        </div>

        <div class="m-field-group">
          <span class="m-section-label">${i18n.t('common.category')}</span>
          <filterable-select
            .value="${this.filterCategoryId}"
            .options="${[
              { value: '', label: i18n.t('filters.all_categories') },
              { value: 'uncategorized', label: i18n.t('common.uncategorized') },
              ...this.getCategoryOptions(false).filter(o => o.value !== 'uncategorized'),
            ]}"
            .placeholder="${i18n.t('filters.all_categories')}"
            @change="${(e: CustomEvent) => {
              this.filterCategoryId = e.detail.value;
              this.mobileVisibleCount = MOBILE_PAGE_SIZE;
            }}">
          </filterable-select>
        </div>

        <div class="m-field-group">
          <span class="m-section-label">${i18n.t('mobile.amount_range')}</span>
          <div style="display: flex; align-items: center; gap: 12px;">
            <input
              class="m-field"
              style="border-radius: 12px"
              type="number"
              inputmode="decimal"
              placeholder="${i18n.t('mobile.min')}"
              .value="${this.filterMinAmount ?? ''}"
              @input="${(e: any) => {
                this.filterMinAmount = e.target.value ? parseFloat(e.target.value) : null;
              }}" />
            <span style="color: var(--md-sys-color-on-surface-variant)">–</span>
            <input
              class="m-field"
              style="border-radius: 12px"
              type="number"
              inputmode="decimal"
              placeholder="${i18n.t('mobile.max')}"
              .value="${this.filterMaxAmount ?? ''}"
              @input="${(e: any) => {
                this.filterMaxAmount = e.target.value ? parseFloat(e.target.value) : null;
              }}" />
          </div>
        </div>

        <div class="m-field-group">
          <span class="m-section-label">${i18n.t('mobile.date_range')}</span>
          <div style="display: flex; align-items: center; gap: 12px;">
            <label class="m-field-with-icon" style="flex: 1">
              <input
                class="m-field"
                style="border-radius: 12px"
                type="text"
                inputmode="numeric"
                placeholder="${i18n.t('common.date_format')}"
                .value="${this.filterDateFrom}"
                @input="${(e: any) => { this.filterDateFrom = this.normalizeDateInput(e.target.value); }}" />
              ${icon('calendar_month', 20)}
            </label>
            <span style="color: var(--md-sys-color-on-surface-variant)">–</span>
            <label class="m-field-with-icon" style="flex: 1">
              <input
                class="m-field"
                style="border-radius: 12px"
                type="text"
                inputmode="numeric"
                placeholder="${i18n.t('common.date_format')}"
                .value="${this.filterDateTo}"
                @input="${(e: any) => { this.filterDateTo = this.normalizeDateInput(e.target.value); }}" />
              ${icon('calendar_month', 20)}
            </label>
          </div>
        </div>

        <div class="m-field-group">
          <span class="m-section-label">${i18n.t('mobile.account')}</span>
          <button
            class="m-field"
            style="border-radius: 12px; display: flex; align-items: center; justify-content: space-between; cursor: pointer"
            @click="${() => { this.showFilterSheet = false; this.showAccountSheet = true; }}">
            <span>${this.accountChipLabel()}</span>
            ${icon('expand_more', 20)}
          </button>
        </div>

        <button class="m-btn tall block" @click="${() => { this.showFilterSheet = false; }}">
          ${i18n.t('mobile.show_results', { count })}
        </button>
      `,
    });
  }

  private accountChipLabel(): string {
    const account = this.accounts.find(a => a.id === this.selectedAccountId);
    if (!account) return `🏦 ${i18n.t('reports.all_accounts')}`;
    return `${accountIcon(account)} ${account.name}`;
  }

  private renderMobileAccountSheet() {
    return bottomSheet({
      open: this.showAccountSheet,
      onDismiss: () => { this.showAccountSheet = false; },
      content: html`
        <div class="m-sheet-title">${i18n.t('reports.all_accounts')}</div>
        <div>
          ${this.getAccountOptions().map(option => html`
            <button
              class="x-cat-row ${option.value === this.selectedAccountId ? 'selected' : ''}"
              @click="${() => {
                this.showAccountSheet = false;
                if (option.value === this.selectedAccountId) return;
                this.selectedAccountId = option.value;
                this.mobileVisibleCount = MOBILE_PAGE_SIZE;
                this.loadData(false);
              }}">
              <span class="m-avatar small">${option.icon ?? ''}</span>
              <span style="flex: 1; min-width: 0">${option.label}</span>
              ${option.value === this.selectedAccountId ? icon('check', 20) : nothing}
            </button>
          `)}
        </div>
      `,
    });
  }

  private renderReconciliationSheet() {
    const totalBalance = Number.isFinite(this.totalBalance) ? this.totalBalance : null;
    const verified = Number.isFinite(this.verifiedBalance) ? this.verifiedBalance : null;
    const bankSynced = this.isBankSynced;
    const difference = !bankSynced && totalBalance !== null && verified !== null ? verified - totalBalance : null;
    const balanced = difference !== null && Math.abs(difference) < 0.01;

    return bottomSheet({
      open: this.showReconciliationSheet,
      onDismiss: () => { this.showReconciliationSheet = false; },
      content: html`
        <div class="m-sheet-title-row">
          <span class="m-sheet-title">
            ${bankSynced ? i18n.t('expenses.balance_overview') : i18n.t('expenses.reconciliation_status')}
          </span>
          ${bankSynced ? nothing : html`
            <span class="m-pill ${balanced ? 'ok' : 'behind'}">
              ${balanced ? i18n.t('expenses.balanced') : i18n.t('expenses.review')}
            </span>
          `}
        </div>

        <div class="m-field-group">
          <span class="m-section-label">${i18n.t('expenses.verified_balance')}</span>
          ${bankSynced ? html`
            <span class="m-amount" style="color: var(--md-sys-color-on-surface)">
              ${verified === null ? '—' : `${verified < 0 ? '−' : ''}${this.money(verified)}`}
            </span>
          ` : html`
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="color: var(--md-sys-color-on-surface-variant)">${this.symbol}</span>
              <input
                class="m-field"
                type="number"
                step="0.01"
                .value="${verified ?? ''}"
                @change="${this.updateVerifiedBalance}" />
            </div>
          `}
        </div>

        <div>
          <div class="x-recon-row">
            <span class="m-row-value">
              ${this.isCredit ? i18n.t('expenses.amount_owed') : i18n.t('expenses.system_balance')}
            </span>
            <span
              class="m-amount"
              style="color: ${totalBalance === null
                ? 'var(--md-sys-color-on-surface-variant)'
                : this.isCredit
                  ? 'var(--md-sys-color-on-surface)'
                  : totalBalance >= 0 ? 'var(--pf-positive)' : 'var(--md-sys-color-error)'}">
              ${totalBalance === null
                ? '—'
                : this.balanceText(totalBalance)}
            </span>
          </div>
          ${bankSynced ? nothing : html`
            <div class="x-recon-row" style="border-bottom: none">
              <span class="m-row-value">${i18n.t('expenses.discrepancy')}</span>
              <span
                class="m-amount"
                style="color: ${difference === null
                  ? 'var(--md-sys-color-on-surface-variant)'
                  : balanced ? 'var(--pf-positive)' : 'var(--md-sys-color-error)'}">
                ${difference === null
                  ? '—'
                  : `${balanced ? '' : difference > 0 ? '+' : '−'}${this.money(difference)}`}
              </span>
            </div>
          `}
        </div>

        <div class="m-subtitle">
          ${bankSynced ? this.bankBalanceCaption() : i18n.t('expenses.reconciliation_hint')}
        </div>
      `,
    });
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
      <div class="m-screen x-screen">
        ${this.bulkMode ? this.renderBulkBar() : html`
          ${this.renderMobileHeader()}
          ${this.renderMobileSummary()}
          <bank-check-teaser .checks="${this.bankChecks}"></bank-check-teaser>
          <upcoming-payments compact .overview="${this.recurring}"></upcoming-payments>
          <loan-teaser .loans="${this.loans}"></loan-teaser>
          <cash-teaser .wallets="${this.wallets}" .categories="${this.categories}" @changed="${() => this.loadData(true, true)}"></cash-teaser>
          <suggestion-teaser .count="${this.suggestionCount}"></suggestion-teaser>
          ${this.renderMobileChips()}
        `}

        <!-- Background refreshes show the bar without collapsing the layout -->
        ${!this.loading && this.balanceLoading ? html`<div class="m-progress-bar"></div>` : nothing}

        ${this.renderMobileList()}

        ${this.bulkMode ? this.renderBulkActions() : html`
          <button
            class="m-fab"
            title="${i18n.t('mobile.add_transaction')}"
            @click="${() => { this.showAddForm = true; }}">
            ${icon('add', 26)}
          </button>
        `}

        ${this.renderTransactionSheet()}
        ${this.renderMobilePeriodSheet()}
        ${this.renderMobileFilterSheet()}
        ${this.renderMobileAccountSheet()}
        ${this.renderReconciliationSheet()}
        ${this.renderBulkPickerSheet()}
        ${this.renderConfirmSheet()}
        ${snackbar(this.snack)}
      </div>

      ${this.renderSharedModals()}
    `;
  }

  /** Dialogs and wizards shared by both layouts. */
  /**
   * Marks an expense as recurring, or, for one that already is, names what it
   * belongs to and opens the Recurring screen.
   */
  private renderRecurringAction(tx: any, cls: string, size: number) {
    if (!(Number(tx.amount) < 0)) return nothing;
    const known = this.recurringOf(tx);
    return html`
      <button
        class="${cls} x-recurring"
        @click="${() => {
          if (known) {
            this.navigateToRecurring();
            return;
          }
          this.sheetTx = null;
          this.recurringDraft = draftFromTransaction(tx);
        }}">
        ${icon('event_repeat', size)}
        <span>${known ? i18n.t('recurring.part_of', { name: known.name }) : i18n.t('recurring.mark')}</span>
      </button>
    `;
  }

  private partsNote(tx: any): string {
    return i18n.t(tx.dividedByRuleId ? 'divide.note_rule' : 'divide.note_hand', { parts: splitsText(tx.splits, this.categories) });
  }

  /** Who it was with: all of theirs, and what to call them. */
  private renderPayee(tx: any, bank = true) {
    const link = payeeLink({ id: tx.payeeId, key: tx.payeeKey });
    if (!link) return nothing;
    const text = bank ? bankText(tx) : null;
    return html`
      <div class="x-payee">
        ${text ? html`<span class="bank">${i18n.t('payees.bank_text', { text })}</span>` : nothing}
        <a href="${link}">${icon('storefront', 18)}<span>${i18n.t('payees.open', { name: titleOf(tx) })}</span></a>
        <button @click="${() => { this.sheetTx = null; this.naming = { transactionId: tx.id }; }}">${icon('edit', 18)}<span>${i18n.t(tx.payeeId ? 'payees.change' : 'payees.give')}</span></button>
      </div>
    `;
  }

  /** Of what it is a cost, when its category or bill gets that wrong. Saves at once. */
  private renderAssetField(tx: any, cls: string) {
    const { assets } = this;
    if (!assets.length || !(Number(tx.amount) < 0) || tx.loan || tx.isTransfer) return nothing;
    const now = tx.assetId ?? (tx.assetLeftOut ? 'none' : '');
    const option = (value: string, label: string) => html`<option value="${value}" ?selected="${value === now}">${label}</option>`;
    return html`
      <label class="x-asset">
        <span>${i18n.t('ownership.field')}</span>
        <select class="${cls}" @change="${(e: Event) => this.setAsset(tx, (e.target as HTMLSelectElement).value)}">
          ${option('', i18n.t('ownership.field_auto'))}
          ${assets.map((a) => option(a.id, a.name))}
          ${option('none', i18n.t('ownership.field_none'))}
        </select>
      </label>
    `;
  }

  /** Whether it says nothing about a usual month. Saves at once, for all of its parts. */
  private renderExceptionalField(tx: any) {
    if (tx.isTransfer || tx.loan || tx.cashKey || !Number(tx.amount)) return nothing;
    const { state, amount } = markOf(tx);
    return html`
      <label class="x-mark">
        <input
          type="checkbox"
          .checked="${state === 'all'}"
          .indeterminate="${state === 'some'}"
          @change="${(e: Event) => this.setExceptional(tx, (e.target as HTMLInputElement).checked)}" />
        <span>
          ${i18n.t('exceptional.mark')}
          <span class="hint">${state === 'some' ? i18n.t('exceptional.some', { amount: money(amount) }) : i18n.t('exceptional.hint')}</span>
        </span>
      </label>
    `;
  }

  private async setExceptional(tx: any, exceptional: boolean) {
    try {
      await this.edit(
        [tx.id],
        (t) => { const { exceptional: whole, splits } = withMark(t, exceptional); return { exceptional: whole, splits }; },
        () => exceptionalApi.set(tx.id, exceptional),
      );
      this.notify(i18n.t(exceptional ? 'exceptional.saved' : 'exceptional.saved_off'));
      // What a budget was used for says how much of it was exceptional
      void this.loadBudgets();
    } catch (e: any) {
      this.notify(`${i18n.t('exceptional.save_failed')}: ${e?.message ?? e}`);
      // Back to what is saved
      this.requestUpdate();
    }
  }

  /** The same, for a payment that is being typed in. */
  private renderExceptionalDraft() {
    return html`
      <label class="x-mark">
        <input
          type="checkbox"
          .checked="${this.newTransaction.exceptional}"
          @change="${(e: Event) => { this.newTransaction = { ...this.newTransaction, exceptional: (e.target as HTMLInputElement).checked }; }}" />
        <span>${i18n.t('exceptional.mark')}<span class="hint">${i18n.t('exceptional.hint')}</span></span>
      </label>
    `;
  }

  private async setAsset(tx: any, value: string) {
    const leftOut = value === 'none';
    const assetId = leftOut || !value ? null : value;
    try {
      await this.edit(
        [tx.id],
        () => ({ assetId, assetLeftOut: leftOut }),
        () => assetCostsApi.setPayment(tx.id, assetId, leftOut),
      );
      this.notify(i18n.t('ownership.field_saved'));
    } catch (e: any) {
      this.notify(`${i18n.t('ownership.save_failed')}: ${e?.message ?? e}`);
      // Back to what is saved
      this.requestUpdate();
    }
  }

  private renderSharedModals() {
    return html`
      <recurring-editor
        .draft="${this.recurringDraft}"
        @close="${() => { this.recurringDraft = null; }}"
        @saved="${(e: CustomEvent) => {
          this.recurringDraft = null;
          this.notify(i18n.t('recurring.tracked_done', { name: e.detail.name }));
          this.loadRecurring();
        }}">
      </recurring-editor>

      <payee-editor
        .editing="${this.naming}"
        .categories="${this.categories}"
        @close="${() => { this.naming = null; }}"
        @saved="${() => { this.naming = null; void this.loadData(true, true); }}"
        @changed="${() => this.loadData(true, true)}">
      </payee-editor>

      ${this.renderAddCategoryModal()}

      <csv-wizard
        ?open="${this.showWizard}"
        .accounts="${this.accounts.filter(a => !a.isWallet)}"
        .categories="${this.categories}"
        @close="${() => this.showWizard = false}"
        @import="${this.handleWizardImport}">
      </csv-wizard>

      <balance-from
        .movement="${this.balanceFrom}"
        .credit="${this.isCredit}"
        .suggested="${this.knownBalance}"
        @close="${() => { this.balanceFrom = null; }}"
        @balance="${(e: CustomEvent<number>) => this.setStartingBalanceFromTransaction(this.balanceFrom, e.detail)}">
      </balance-from>

      <split-transaction-modal
        ?open="${this.showSplitModal}"
        .transaction="${this.splitTransaction}"
        .categories="${this.categories}"
        .costObjects="${this.costObjects}"
        @close="${this.closeSplitModal}"
        @save="${this.handleSplitSave}"
        @changed="${() => this.loadData(true, true)}">
      </split-transaction-modal>

      <divide-earlier
        quiet
        .rule="${this.earlierRule}"
        .categories="${this.categories}"
        @close="${() => { this.earlierRule = null; }}"
        @done="${() => { this.earlierRule = null; void this.loadData(true, true); }}"
        @changed="${() => this.loadData(true, true)}">
      </divide-earlier>

      ${this.showRuleModal ? html`
        <rule-editor
          .rule="${this.ruleTransaction ? {
            name: i18n.t('expenses.rule_name', { description: this.ruleTransaction.description }),
            mode: 'SUGGEST',
            categoryId: this.ruleTransaction.categoryId,
            conditionsJson: JSON.stringify({
              operator: 'AND',
              conditions: [
                { field: 'description', operator: 'contains', value: this.ruleTransaction.description }
              ]
            })
          } : null}"
          .categories="${this.categories}"
          @save="${this.handleRuleSave}"
          @cancel="${() => this.showRuleModal = false}"
        ></rule-editor>
      ` : ''}

      ${this.transactionToDelete ? (() => {
        const txToDelete = this.transactions.find(t => t.id === this.transactionToDelete);
        const isTransfer = !!txToDelete?.isTransfer && !txToDelete.investment && !txToDelete.loan;
        const targetAccName = txToDelete?.transferAccount?.name || i18n.t('common.account');
        return html`
          <div class="modal-overlay" @click="${() => this.transactionToDelete = null}">
            <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
              <h3 style="margin-top: 0">${i18n.t('table.delete_transaction')}</h3>
              <p>${isTransfer
                ? i18n.t('transfers.delete_confirm', { account: targetAccName })
                : i18n.t('common.confirm_delete')}</p>
              <div class="modal-actions">
                <button @click="${() => this.transactionToDelete = null}">${i18n.t('common.cancel')}</button>
                <button
                  class="danger"
                  style="background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container)"
                  @click="${this.confirmDelete}">
                  ${i18n.t('common.delete')}
                </button>
              </div>
            </div>
          </div>
        `;
      })() : nothing}

      ${this.showAddForm && this.isMobile ? this.renderMobileAddSheet() : nothing}
    `;
  }

  /** Manual "Add transaction" as a sheet, replacing the desktop inline form. */
  private renderMobileAddSheet() {
    const isTransfer = this.transactionMode === 'transfer';
    const concreteAccountOptions = this.accounts.map(a => ({
      value: a.id,
      label: a.name,
      icon: accountIcon(a),
    }));

    return bottomSheet({
      open: true,
      onDismiss: () => { this.showAddForm = false; },
      content: html`
        <div class="m-sheet-title">${i18n.t('expenses.add_manual_title')}</div>

        <div style="display: flex; gap: 8px; margin-bottom: 16px;">
          <button
            class="m-filter-chip ${this.transactionMode === 'expense' ? 'selected' : ''}"
            style="flex: 1; justify-content: center;"
            @click="${() => { this.transactionMode = 'expense'; }}">
            ${i18n.t('transfers.type_expense')}
          </button>
          <button
            class="m-filter-chip ${this.transactionMode === 'income' ? 'selected' : ''}"
            style="flex: 1; justify-content: center;"
            @click="${() => { this.transactionMode = 'income'; }}">
            ${i18n.t('transfers.type_income')}
          </button>
          <button
            class="m-filter-chip ${this.transactionMode === 'transfer' ? 'selected' : ''}"
            style="flex: 1; justify-content: center;"
            @click="${() => {
              this.transactionMode = 'transfer';
              if (!this.transferForm.fromAccountId && this.selectedAccountId) {
                this.transferForm = { ...this.transferForm, fromAccountId: this.selectedAccountId };
              }
            }}">
            ${i18n.t('transfers.type_transfer')}
          </button>
        </div>

        ${isTransfer ? html`
          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.date')}</span>
            <input
              class="m-field"
              type="date"
              .value="${this.transferForm.date}"
              @input="${(e: any) => {
                this.transferForm = { ...this.transferForm, date: e.target.value };
              }}" />
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.amount')}</span>
            <input
              class="m-field"
              type="number"
              inputmode="decimal"
              step="0.01"
              min="0.01"
              placeholder="10.00"
              .value="${this.transferForm.amount || ''}"
              @input="${(e: any) => {
                this.transferForm = { ...this.transferForm, amount: parseFloat(e.target.value) || 0 };
              }}" />
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('transfers.from_account')}</span>
            <select
              class="m-field"
              style="border-radius: 12px; width: 100%;"
              .value="${this.transferForm.fromAccountId}"
              @change="${(e: any) => {
                this.transferForm = { ...this.transferForm, fromAccountId: e.target.value };
              }}">
              <option value="">-- ${i18n.t('transfers.from_account')} --</option>
              ${concreteAccountOptions.map(acc => html`
                <option value="${acc.value}" ?selected="${acc.value === this.transferForm.fromAccountId}">
                  ${acc.icon} ${acc.label}
                </option>
              `)}
            </select>
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('transfers.to_account')}</span>
            <select
              class="m-field"
              style="border-radius: 12px; width: 100%;"
              .value="${this.transferForm.toAccountId}"
              @change="${(e: any) => {
                this.transferForm = { ...this.transferForm, toAccountId: e.target.value };
              }}">
              <option value="">-- ${i18n.t('transfers.to_account')} --</option>
              ${concreteAccountOptions.map(acc => html`
                <option value="${acc.value}" ?selected="${acc.value === this.transferForm.toAccountId}">
                  ${acc.icon} ${acc.label}
                </option>
              `)}
            </select>
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.description')}</span>
            <input
              class="m-field"
              type="text"
              placeholder="${i18n.t('common.description')}"
              .value="${this.transferForm.description}"
              @input="${(e: any) => {
                this.transferForm = { ...this.transferForm, description: e.target.value };
              }}" />
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.notes')}</span>
            <input
              class="m-field"
              type="text"
              placeholder="${i18n.t('common.notes')}"
              .value="${this.transferForm.notes || ''}"
              @input="${(e: any) => {
                this.transferForm = { ...this.transferForm, notes: e.target.value };
              }}" />
          </div>
        ` : html`
          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.date')}</span>
            <input
              class="m-field"
              type="date"
              .value="${this.newTransaction.date}"
              @input="${(e: any) => {
                this.newTransaction = { ...this.newTransaction, date: e.target.value };
              }}" />
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.description')}</span>
            <input
              class="m-field"
              type="text"
              .value="${this.newTransaction.description}"
              @input="${(e: any) => {
                this.newTransaction = { ...this.newTransaction, description: e.target.value };
              }}"
              @blur="${this.handleDescriptionBlur}" />
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.amount')}</span>
            <input
              class="m-field"
              type="number"
              inputmode="decimal"
              placeholder="${this.transactionMode === 'income' ? '10.00' : '-10.00'}"
              .value="${this.newTransaction.amount || ''}"
              @input="${(e: any) => {
                this.newTransaction = { ...this.newTransaction, amount: parseFloat(e.target.value) || 0 };
              }}" />
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.category')}</span>
            <filterable-select
              .value="${this.newTransaction.categoryId || 'uncategorized'}"
              .options="${this.getCategoryOptions(true)}"
              .placeholder="${i18n.t('common.category')}"
              @change="${(e: CustomEvent) => {
                if (e.detail.value === 'new_category_inline') {
                  this.showAddCategoryModal = true;
                  return;
                }
                this.newTransaction = {
                  ...this.newTransaction,
                  categoryId: e.detail.value === 'uncategorized' ? '' : e.detail.value,
                };
              }}">
            </filterable-select>
          </div>

          <div class="m-field-group">
            <span class="m-section-label">${i18n.t('common.notes')}</span>
            <input
              class="m-field"
              type="text"
              .value="${this.newTransaction.notes || ''}"
              @input="${(e: any) => {
                this.newTransaction = { ...this.newTransaction, notes: e.target.value };
              }}" />
          </div>
          ${this.renderExceptionalDraft()}
        `}

        <div style="display: flex; gap: 12px; margin-top: 16px;">
          <button class="m-btn outlined" style="flex: 1" @click="${() => { this.showAddForm = false; }}">
            ${i18n.t('common.cancel')}
          </button>
          <button class="m-btn" style="flex: 1" @click="${this.createTransaction}">
            ${i18n.t('common.save')}
          </button>
        </div>
      `,
    });
  }

  // ------------------------------------------------------------------
  // Desktop layout (> 600px)
  // ------------------------------------------------------------------

  /** The side column only earns its keep while the table still gets ~640px. */
  private get showSideColumn() {
    return contentWidth(this.viewportWidth) - 340 >= 640;
  }

  /** Below this the table sheds a few pixels per column and the expand unindents. */
  private get tightTable() {
    return this.viewportWidth < 1100;
  }

  private get tableColumns() {
    return this.tightTable
      ? '40px 92px minmax(140px, 1fr) minmax(132px, 196px) minmax(100px, 124px) 36px'
      : '40px 100px minmax(180px, 1fr) minmax(160px, 216px) minmax(112px, 132px) 40px';
  }

  /** `−€1,150.00` / `+€3,240.00`, with a real minus sign. */
  private signedMoney(value: number) {
    return `${value < 0 ? '−' : '+'}${this.money(value)}`;
  }

  /** The calculated balance: signed money, or for a card the amount owed. */
  private balanceText(value: number) {
    return this.isCredit ? `${value < 0 ? '−' : ''}${this.money(value)}` : this.signedMoney(value);
  }

  /**
   * Spend per category id across the filtered set, before any roll-up. Income
   * and transfers are excluded; rows pointing nowhere land under `uncategorized`.
   */
  private get filteredSpendByCategory(): Map<string, number> {
    const spend = new Map<string, number>();
    const types = new Map(this.categories.map(c => [c.id, c.type || 'EXPENSE']));
    const wanted = this.filterCategoryId ? categoryFilter(this.filterCategoryId, this.categories) : () => true;

    this.filteredTransactions.forEach(tx => {
      if (tx.isTransfer) return;
      // As in the reports: a split counts on each of its parts, and money that
      // comes back into an expense category offsets what was spent there.
      countedLines(tx).forEach((line: any) => {
        // Of a divided one, only the parts that were asked for
        if (!wanted(line.categoryId)) return;
        const amount = Number(line.amount) || 0;
        const type = types.get(line.categoryId);
        if (amount > 0 && type !== 'EXPENSE') return;
        const key = type ? line.categoryId : 'uncategorized';
        spend.set(key, (spend.get(key) ?? 0) - amount);
      });
    });

    return spend;
  }

  /** Budgets are for whole months, so only these periods can be compared. */
  private get canCompareBudget() {
    return this.dateFilterMode === 'month' || this.dateFilterMode === 'year';
  }

  /**
   * Spend across the filtered set at the panel's grouping level, ranked, each
   * row with its budget where there is one. The budget's own figures cover the
   * whole period, so a search narrows the amounts but not what is left.
   */
  private get budgetPanel() {
    const spend = this.filteredSpendByCategory;
    const bySub = this.budgetGroupLevel === 'sub';
    const budgets = new Map((this.budgetReport?.items ?? []).map(item => [item.id, item]));

    const childrenOf = (id: string) => this.categories.filter(c => c.parentId === id);
    const scope = bySub
      // Leaves, plus any group holding spend of its own — that spend belongs to
      // no child and would otherwise drop out of the panel entirely.
      ? this.categories.filter(c => childrenOf(c.id).length === 0 || (spend.get(c.id) ?? 0) > 0)
      : this.categories.filter(c => !c.parentId);

    const rows = scope
      .map(cat => {
        const isGroup = childrenOf(cat.id).length > 0;
        // A group rolls up its children's spend; its own budget caps the lot.
        const spent = bySub
          ? spend.get(cat.id) ?? 0
          : [cat, ...childrenOf(cat.id)].reduce((sum, c) => sum + (spend.get(c.id) ?? 0), 0);
        // A group's budget covers the whole family, so it means nothing against
        // the sliver of spend booked directly on the group — and counting it
        // here would double up with the children's own budgets.
        const budget = bySub && isGroup ? null : budgets.get(cat.id) ?? null;
        return {
          id: cat.id,
          icon: cat.icon || '',
          name: cat.name,
          spent,
          budget,
          groupOwnSpend: bySub && isGroup,
          unknown: false,
        };
      })
      .filter(row => row.spent > 0);

    const uncategorized = spend.get('uncategorized') ?? 0;
    if (uncategorized > 0) {
      rows.push({
        id: 'uncategorized',
        icon: '',
        name: i18n.t('common.uncategorized'),
        spent: uncategorized,
        budget: null,
        groupOwnSpend: false,
        unknown: true,
      });
    }

    rows.sort((a, b) => b.spent - a.spent);

    // A yearly budget is not this month's money, so a month's sums skip it
    const summed = rows
      .map(row => row.budget)
      .filter(budget => !!budget
        && (this.budgetReport?.kind !== 'month' || budget.period === 'MONTHLY')) as BudgetItem[];
    return {
      rows,
      sum: rows.reduce((total, row) => total + row.spent, 0),
      budgetedSpent: summed.reduce((total, budget) => total + budget.spent, 0),
      budgetTotal: summed.reduce((total, budget) => total + budget.available, 0),
      overCount: rows.filter(row => row.budget?.over).length,
    };
  }

  /** Every popover on the screen closes on a click that isn't one of theirs. */
  private closeDesktopMenus() {
    this.showAccountMenu = false;
    this.showPeriodSheet = false;
    this.showFilterMenu = false;
    this.showPageSizeMenu = false;
    this.catCellFor = null;
    this.rowCatMenu = false;
  }

  private toggleDensity() {
    this.density = this.density === 'compact' ? 'comfortable' : 'compact';
    localStorage.setItem('priperfin_row_density', this.density);
  }

  /** Opens a row's inline expand, seeding the draft from the transaction. */
  private toggleRow(tx: any) {
    if (this.openRowId === tx.id) {
      this.openRowId = null;
      this.rowDraft = null;
      this.rowCatMenu = false;
      return;
    }
    this.openRowId = tx.id;
    this.rowCatMenu = false;
    this.rowDraft = {
      categoryId: tx.categoryId || 'uncategorized',
      date: new Date(tx.date).toISOString().split('T')[0],
      amount: (Number(tx.amount) || 0).toFixed(2),
      notes: tx.notes || '',
    };
  }

  /**
   * Writes only the fields the draft actually changed, so an untouched row is
   * never PATCHed and the imported-row confirmation only fires when it must.
   */
  private async saveOpenRow(tx: any) {
    const draft = this.rowDraft;
    if (!draft) return;

    const originalDate = new Date(tx.date).toISOString().split('T')[0];
    const amount = parseFloat(draft.amount);
    const changed: [string, any][] = [];

    if (draft.categoryId !== (tx.categoryId || 'uncategorized')) changed.push(['categoryId', draft.categoryId]);
    if (this.isValidIsoDate(draft.date) && draft.date !== originalDate) changed.push(['date', draft.date]);
    if (Number.isFinite(amount) && amount !== Number(tx.amount)) changed.push(['amount', amount]);
    if (draft.notes !== (tx.notes || '')) changed.push(['notes', draft.notes]);

    // An imported row carries the bank's own date, amount and description; the
    // old cell editor asked before touching those and so does this.
    const locked = changed.some(([f]) => f === 'date' || f === 'amount');
    if (tx.externalId && locked) {
      const proceed = await this.askConfirm(
        i18n.t('desktop.imported_edit_confirm'),
        i18n.t('common.save'),
      );
      if (!proceed) return;
    }

    for (const [field, value] of changed) {
      await this.saveField(tx.id, field, value);
    }

    this.openRowId = null;
    this.rowDraft = null;
    this.rowCatMenu = false;
  }

  private clearAllFilters() {
    this.filterCategoryId = '';
    this.filterType = 'all';
    this.filterMinAmount = null;
    this.filterMaxAmount = null;
    this.filterText = '';
    this.filterDateFrom = '';
    this.filterDateTo = '';
    this.currentPage = 1;
  }

  /** One chip per active filter, each removable on its own. */
  private get filterChips() {
    const chips: { label: string; clear: () => void }[] = [];

    if (this.filterType && this.filterType !== 'all') {
      const typeLabel = this.filterType === 'transfer'
        ? i18n.t('transfers.transfers')
        : this.filterType === 'income'
          ? i18n.t('common.income')
          : i18n.t('common.expenses');
      chips.push({
        label: typeLabel,
        clear: () => { this.filterType = 'all'; this.currentPage = 1; },
      });
    }

    if (this.filterCategoryId) {
      const category = this.categories.find(c => c.id === this.filterCategoryId);
      chips.push({
        label: this.filterCategoryId === 'uncategorized'
          ? i18n.t('common.uncategorized')
          : `${category?.icon ?? ''} ${category?.name ?? ''}`.trim(),
        clear: () => { this.filterCategoryId = ''; this.currentPage = 1; },
      });
    }

    if (this.filterMinAmount !== null || this.filterMaxAmount !== null) {
      const min = this.filterMinAmount !== null ? this.money(this.filterMinAmount, 0) : '';
      const max = this.filterMaxAmount !== null ? this.money(this.filterMaxAmount, 0) : '';
      chips.push({
        label: min && max ? `${min} – ${max}` : min ? `≥ ${min}` : `≤ ${max}`,
        clear: () => {
          this.filterMinAmount = null;
          this.filterMaxAmount = null;
          this.currentPage = 1;
        },
      });
    }

    if (this.filterDateFrom || this.filterDateTo) {
      chips.push({
        label: `${this.filterDateFrom || '…'} → ${this.filterDateTo || '…'}`,
        clear: () => {
          this.filterDateFrom = '';
          this.filterDateTo = '';
          this.currentPage = 1;
        },
      });
    }

    if (this.filterText) {
      chips.push({
        label: `"${this.filterText}"`,
        clear: () => { this.filterText = ''; this.currentPage = 1; },
      });
    }

    return chips;
  }

  private renderDesktop() {
    return html`
      <div class="d-screen" @click="${() => this.closeDesktopMenus()}">
        ${this.renderDesktopHeader()}
        ${this.renderDesktopStrip()}
        ${this.selectedTransactions.size > 0
          ? this.renderDesktopBulkRow()
          : this.renderDesktopFilterRow()}

        <div
          class="d-content"
          style="grid-template-columns: ${this.showSideColumn ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)'}">
          ${this.renderDesktopTable()}
          ${this.showSideColumn ? this.renderDesktopSide() : nothing}
        </div>

        ${this.renderSharedModals()}
        ${this.showAddForm ? this.renderDesktopAddModal() : nothing}
      </div>
    `;
  }

  private renderDesktopHeader() {
    const account = this.selectedAccount;

    return html`
      <div class="d-header">
        <h1>${i18n.t('nav.expenses')}</h1>

        <div class="dx-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <button
            class="d-account-chip"
            @click="${() => {
              const open = this.showAccountMenu;
              this.closeDesktopMenus();
              this.showAccountMenu = !open;
            }}">
            ${icon('account_balance', 18)}
            <span>${account ? account.name : i18n.t('reports.all_accounts')}</span>
            ${icon('expand_more', 18)}
          </button>
          ${this.showAccountMenu ? html`
            <div class="dx-pop">
              <div class="dx-pop-list">
                ${this.getAccountOptions().map(option => html`
                  <button
                    class="dx-pop-row ${option.value === this.selectedAccountId ? 'selected' : ''}"
                    @click="${() => {
                      this.showAccountMenu = false;
                      if (option.value === this.selectedAccountId) return;
                      this.selectedAccountId = option.value;
                      this.openRowId = null;
                      this.loadData(true);
                    }}">
                    <span class="d-emoji">${option.icon ?? ''}</span>
                    <span style="flex: 1; min-width: 0">${option.label}</span>
                    ${option.value === this.selectedAccountId ? icon('check', 18) : nothing}
                  </button>
                `)}
              </div>
            </div>
          ` : nothing}
        </div>

        <div class="dx-anchor" @click="${(e: Event) => e.stopPropagation()}">
          ${periodStepper({
            label: this.periodLabel(),
            open: this.showPeriodSheet,
            onPrev: () => this.stepPeriod(-1),
            onNext: () => this.stepPeriod(1),
            nextDisabled: this.isAtLatestPeriod(),
            prevLabel: i18n.t('mobile.prev_period'),
            nextLabel: i18n.t('mobile.next_period'),
            onLabel: () => {
              const open = this.showPeriodSheet;
              this.closeDesktopMenus();
              if (!open) this.openPeriodSheet();
            },
          })}
          ${this.showPeriodSheet ? this.renderPeriodPopover() : nothing}
        </div>

        <div class="d-spacer"></div>

        <div class="d-search">
          ${icon('search', 20)}
          <input
            type="text"
            placeholder="${i18n.t('desktop.search_transactions')}"
            .value="${this.filterText}"
            @input="${(e: any) => { this.filterText = e.target.value; this.currentPage = 1; }}"
            @keydown="${(e: KeyboardEvent) => { if (e.key === 'Enter') this.searchAllYears(); }}" />
        </div>

        <button
          class="d-icon-btn"
          title="${i18n.t('expenses.import_csv')}"
          @click="${() => { this.showWizard = true; }}">
          ${icon('upload_file', 20)}
        </button>
        <button
          class="d-icon-btn"
          title="${i18n.t('bank_sync.sync_all')}"
          ?disabled="${this.bankSyncing}"
          @click="${this.handleBankSync}">
          ${icon(this.bankSyncing ? 'sync_problem' : 'sync', 20)}
        </button>
        <button
          class="d-icon-btn"
          title="${i18n.t('desktop.row_density')}"
          @click="${() => this.toggleDensity()}">
          ${icon(this.density === 'compact' ? 'density_small' : 'density_medium', 20)}
        </button>

        <button class="d-btn" @click="${() => { this.showAddForm = true; }}">
          ${icon('add', 20)}
          <span>${i18n.t('mobile.add_transaction')}</span>
        </button>
      </div>
    `;
  }

  /** The month/year/custom picker behind the stepper's centre label. */
  private renderPeriodPopover() {
    const now = new Date();
    const modes: { value: DateFilterMode; label: string }[] = [
      { value: 'month', label: i18n.t('filters.mode_month') },
      { value: 'year', label: i18n.t('filters.mode_year') },
      { value: 'custom', label: i18n.t('filters.mode_custom') },
      { value: 'all_time', label: i18n.t('filters.mode_all_time') },
    ];

    return html`
      <div class="dx-pop wide">
        <div class="dx-pop-title">${i18n.t('mobile.period')}</div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px; padding: 0 6px 8px">
          ${modes.map(mode => html`
            <button
              class="d-chip ${this.sheetMode === mode.value ? '' : 'outlined'}"
              @click="${() => { this.sheetMode = mode.value; }}">
              <span>${mode.label}</span>
            </button>
          `)}
        </div>

        ${this.sheetMode === 'month' || this.sheetMode === 'year' ? html`
          <div class="dx-year-row">
            <button class="d-icon-btn small" @click="${() => { this.sheetYear -= 1; }}">
              ${icon('chevron_left', 20)}
            </button>
            <span>${this.sheetYear}</span>
            <button
              class="d-icon-btn small"
              ?disabled="${this.sheetYear >= now.getFullYear()}"
              @click="${() => { this.sheetYear += 1; }}">
              ${icon('chevron_right', 20)}
            </button>
          </div>
        ` : nothing}

        ${this.sheetMode === 'month' ? html`
          <div class="dx-month-grid">
            ${Array.from({ length: 12 }, (_, i) => i + 1).map(m => {
              const name = new Date(this.sheetYear, m - 1, 1)
                .toLocaleString(i18n.getLocale(), { month: 'short' })
                .replace('.', '');
              const future = this.sheetYear > now.getFullYear()
                || (this.sheetYear === now.getFullYear() && m > now.getMonth() + 1);
              return html`
                <button
                  class="dx-month ${this.sheetMonth === m ? 'selected' : ''} ${future ? 'future' : ''}"
                  @click="${() => { this.sheetMonth = m; }}">
                  ${name.charAt(0).toUpperCase()}${name.slice(1)}
                </button>
              `;
            })}
          </div>
        ` : nothing}

        ${this.sheetMode === 'custom' ? html`
          <div style="display: flex; gap: 8px; padding: 0 6px 8px">
            <input
              class="d-input mono"
              type="text"
              inputmode="numeric"
              placeholder="${i18n.t('common.date_format')}"
              .value="${this.sheetStartDate}"
              @input="${(e: any) => { this.sheetStartDate = this.normalizeDateInput(e.target.value); }}" />
            <input
              class="d-input mono"
              type="text"
              inputmode="numeric"
              placeholder="${i18n.t('common.date_format')}"
              .value="${this.sheetEndDate}"
              @input="${(e: any) => { this.sheetEndDate = this.normalizeDateInput(e.target.value); }}" />
          </div>
        ` : nothing}

        <div style="display: flex; justify-content: flex-end; padding: 0 6px 4px">
          <button class="d-btn small plain" @click="${() => this.applyPeriodSheet()}">
            ${i18n.t('mobile.apply')}
          </button>
        </div>
      </div>
    `;
  }

  private renderDesktopStrip() {
    const totalBalance = Number.isFinite(this.totalBalance) ? this.totalBalance : null;
    const verified = Number.isFinite(this.verifiedBalance) ? this.verifiedBalance : null;
    // For synced accounts the two figures here cannot be subtracted: the bank's
    // is its balance now, ours is scoped to the selected period. The cell says
    // how fresh the bank's is, or how far off the bank check found them.
    const bankSynced = this.isBankSynced;
    const difference = !bankSynced && totalBalance !== null && verified !== null ? verified - totalBalance : null;
    const balanced = difference !== null && Math.abs(difference) < 0.01;
    const bankOff = bankSynced ? this.bankDifference : '';
    const net = this.monthlyStats.income - this.monthlyStats.expense;
    const reviewCount = this.needsReviewTransactions.length;
    const wallet = this.selectedWallet;

    return html`
      <div class="d-strip">
        ${wallet ? html`
        <div class="d-strip-cell">
          <span class="m-icon" style="font-size: 20px; color: var(--md-sys-color-on-surface-variant)">account_balance_wallet</span>
          <div>
            <div class="d-strip-label">${i18n.t('cash.account_type')}</div>
            <div class="d-strip-value text">
              <a href="${this.walletLink(wallet.id)}" style="color: var(--md-sys-color-primary)">${i18n.t('cash.open')}</a>
            </div>
          </div>
        </div>
        ` : html`
        <div class="d-strip-cell" title="${bankSynced ? this.bankBalanceCaption() : ''}">
          <span
            class="m-icon"
            style="font-size: 20px; color: ${bankSynced
              ? bankOff ? 'var(--md-sys-color-error)' : 'var(--pf-positive)'
              : difference === null
                ? 'var(--md-sys-color-outline)'
                : balanced
                  ? 'var(--pf-positive)'
                  : 'var(--md-sys-color-error)'}">
            ${bankSynced ? bankOff ? 'warning' : 'sync' : difference === null ? 'help' : balanced ? 'check_circle' : 'warning'}
          </span>
          <div>
            <div class="d-strip-label">
              ${bankSynced ? i18n.t('desktop.synced_with_bank') : i18n.t('desktop.reconciled')}
            </div>
            <div class="d-strip-value text">
              ${bankSynced
                ? bankOff
                  ? html`<a href="bank-check" style="color: var(--md-sys-color-error)">${bankOff}</a>`
                  : this.formatSyncTimestamp(this.bankBalanceAsOf)
                : difference === null
                  ? '—'
                  : balanced
                    ? i18n.t('desktop.no_discrepancy')
                    : i18n.t('desktop.off_by', { amount: this.money(difference) })}
            </div>
          </div>
        </div>

        <div class="d-strip-divider"></div>

        <div class="d-strip-cell" title="${bankSynced ? this.bankBalanceCaption() : ''}">
          <div>
            <div class="d-strip-label">
              ${bankSynced ? i18n.t('expenses.verified_balance') : i18n.t('desktop.verified_balance')}
            </div>
            ${bankSynced ? html`
              <div class="d-strip-value ${verified === null ? 'muted' : ''}">
                ${verified === null ? '—' : `${verified < 0 ? '−' : ''}${this.money(verified)}`}
              </div>
            ` : html`
              <div class="d-strip-edit">
                <span class="d-strip-prefix">${this.symbol}</span>
                <input
                  class="d-strip-input"
                  style="width: 96px"
                  type="number"
                  step="0.01"
                  .value="${verified ?? ''}"
                  @change="${this.updateVerifiedBalance}" />
              </div>
            `}
          </div>
        </div>
        `}

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">
              ${wallet ? i18n.t('cash.count_held') : this.isCredit ? i18n.t('expenses.amount_owed') : i18n.t('desktop.system_balance')}
            </div>
            <div class="d-strip-value ${totalBalance === null ? 'muted' : ''}">
              ${totalBalance === null ? '—' : wallet ? this.money(totalBalance) : this.balanceText(totalBalance)}
            </div>
          </div>
        </div>

        <div class="d-strip-divider"></div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('common.income')}</div>
            <div class="d-strip-value positive">+${this.money(this.monthlyStats.income)}</div>
          </div>
        </div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('common.expenses')}</div>
            <div class="d-strip-value negative">−${this.money(this.monthlyStats.expense)}</div>
          </div>
        </div>

        <div class="d-strip-cell">
          <div>
            <div class="d-strip-label">${i18n.t('expenses.net')}</div>
            <div class="d-strip-value ${net >= 0 ? 'positive' : 'negative'}">
              ${this.signedMoney(net)}
            </div>
          </div>
        </div>

        <div class="d-spacer"></div>

        ${reviewCount > 0 ? html`
          <div class="d-strip-cell tight">
            ${statusPill({
              kind: 'attention',
              glyph: 'help',
              label: i18n.t('desktop.uncategorised_count', { count: reviewCount }),
              onClick: () => {
                this.filterCategoryId = this.filterCategoryId === 'uncategorized' ? '' : 'uncategorized';
                this.currentPage = 1;
              },
            })}
          </div>
        ` : nothing}
      </div>
    `;
  }

  private renderDesktopFilterRow() {
    const chips = this.filterChips;

    return html`
      <div class="d-chip-row">
        ${icon('filter_list', 18)}
        ${chips.map(chip => html`
          <button class="d-chip" @click="${chip.clear}">
            <span>${chip.label}</span>
            ${icon('close', 16)}
          </button>
        `)}

        <div class="dx-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <button
            class="d-chip outlined"
            @click="${() => {
              const open = this.showFilterMenu;
              this.closeDesktopMenus();
              this.showFilterMenu = !open;
            }}">
            ${icon('add', 16)}
            <span>${i18n.t('desktop.add_filter')}</span>
          </button>
          ${this.showFilterMenu ? this.renderFilterPopover() : nothing}
        </div>

        ${chips.length > 0 ? html`
          <button class="d-link" style="padding: 0 8px" @click="${() => this.clearAllFilters()}">
            ${i18n.t('mobile.clear_all')}
          </button>
        ` : nothing}

        ${this.filterText.trim() ? html`
          <a class="d-link" style="padding: 0 8px; text-decoration: none" href="${searchLink(this.filterText)}">${i18n.t('search.all_years')}</a>
        ` : nothing}

        <div class="d-spacer"></div>
        <span class="d-count">
          ${i18n.t('desktop.match_count', {
            shown: this.filteredTransactions.length,
            total: this.listed.length,
          })}
        </span>
      </div>
    `;
  }

  private renderFilterPopover() {
    return html`
      <div class="dx-pop wide" style="padding: 12px">
        <div class="d-fields" style="grid-template-columns: repeat(2, minmax(120px, 1fr))">
          ${formField(i18n.t('transfers.type_all'), html`
            <select
              class="d-input"
              .value="${this.filterType}"
              @change="${(e: any) => { this.filterType = e.target.value; this.currentPage = 1; }}">
              <option value="all">${i18n.t('transfers.type_all')}</option>
              <option value="expense">${i18n.t('transfers.type_expense')}</option>
              <option value="income">${i18n.t('transfers.type_income')}</option>
              <option value="transfer">${i18n.t('transfers.type_transfer')}</option>
            </select>
          `, true)}

          ${formField(i18n.t('common.category'), html`
            <select
              class="d-input"
              .value="${this.filterCategoryId}"
              @change="${(e: any) => { this.filterCategoryId = e.target.value; this.currentPage = 1; }}">
              <option value="">${i18n.t('filters.all_categories')}</option>
              <option value="uncategorized">${i18n.t('common.uncategorized')}</option>
              ${this.getCategoryOptions(false)
                .filter(option => option.value !== 'uncategorized')
                .map(option => html`
                  <option value="${option.value}" ?selected="${option.value === this.filterCategoryId}">
                    ${option.indent ? '— ' : ''}${option.icon ?? ''} ${option.label}
                  </option>
                `)}
            </select>
          `, true)}

          ${formField(i18n.t('rules.min'), html`
            <input
              class="d-input amount"
              type="number"
              .value="${this.filterMinAmount ?? ''}"
              @input="${(e: any) => {
                this.filterMinAmount = e.target.value ? parseFloat(e.target.value) : null;
                this.currentPage = 1;
              }}" />
          `)}
          ${formField(i18n.t('rules.max'), html`
            <input
              class="d-input amount"
              type="number"
              .value="${this.filterMaxAmount ?? ''}"
              @input="${(e: any) => {
                this.filterMaxAmount = e.target.value ? parseFloat(e.target.value) : null;
                this.currentPage = 1;
              }}" />
          `)}

          ${formField(i18n.t('filters.from_date'), html`
            <input
              class="d-input mono"
              type="text"
              inputmode="numeric"
              placeholder="${i18n.t('common.date_format')}"
              .value="${this.filterDateFrom}"
              @input="${(e: any) => {
                this.filterDateFrom = this.normalizeDateInput(e.target.value);
                this.currentPage = 1;
              }}" />
          `)}
          ${formField(i18n.t('filters.to_date'), html`
            <input
              class="d-input mono"
              type="text"
              inputmode="numeric"
              placeholder="${i18n.t('common.date_format')}"
              .value="${this.filterDateTo}"
              @input="${(e: any) => {
                this.filterDateTo = this.normalizeDateInput(e.target.value);
                this.currentPage = 1;
              }}" />
          `)}
        </div>

        <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px">
          <button class="d-btn-text" @click="${() => this.clearAllFilters()}">
            ${i18n.t('filters.clear')}
          </button>
          <button class="d-btn small plain" @click="${() => { this.showFilterMenu = false; }}">
            ${i18n.t('mobile.apply')}
          </button>
        </div>
      </div>
    `;
  }

  /** Replaces the filter row while rows are selected, so nothing shifts down. */
  private renderDesktopBulkRow() {
    return html`
      <div class="d-chip-row">
        ${icon('checklist', 18)}
        <span class="d-strip-value text">
          ${i18n.t('mobile.selected_count', { count: this.selectedTransactions.size })}
        </span>

        <div class="dx-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <filterable-select
            .value=""
            .options="${[
              { value: '', label: i18n.t('bulk_actions.select_category') },
              ...this.getCategoryOptions(false).filter(option => option.value !== 'uncategorized'),
            ]}"
            .placeholder="${i18n.t('bulk_actions.select_category')}"
            .compact="${true}"
            @change="${(e: CustomEvent) => this.bulkUpdateCategory(e.detail.value)}"
            width="220px">
          </filterable-select>
        </div>

        <div class="dx-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <filterable-select
            .value=""
            .options="${[
              { value: '', label: i18n.t('bulk_actions.select_account') },
              { value: 'unassigned', label: i18n.t('bulk_actions.unassign') },
              ...this.accounts.map(account => ({
                value: account.id,
                label: account.name,
                icon: accountIcon(account),
              })),
            ]}"
            .placeholder="${i18n.t('bulk_actions.select_account')}"
            .compact="${true}"
            @change="${(e: CustomEvent) => this.bulkUpdateAccount(e.detail.value)}"
            width="220px">
          </filterable-select>
        </div>

        <button class="d-btn-text destructive" @click="${this.deleteSelected}">
          ${icon('delete', 18)}
          <span>${i18n.t('bulk_actions.delete_selected')}</span>
        </button>

        <div class="d-spacer"></div>
        <button class="d-link" @click="${() => { this.selectedTransactions = new Set(); }}">
          ${i18n.t('common.cancel')}
        </button>
      </div>
    `;
  }

  /** The rows of the table that are drawn; only a part of them when there are many. */
  private drawn: RowWindow = { from: 0, to: 0 };
  /** Kept while it is scrolled away, or the keyboard would lose its place. */
  private focusedRowId: string | null = null;

  private get rowHeight() {
    return this.density === 'compact' ? 36 : 44;
  }

  /** What of the table is on screen now. */
  private rowsOnScreen(rows: any[]): RowWindow {
    const scroller = this.renderRoot.querySelector('.d-rows');
    const open = this.openRowId ? rows.findIndex((tx) => tx.id === this.openRowId) : -1;
    const openHeight = open < 0 ? 0 : scroller?.querySelector('.d-row.open')?.parentElement?.offsetHeight ?? 0;
    return rowWindow({
      total: rows.length,
      rowHeight: this.rowHeight,
      scrollTop: scroller?.scrollTop ?? 0,
      // Never less than what fits, without having to measure it
      height: window.innerHeight,
      open: open < 0 ? null : { row: open, extra: Math.max(0, openHeight - this.rowHeight) },
    });
  }

  /** Draws the rows that came on screen, when they were not there yet. */
  private followScroll = () => {
    if (this.isMobile) return;
    const now = this.rowsOnScreen(this.pagedTransactions);
    if (now.from !== this.drawn.from || now.to !== this.drawn.to) this.requestUpdate();
  };

  private renderDesktopRows(rows: any[]) {
    // Rows that were opened or are being used stay, with what was typed in them
    const stay = [this.openRowId, this.catCellFor, this.focusedRowId]
      .filter((id) => id !== null)
      .map((id) => rows.findIndex((tx) => tx.id === id));
    this.drawn = this.rowsOnScreen(rows);
    return repeat(
      rowPieces(rows.length, this.drawn, stay),
      (piece) => ('row' in piece ? rows[piece.row].id : `gap-${piece.before}`),
      (piece) => 'row' in piece
        ? this.renderDesktopRow(rows[piece.row], piece.row)
        : html`<div style="height: ${piece.gap * this.rowHeight}px" aria-hidden="true"></div>`,
    );
  }

  private renderDesktopTable() {
    const rows = this.pagedTransactions;
    const allSelected = rows.length > 0 && rows.every(tx => this.selectedTransactions.has(tx.id));
    const sortGlyph = this.sortDirection === 'asc' ? 'arrow_upward' : 'arrow_downward';
    const header = (label: string, sortField: string, right = false) => html`
      <button
        class="d-th ${this.sortField === sortField ? 'sorted' : ''} ${right ? 'right' : ''}"
        @click="${() => this.toggleSort(sortField)}">
        <span>${label}</span>
        ${this.sortField === sortField ? icon(sortGlyph, 16) : nothing}
      </button>
    `;

    return html`
      <div class="d-panel">
        <div
          class="d-rows"
          style="flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden"
          @scroll="${this.followScroll}">
          <div class="d-thead" style="grid-template-columns: ${this.tableColumns}">
            <div class="d-check-cell">
              <button
                class="d-checkbox"
                role="checkbox"
                aria-checked="${allSelected}"
                aria-label="${i18n.t('mobile.select_all')}"
                @click="${(e: Event) => {
                  e.stopPropagation();
                  this.selectedTransactions = allSelected
                    ? new Set()
                    : new Set(rows.map(tx => tx.id));
                }}">
                ${allSelected ? icon('check', 14) : nothing}
              </button>
            </div>
            ${header(i18n.t('common.date'), 'date')}
            ${header(i18n.t('common.description'), 'description')}
            ${header(i18n.t('common.category'), 'categoryId')}
            ${header(i18n.t('common.amount'), 'amount', true)}
            <div></div>
          </div>

          ${this.loading
            ? this.renderDesktopSkeletons()
            : rows.length === 0
              ? html`
                <div class="d-empty-row">
                  ${i18n.t('mobile.no_transactions_for', { period: this.periodLabel() })}
                  ${this.filterText.trim() ? html`
                    <a class="d-link" style="text-decoration: none" href="${searchLink(this.filterText)}">${i18n.t('search.all_years')}</a>
                  ` : nothing}
                </div>
              `
              : this.renderDesktopRows(rows)}
        </div>

        ${this.renderDesktopTableFooter()}
      </div>
    `;
  }

  private renderDesktopSkeletons() {
    const height = this.rowHeight;
    return html`
      ${Array.from({ length: 10 }, (_, i) => html`
        <div
          style="display: flex; align-items: center; gap: 16px; height: ${height}px; padding: 0 16px;
            border-bottom: 1px solid var(--md-sys-color-surface-container-high)"
          aria-hidden="true">
          ${skeleton('84px', '12px', i % 2 === 1)}
          ${skeleton('40%', '12px', i % 2 === 1)}
          ${skeleton('120px', '12px', i % 2 === 1)}
          <div style="flex: 1"></div>
          ${skeleton('88px', '12px', i % 2 === 1)}
        </div>
      `)}
    `;
  }

  private renderDesktopRow(tx: any, index: number) {
    const open = this.openRowId === tx.id;
    const selected = this.selectedTransactions.has(tx.id);
    const amount = Number(tx.amount) || 0;
    const height = this.rowHeight;
    const rowClass = open ? 'open' : selected ? 'selected' : index % 2 === 1 ? 'zebra' : '';

    return html`
      <div
        @focusin="${() => { this.focusedRowId = tx.id; }}"
        @focusout="${() => { this.focusedRowId = null; }}">
        <div
          class="d-row ${rowClass}"
          style="grid-template-columns: ${this.tableColumns}; height: ${height}px"
          role="button"
          tabindex="0"
          @click="${() => this.toggleRow(tx)}">
          <div class="d-check-cell">
            <button
              class="d-checkbox"
              role="checkbox"
              aria-checked="${selected}"
              aria-label="${i18n.t('mobile.select_mode')}"
              @click="${(e: Event) => { e.stopPropagation(); this.toggleSelection(tx.id); }}">
              ${selected ? icon('check', 14) : nothing}
            </button>
          </div>

          <div class="d-row-date">${new Date(tx.date).toISOString().split('T')[0]}</div>

          <div style="min-width: 0; padding-right: 16px">
            <div class="d-row-desc" title="${tx.description}">${this.pendingChip(tx)}${this.exceptionalChip(tx)}${titleOf(tx)}</div>
          </div>

          ${this.renderDesktopCategoryCell(tx)}

          <div class="d-row-amount ${amount >= 0 ? 'positive' : ''} ${tx.pending ? 'amount-pending' : ''}">${this.signedMoney(amount)}</div>

          <div class="d-row-chevron">${icon(open ? 'expand_less' : 'expand_more', 20)}</div>
        </div>

        ${open ? this.renderDesktopRowExpand(tx) : nothing}
      </div>
    `;
  }

  /** Set / suggested / empty, and a one-click category picker on top of it. */
  private renderDesktopCategoryCell(tx: any) {
    if (tx.isTransfer || tx.cashKey) {
      const transfer = this.categoryLabel(tx)!;
      return html`
        <div class="dx-cat-cell" style="cursor: default;" title="${transfer.name}">
          <span class="d-emoji">${transfer.icon}</span>
          <span class="dx-cat-name" style="font-weight: 500">${transfer.name}</span>
        </div>
      `;
    }

    const category = this.categories.find(c => c.id === tx.categoryId);
    const suggestion = this.suggestionFor(tx);
    const editing = this.catCellFor === tx.id;

    return html`
      <button
        class="dx-cat-cell"
        title="${i18n.t('desktop.change_category')}"
        @click="${(e: Event) => {
          e.stopPropagation();
          const wasOpen = editing;
          this.closeDesktopMenus();
          this.catCellFor = wasOpen ? null : tx.id;
          this.rowCatQuery = '';
        }}">
        ${editing
          ? html`
            ${this.renderCategoryMenu(async id => {
              this.catCellFor = null;
              await this.updateCategory(tx.id, id);
            })}
            <span style="display: flex; align-items: center; gap: 8px; color: var(--md-sys-color-primary)">
              ${icon('edit', 18)}
              <span style="font: 400 14px/18px 'Roboto', sans-serif">${i18n.t('desktop.choose_category')}</span>
            </span>
          `
          : tx.splits && tx.splits.length > 0
            ? html`
              <span class="d-emoji">🔀</span>
              <span class="dx-cat-name">${i18n.t('mobile.split')} (${tx.splits.length})</span>
            `
            : category
              ? html`
                <span class="d-emoji">${category.icon || ''}</span>
                <span class="dx-cat-name">${category.name}</span>
              `
              : suggestion
                ? html`
                  <span class="dx-suggestion" title="${suggestion.reason}">
                    <span>${suggestion.category.name}?</span>
                    <button
                      class="dx-accept"
                      title="${i18n.t('mobile.accept')}"
                      @click="${(e: Event) => {
                        e.stopPropagation();
                        this.updateCategory(tx.id, suggestion.categoryId);
                      }}">
                      ${icon('check_circle', 16)}
                    </button>
                    <button
                      class="dx-reject"
                      title="${i18n.t('suggestions.dismiss')}"
                      @click="${(e: Event) => { e.stopPropagation(); this.rejectSuggestion(suggestion.key); }}">
                      ${icon('cancel', 16)}
                    </button>
                  </span>
                `
                : html`<span class="dx-cat-empty">${i18n.t('common.uncategorized')}</span>`}
      </button>
    `;
  }

  /** Searchable category list, shared by the row cell and the row expand. */
  private renderCategoryMenu(onPick: (categoryId: string) => void) {
    const query = this.rowCatQuery.trim().toLowerCase();
    const options = this.getCategoryOptions(false)
      .filter(option => !query || String(option.label).toLowerCase().includes(query));

    return html`
      <div class="dx-pop" style="min-width: 224px" @click="${(e: Event) => e.stopPropagation()}">
        <div class="dx-pop-search">
          ${icon('search', 18)}
          <input
            type="text"
            placeholder="${i18n.t('mobile.search_categories')}"
            .value="${this.rowCatQuery}"
            @input="${(e: any) => { this.rowCatQuery = e.target.value; }}" />
        </div>
        <div class="dx-pop-list">
          ${options.map(option => html`
            <button
              class="dx-pop-row ${option.indent ? 'child' : ''}"
              @click="${(e: Event) => { e.stopPropagation(); onPick(option.value); }}">
              <span class="d-emoji">${option.icon ?? ''}</span>
              <span>${option.label}</span>
            </button>
          `)}
        </div>
      </div>
    `;
  }

  private renderDesktopRowExpand(tx: any) {
    const draft = this.rowDraft;
    if (!draft) return nothing;

    if (tx.cashKey) {
      return html`
        <div
          class="d-expand"
          style="padding: 16px 8px 18px ${this.tightTable ? 20 : 148}px"
          @click="${(e: Event) => e.stopPropagation()}">
          <p style="margin: 0; text-wrap: pretty">${this.cashNote(tx)}</p>
          <div class="d-actions">
            <a class="d-btn small plain" style="text-decoration: none" href="${this.cashLink(tx)}">${i18n.t(lotOf(tx) ? 'cash.lot_say' : 'cash.open')}</a>
            <button class="d-btn-text" @click="${() => this.toggleRow(tx)}">${i18n.t('common.close')}</button>
          </div>
        </div>
      `;
    }

    if (tx.isTransfer) {
      const transfer = this.transferText(tx);

      return html`
        <div
          class="d-expand"
          style="padding: 16px 8px 18px ${this.tightTable ? 20 : 148}px"
          @click="${(e: Event) => e.stopPropagation()}">
          <div
            class="d-fields"
            style="grid-template-columns: minmax(160px, 216px) minmax(110px, 132px) minmax(110px, 132px) minmax(140px, 1fr)">
            ${formField(i18n.t('transfers.transfer'), html`
              <div style="display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: var(--md-sys-color-surface-container); border-radius: 8px; font-size: 13px; font-weight: 500; height: 36px; box-sizing: border-box;">
                <span>${transfer.icon}</span>
                <span>${transfer.name}</span>
              </div>
            `)}

            ${formField(i18n.t('common.date'), html`
              <input
                class="d-input mono"
                type="text"
                inputmode="numeric"
                placeholder="${i18n.t('common.date_format')}"
                .value="${draft.date}"
                @input="${(e: any) => {
                  this.rowDraft = { ...draft, date: this.normalizeDateInput(e.target.value) };
                }}" />
            `)}

            ${formField(i18n.t('common.amount'), html`
              <input
                class="d-input amount"
                type="number"
                step="0.01"
                .value="${draft.amount}"
                @input="${(e: any) => { this.rowDraft = { ...draft, amount: e.target.value }; }}" />
            `)}

            ${formField(i18n.t('common.notes'), html`
              <input
                class="d-input"
                type="text"
                placeholder="${i18n.t('common.notes')}"
                .value="${draft.notes}"
                @input="${(e: any) => { this.rowDraft = { ...draft, notes: e.target.value }; }}" />
            `)}
          </div>

          <div class="d-actions">
            <button class="d-btn small plain" @click="${() => this.saveOpenRow(tx)}">
              ${i18n.t('common.save')}
            </button>
            <button class="d-btn-text" @click="${() => this.toggleRow(tx)}">
              ${i18n.t('common.cancel')}
            </button>

            <div class="d-actions-divider"></div>

            <button class="d-btn-tonal" @click="${() => this.unlinkTransfer(tx)}">
              ${icon('link_off', 18)}
              <span>${this.unlinkLabel(tx)}</span>
            </button>

            <div class="d-spacer"></div>

            <button class="d-btn-text destructive" @click="${() => this.deleteTransaction(tx.id)}">
              ${icon('delete', 18)}
              <span>${i18n.t('common.delete')}</span>
            </button>
          </div>

          ${footnote('sync_alt', transfer.notice)}
        </div>
      `;
    }

    const category = this.categories.find(c => c.id === draft.categoryId);
    const account = this.accounts.find(a => a.id === tx.accountId);
    const provenance = tx.externalId
      ? i18n.t('desktop.imported_from', {
          source: `${account?.name ?? i18n.t('bank_sync.title')} · ${tx.description}`,
        })
      : i18n.t('desktop.manual_entry');

    return html`
      <div
        class="d-expand"
        style="padding: 16px 8px 18px ${this.tightTable ? 20 : 148}px"
        @click="${(e: Event) => e.stopPropagation()}">
        <div
          class="d-fields"
          style="grid-template-columns: minmax(160px, 216px) minmax(110px, 132px) minmax(110px, 132px) minmax(140px, 1fr)">
          ${formField(i18n.t('common.category'), html`
            <div class="dx-anchor" style="display: block">
              <button
                class="d-select primary"
                @click="${(e: Event) => {
                  e.stopPropagation();
                  this.rowCatMenu = !this.rowCatMenu;
                  this.rowCatQuery = '';
                }}">
                <span class="d-emoji">${category?.icon ?? ''}</span>
                <span class="d-select-value ${category ? '' : 'muted'}">
                  ${category?.name ?? i18n.t('common.uncategorized')}
                </span>
                ${icon('expand_more', 20)}
              </button>
              ${this.rowCatMenu
                ? this.renderCategoryMenu(id => {
                    this.rowDraft = { ...draft, categoryId: id };
                    this.rowCatMenu = false;
                  })
                : nothing}
            </div>
          `)}

          ${formField(i18n.t('common.date'), html`
            <input
              class="d-input mono"
              type="text"
              inputmode="numeric"
              placeholder="${i18n.t('common.date_format')}"
              .value="${draft.date}"
              @input="${(e: any) => {
                this.rowDraft = { ...draft, date: this.normalizeDateInput(e.target.value) };
              }}" />
          `)}

          ${formField(i18n.t('common.amount'), html`
            <input
              class="d-input amount"
              type="number"
              step="0.01"
              .value="${draft.amount}"
              @input="${(e: any) => { this.rowDraft = { ...draft, amount: e.target.value }; }}" />
          `)}

          ${formField(i18n.t('common.notes'), html`
            <input
              class="d-input"
              type="text"
              placeholder="${i18n.t('common.notes')}"
              .value="${draft.notes}"
              @input="${(e: any) => { this.rowDraft = { ...draft, notes: e.target.value }; }}" />
          `)}
        </div>

        <div class="d-actions">
          <button class="d-btn small plain" @click="${() => this.saveOpenRow(tx)}">
            ${i18n.t('common.save')}
          </button>
          <button class="d-btn-text" @click="${() => this.toggleRow(tx)}">
            ${i18n.t('common.cancel')}
          </button>

          <div class="d-actions-divider"></div>

          <button class="d-btn-tonal" @click="${() => this.openCreateRuleModal(tx)}">
            ${icon('rule', 18)}
            <span>${i18n.t('desktop.create_rule_from_this')}</span>
          </button>
          ${this.renderRecurringAction(tx, 'd-btn-tonal', 18)}
          ${tx.loan ? html`
            <button class="d-btn-tonal" @click="${() => this.unlinkTransfer(tx)}">
              ${icon('link_off', 18)}
              <span>${this.unlinkLabel(tx)}</span>
            </button>
          ` : html`
            <button
              class="d-icon-btn small"
              title="${i18n.t('table.split_transaction')}"
              @click="${() => this.openSplitModal(tx)}">
              ${icon('call_split', 18)}
            </button>
          `}
          <button
            class="d-icon-btn small"
            title="${i18n.t('table.set_balance_from_here')}"
            @click="${() => { this.balanceFrom = tx; }}">
            ${icon('anchor', 18)}
          </button>

          <div class="d-spacer"></div>

          <button class="d-btn-text destructive" @click="${() => this.deleteTransaction(tx.id)}">
            ${icon('delete', 18)}
            <span>${i18n.t('common.delete')}</span>
          </button>
        </div>

        ${this.renderPayee(tx, false)}
        ${this.renderAssetField(tx, 'd-input')}
        ${this.renderExceptionalField(tx)}
        ${footnote(tx.externalId ? 'lock' : 'info', provenance)}
        ${tx.loan ? footnote('percent', this.loanNote(tx)) : nothing}
        ${tx.splits?.length ? footnote('call_split', this.partsNote(tx)) : nothing}
        ${tx.pending ? footnote('schedule', i18n.t('bank_sync.pending_hint')) : nothing}
        ${tx.merchantCategoryCode ? footnote('storefront', i18n.t('desktop.merchant_category', { code: tx.merchantCategoryCode })) : nothing}
      </div>
    `;
  }

  private renderDesktopTableFooter() {
    const total = this.filteredTransactions.length;
    const from = total === 0 ? 0 : (this.currentPage - 1) * this.pageSize + 1;
    const to = Math.min(this.currentPage * this.pageSize, total);

    return html`
      <div class="d-tfoot">
        <span class="d-tfoot-label">${i18n.t('table.rows_per_page')}</span>

        <div class="dx-anchor" @click="${(e: Event) => e.stopPropagation()}">
          <button
            class="d-pill-select"
            @click="${() => {
              const open = this.showPageSizeMenu;
              this.closeDesktopMenus();
              this.showPageSizeMenu = !open;
            }}">
            <span>${this.pageSize}</span>
            ${icon('expand_more', 16)}
          </button>
          ${this.showPageSizeMenu ? html`
            <div class="dx-pop" style="bottom: calc(100% + 6px); top: auto; min-width: 140px">
              ${this.getPageSizeOptions().map(size => html`
                <button
                  class="dx-pop-row ${size === this.pageSize ? 'selected' : ''}"
                  @click="${() => {
                    this.pageSize = size;
                    this.currentPage = 1;
                    this._userChosePageSize = true;
                    this.showPageSizeMenu = false;
                  }}">
                  <span>${size}${size === total ? ` (${i18n.t('common.total')})` : ''}</span>
                </button>
              `)}
            </div>
          ` : nothing}
        </div>

        <div class="d-spacer"></div>

        <span class="d-tfoot-label">${i18n.t('desktop.range', { from, to, total })}</span>

        <button
          class="d-icon-btn small"
          ?disabled="${this.currentPage === 1}"
          aria-label="${i18n.t('mobile.prev_period')}"
          @click="${() => { this.currentPage -= 1; this.openRowId = null; }}">
          ${icon('chevron_left', 20)}
        </button>
        <button
          class="d-icon-btn small"
          ?disabled="${to >= total}"
          aria-label="${i18n.t('mobile.next_period')}"
          @click="${() => { this.currentPage += 1; this.openRowId = null; }}">
          ${icon('chevron_right', 20)}
        </button>
      </div>
    `;
  }

  private renderDesktopSide() {
    const { rows, sum, budgetedSpent, budgetTotal, overCount } = this.budgetPanel;
    const compare = this.canCompareBudget;
    const bySub = this.budgetGroupLevel === 'sub';

    const acrossKey = bySub
      ? (rows.length === 1 ? 'desktop.across_subcategory_one' : 'desktop.across_subcategories')
      : (rows.length === 1 ? 'desktop.across_category_one' : 'desktop.across_categories');
    const overKey = bySub
      ? (overCount === 1 ? 'desktop.over_budget_subcategory_one' : 'desktop.over_budget_subcategories')
      : (overCount === 1 ? 'desktop.over_budget_category_one' : 'desktop.over_budget_categories');

    return html`
      <div style="display: flex; flex-direction: column; gap: 12px; min-height: 0">
        <bank-check-teaser .checks="${this.bankChecks}"></bank-check-teaser>
        <upcoming-payments .overview="${this.recurring}"></upcoming-payments>
        <loan-teaser .loans="${this.loans}"></loan-teaser>
        <cash-teaser .wallets="${this.wallets}" .categories="${this.categories}" @changed="${() => this.loadData(true, true)}"></cash-teaser>
        <suggestion-teaser .count="${this.suggestionCount}"></suggestion-teaser>
        <div class="d-panel pad grow">
          <div class="d-panel-head">
            <span class="d-panel-title small">${i18n.t('desktop.where_it_went')}</span>
            <div class="d-spacer"></div>
            <span class="d-panel-caption">${i18n.t('desktop.filtered_set')}</span>
          </div>
          <div class="d-panel-caption">
            ${i18n.t(acrossKey, { amount: this.money(sum), count: rows.length })}
          </div>

          <div style="margin-top: 10px">
            ${segmented<'parent' | 'sub'>(
              [
                { value: 'parent', label: i18n.t('desktop.group_categories') },
                { value: 'sub', label: i18n.t('desktop.group_subcategories') },
              ],
              this.budgetGroupLevel,
              (level) => {
                this.budgetGroupLevel = level;
                localStorage.setItem('priperfin_budget_group_level', level);
              },
              true,
            )}
          </div>

          ${!compare
            ? html`
              <div class="d-panel-strip">
                <span class="d-panel-hint">${i18n.t('desktop.budget_hint_period')}</span>
              </div>
            `
            : budgetTotal > 0
              ? html`
                <div class="d-panel-strip">
                  <span class="d-panel-caption">
                    ${i18n.t('desktop.budgeted_of', {
                      spent: this.money(budgetedSpent),
                      budget: this.money(budgetTotal),
                    })}
                  </span>
                  <div class="d-spacer"></div>
                  ${overCount > 0
                    ? statusPill({
                        kind: 'warning',
                        compact: true,
                        label: i18n.t(overKey, { count: overCount }),
                      })
                    : nothing}
                </div>
              `
              : nothing}

          <div class="d-panel-body stack ${compare ? 'divided' : ''}">
            ${rows.length === 0
              ? html`<div class="d-panel-caption">${i18n.t('reports.no_data')}</div>`
              : rows.map(row => this.renderSideRow(row, sum, compare))}
          </div>
        </div>

      </div>
    `;
  }

  /**
   * One row of the "Where it went" panel. Without a budget to measure against
   * the bar keeps its original meaning — this category's share of the filtered
   * spend — so the panel stays readable in the periods budgets cannot reach.
   */
  private renderSideRow(
    row: {
      id: string;
      icon: string;
      name: string;
      spent: number;
      budget: BudgetItem | null;
      groupOwnSpend: boolean;
      unknown: boolean;
    },
    sum: number,
    compare: boolean,
  ) {
    // One figure drives both the bar and its label.
    const share = sum > 0 ? (row.spent / sum) * 100 : 0;
    const color = row.unknown
      ? 'var(--md-sys-color-outline)'
      : 'var(--md-sys-color-primary)';
    const base = {
      emoji: row.icon,
      name: row.name,
      amount: this.money(row.spent),
      color,
    };

    if (!compare) {
      return rankedBar({ ...base, percent: share, share: `${Math.round(share)}%` });
    }

    if (row.budget === null) {
      return rankedBar({
        ...base,
        percent: share,
        thick: true,
        divided: true,
        hint: row.groupOwnSpend
          ? i18n.t('desktop.group_own_spend')
          : i18n.t('desktop.no_budget_set'),
        // Nothing to set a budget on: the uncategorised bucket is not a
        // category, and a group already has one — just not at this level.
        caption: row.unknown || row.groupOwnSpend ? undefined : i18n.t('desktop.set_budget'),
        captionTone: 'link',
        onCaptionClick: () => this.navigateToCategoryBudget(row.name),
      });
    }

    const { budget } = row;
    const used = usedPercent(budget);
    const left = this.money(Math.abs(budget.remaining));

    return rankedBar({
      ...base,
      // Over budget the track spans the *spend*, so the overage past the tick is
      // drawn to scale instead of a bar pinned at 100%.
      percent: budgetBarPercent(budget),
      tickPercent: budget.over && budget.available > 0
        ? (budget.available / budget.spent) * 100
        : undefined,
      over: budget.over,
      thick: true,
      divided: true,
      hint: budgetHint(budget, this.budgetReport!, value => this.money(value)),
      caption: [
        budget.over
          ? i18n.t('desktop.over_by_short', { amount: left })
          : i18n.t('mobile.left_over', { amount: left }),
        used === null ? null : `${used}%`,
      ].filter(Boolean).join(' · '),
      captionTone: budget.over ? 'error' : 'muted',
    });
  }

  /** Opens Categories with the search seeded, so the row to budget is right there. */
  private navigateToCategoryBudget(name: string) {
    const basePath = getAppBasePath(document.baseURI);
    const url = new URL(`${basePath}categories`, window.location.origin);
    url.searchParams.set('q', name);
    window.location.href = url.href;
  }

  /** The manual add form, as a dialog rather than a card that shoves the table down. */
  private renderDesktopAddModal() {
    const draft = this.newTransaction;
    const isTransfer = this.transactionMode === 'transfer';
    const concreteAccountOptions = this.accounts.map(a => ({
      value: a.id,
      label: a.name,
      icon: accountIcon(a),
    }));

    return html`
      <div class="modal-overlay" @click="${() => { this.showAddForm = false; }}">
        <div
          class="modal"
          style="max-width: 640px"
          @click="${(e: Event) => e.stopPropagation()}">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
            <h3 style="margin: 0">${i18n.t('expenses.add_manual_title')}</h3>
            ${segmented<'expense' | 'income' | 'transfer'>(
              [
                { value: 'expense', label: i18n.t('transfers.type_expense') },
                { value: 'income', label: i18n.t('transfers.type_income') },
                { value: 'transfer', label: i18n.t('transfers.type_transfer') },
              ],
              this.transactionMode,
              (mode) => {
                this.transactionMode = mode;
                if (mode === 'transfer' && !this.transferForm.fromAccountId && this.selectedAccountId) {
                  this.transferForm = { ...this.transferForm, fromAccountId: this.selectedAccountId };
                }
              },
              true,
            )}
          </div>

          <div class="d-screen" style="display: block; height: auto; padding: 0; overflow: visible">
            ${isTransfer ? html`
              <div class="d-fields">
                ${formField(i18n.t('common.date'), html`
                  <input
                    class="d-input mono"
                    type="date"
                    .value="${this.transferForm.date}"
                    @input="${(e: any) => { this.transferForm = { ...this.transferForm, date: e.target.value }; }}" />
                `)}
                ${formField(i18n.t('common.amount'), html`
                  <input
                    class="d-input amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="10.00"
                    .value="${this.transferForm.amount || ''}"
                    @input="${(e: any) => {
                      this.transferForm = { ...this.transferForm, amount: parseFloat(e.target.value) || 0 };
                    }}" />
                `)}
                ${formField(i18n.t('transfers.from_account'), html`
                  <select
                    class="d-input"
                    .value="${this.transferForm.fromAccountId}"
                    @change="${(e: any) => {
                      this.transferForm = { ...this.transferForm, fromAccountId: e.target.value };
                    }}">
                    <option value="">-- ${i18n.t('transfers.from_account')} --</option>
                    ${concreteAccountOptions.map(acc => html`
                      <option value="${acc.value}" ?selected="${acc.value === this.transferForm.fromAccountId}">
                        ${acc.icon} ${acc.label}
                      </option>
                    `)}
                  </select>
                `)}
                ${formField(i18n.t('transfers.to_account'), html`
                  <select
                    class="d-input"
                    .value="${this.transferForm.toAccountId}"
                    @change="${(e: any) => {
                      this.transferForm = { ...this.transferForm, toAccountId: e.target.value };
                    }}">
                    <option value="">-- ${i18n.t('transfers.to_account')} --</option>
                    ${concreteAccountOptions.map(acc => html`
                      <option value="${acc.value}" ?selected="${acc.value === this.transferForm.toAccountId}">
                        ${acc.icon} ${acc.label}
                      </option>
                    `)}
                  </select>
                `)}
                ${formField(i18n.t('common.description'), html`
                  <input
                    class="d-input"
                    type="text"
                    placeholder="${i18n.t('common.description')}"
                    .value="${this.transferForm.description}"
                    @input="${(e: any) => {
                      this.transferForm = { ...this.transferForm, description: e.target.value };
                    }}" />
                `, true)}
                ${formField(i18n.t('common.notes'), html`
                  <input
                    class="d-input"
                    type="text"
                    placeholder="${i18n.t('common.notes')}"
                    .value="${this.transferForm.notes || ''}"
                    @input="${(e: any) => { this.transferForm = { ...this.transferForm, notes: e.target.value }; }}" />
                `, true)}
              </div>
            ` : html`
              <div class="d-fields">
                ${formField(i18n.t('common.date'), html`
                  <input
                    class="d-input mono"
                    type="date"
                    .value="${draft.date}"
                    @input="${(e: any) => { this.newTransaction = { ...draft, date: e.target.value }; }}" />
                `)}
                ${formField(i18n.t('common.amount'), html`
                  <input
                    class="d-input amount"
                    type="number"
                    step="0.01"
                    placeholder="${this.transactionMode === 'income' ? '10.00' : '-10.00'}"
                    .value="${draft.amount || ''}"
                    @input="${(e: any) => {
                      this.newTransaction = { ...draft, amount: parseFloat(e.target.value) || 0 };
                    }}" />
                `)}
                ${formField(i18n.t('common.description'), html`
                  <input
                    class="d-input"
                    type="text"
                    .value="${draft.description}"
                    @input="${(e: any) => {
                      this.newTransaction = { ...draft, description: e.target.value };
                    }}"
                    @blur="${this.handleDescriptionBlur}" />
                `, true)}
                ${formField(i18n.t('common.category'), html`
                  <filterable-select
                    .value="${draft.categoryId || 'uncategorized'}"
                    .options="${this.getCategoryOptions(true)}"
                    .placeholder="${i18n.t('common.category')}"
                    @change="${(e: CustomEvent) => {
                      if (e.detail.value === 'new_category_inline') {
                        this.showAddCategoryModal = true;
                        return;
                      }
                      this.newTransaction = {
                        ...draft,
                        categoryId: e.detail.value === 'uncategorized' ? '' : e.detail.value,
                      };
                    }}">
                  </filterable-select>
                `)}
                ${this.isCredit && this.costObjects.length > 0
                  ? formField(i18n.t('cost_objects.funding_source'), html`
                    <filterable-select
                      .value="${draft.costObjectId || ''}"
                      .options="${this.getCostObjectOptions()}"
                      .placeholder="${i18n.t('cost_objects.funding_source')}"
                      @change="${(e: CustomEvent) => {
                        this.newTransaction = { ...draft, costObjectId: e.detail.value };
                      }}">
                    </filterable-select>
                  `)
                  : nothing}
                ${formField(i18n.t('common.notes'), html`
                  <input
                    class="d-input"
                    type="text"
                    .value="${draft.notes || ''}"
                    @input="${(e: any) => { this.newTransaction = { ...draft, notes: e.target.value }; }}" />
                `, true)}
              </div>
              ${this.renderExceptionalDraft()}
            `}

            <div class="d-actions">
              <div class="d-spacer"></div>
              <button class="d-btn-text" @click="${() => { this.showAddForm = false; }}">
                ${i18n.t('common.cancel')}
              </button>
              <button class="d-btn small plain" @click="${this.createTransaction}">
                ${i18n.t('common.save')}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  render() {
    return this.isMobile ? this.renderMobile() : this.renderDesktop();
  }
}
