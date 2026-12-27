import { LitElement, html, css } from 'lit';
import { customElement, state, property } from 'lit/decorators.js';
import Papa from 'papaparse';
import { i18n } from '../i18n/i18n';
import { api } from '../api/client';
import { isOfxFilename, readOfxFile, parseOfxTransactions, extractOfxAccountId } from '../utils/ofx-utils';
import { currencySymbol, getStoredCurrency } from '../utils/currency';

// localStorage keys for persisting user preferences
const STORAGE_KEYS = {
    dateFormat: 'priperfin_csv_dateFormat',
    numberFormat: 'priperfin_csv_numberFormat',
    lastAccountId: 'priperfin_csv_lastAccountId',
    lastMapping: 'priperfin_csv_lastMapping'
};

@customElement('csv-wizard')
export class CsvWizard extends LitElement {
    @property({ type: Boolean }) open = false;
    @property({ type: Array }) accounts: any[] = [];
    /** To show a match's category by name; the API sends its id. */
    @property({ type: Array }) categories: any[] = [];
    @state() step = 1; // 1: Upload, 2: Map, 3: Review
    @state() file: File | null = null;
    @state() fileFormat: 'csv' | 'ofx' = 'csv';
    @state() ofxAccountHint: string | null = null;
    @state() parsedData: any[] = [];
    @state() headers: string[] = [];
    @state() selectedAccountId: string = '';

    // Mapping state: { internalField: csvHeader }
    @state() mapping: Record<string, string> = {
        date: '',
        amount: '',
        description: '',
        notes: ''
    };

    @state() loading = false;
    @state() error = '';
    @state() processedRows: any[] = [];
    @state() duplicates: any[] = [];
    @state() selectedDuplicates: Set<string> = new Set();
    @state() dateFormat: 'YYYY-MM-DD' | 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'DD-MM-YYYY' = 'YYYY-MM-DD';
    @state() numberFormat: 'dot' | 'comma' = 'dot'; // 'dot' = 1,234.56 (US/UK), 'comma' = 1.234,56 (EU)
    @state() manualMatches: any[] = [];
    @state() selectedMerges: Set<string> = new Set();
    @state() showMergeDetails: Map<string, boolean> = new Map();

    connectedCallback() {
        super.connectedCallback();
        this.loadSavedPreferences();
    }

    private loadSavedPreferences() {
        try {
            const savedDateFormat = localStorage.getItem(STORAGE_KEYS.dateFormat);
            if (savedDateFormat) {
                this.dateFormat = savedDateFormat as typeof this.dateFormat;
            }

            const savedNumberFormat = localStorage.getItem(STORAGE_KEYS.numberFormat);
            if (savedNumberFormat) {
                this.numberFormat = savedNumberFormat as typeof this.numberFormat;
            }

            const savedAccountId = localStorage.getItem(STORAGE_KEYS.lastAccountId);
            if (savedAccountId) {
                this.selectedAccountId = savedAccountId;
            }
        } catch (e) {
            console.warn('[CSV Wizard] Failed to load saved preferences:', e);
        }
    }

    private savePreferences() {
        try {
            localStorage.setItem(STORAGE_KEYS.dateFormat, this.dateFormat);
            localStorage.setItem(STORAGE_KEYS.numberFormat, this.numberFormat);
            if (this.selectedAccountId) {
                localStorage.setItem(STORAGE_KEYS.lastAccountId, this.selectedAccountId);
            }
            if (this.mapping.date || this.mapping.amount || this.mapping.description) {
                localStorage.setItem(STORAGE_KEYS.lastMapping, JSON.stringify(this.mapping));
            }
        } catch (e) {
            console.warn('[CSV Wizard] Failed to save preferences:', e);
        }
    }

    private applySavedMapping() {
        try {
            const savedMapping = localStorage.getItem(STORAGE_KEYS.lastMapping);
            if (savedMapping) {
                const parsed = JSON.parse(savedMapping);
                // Only apply saved mapping if the headers match
                const newMapping = { ...this.mapping };
                for (const [key, value] of Object.entries(parsed)) {
                    if (typeof value === 'string' && this.headers.includes(value)) {
                        newMapping[key as keyof typeof newMapping] = value;
                    }
                }
                this.mapping = newMapping;
            }
        } catch (e) {
            console.warn('[CSV Wizard] Failed to apply saved mapping:', e);
        }
    }

    static styles = css`
    :host { display: block; }
    .overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); z-index: 1000; display: flex; align-items: center; justify-content: center; }
    .modal { background: var(--md-sys-color-surface); color: var(--md-sys-color-on-surface); padding: 2rem; border-radius: 12px; width: 600px; max-width: 90%; max-height: 90vh; overflow-y: auto; box-shadow: 0 4px 20px rgba(0,0,0,0.15); }
    h2 { margin-top: 0; color: var(--md-sys-color-on-surface); }
    .step-indicator { display: flex; gap: 1rem; margin-bottom: 2rem; border-bottom: 1px solid var(--md-sys-color-outline-variant); padding-bottom: 1rem; }
    .step { font-weight: 600; color: var(--md-sys-color-on-surface-variant); }
    .step.active { color: var(--md-sys-color-primary); }
    
    .actions { display: flex; justify-content: flex-end; gap: 1rem; margin-top: 2rem; }
    button { padding: 0.5rem 1rem; border-radius: 6px; border: none; cursor: pointer; font-weight: 500; }
    button.primary { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); }
    button.secondary { background: var(--md-sys-color-surface-container); color: var(--md-sys-color-on-surface); }
    
    .preview-table { width: 100%; border-collapse: collapse; margin-top: 1rem; font-size: 0.875rem; }
    .preview-table th, .preview-table td { border: 1px solid var(--md-sys-color-outline-variant); padding: 0.5rem; text-align: left; }
    .preview-table th { background: var(--md-sys-color-surface-container); color: var(--md-sys-color-on-surface); }

    .mapping-row { display: flex; align-items: center; gap: 1rem; margin-bottom: 1rem; }
    .mapping-label { flex: 1; font-weight: 500; }
    .mapping-select { flex: 2; padding: 0.5rem; border: 1px solid var(--md-sys-color-outline); border-radius: 4px; }
    
    .error { color: var(--md-sys-color-on-error-container); background: var(--md-sys-color-error-container); padding: 0.5rem; border-radius: 4px; margin-bottom: 1rem; }
  `;

    handleFile(e: Event) {
        const input = e.target as HTMLInputElement;
        if (input.files && input.files[0]) {
            this.file = input.files[0];
            this.fileFormat = isOfxFilename(this.file.name) ? 'ofx' : 'csv';
            this.parseFile();
        }
    }

    parseFile() {
        if (!this.file) return;
        if (this.fileFormat === 'ofx') {
            this.parseOfxFile();
            return;
        }

        this.loading = true;
        this.error = '';

        Papa.parse(this.file, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                this.parsedData = results.data;
                this.headers = results.meta.fields || [];
                this.loading = false;

                // Auto-guess mapping
                this.autoMap();
                this.step = 2;
            },
            error: (err) => {
                this.error = i18n.t('expenses.csv_wizard.failed_to_parse') + ': ' + err.message;
                this.loading = false;
            }
        });
    }

    async parseOfxFile() {
        if (!this.file) return;
        this.loading = true;
        this.error = '';

        try {
            const text = await readOfxFile(this.file);
            this.ofxAccountHint = extractOfxAccountId(text);
            this.processedRows = parseOfxTransactions(text);
            this.loading = false;

            if (this.processedRows.length === 0) {
                this.error = i18n.t('expenses.csv_wizard.no_valid_rows');
                return;
            }

            // OFX rows are already fully parsed (no column mapping needed) - go straight to review.
            this.step = 3;
        } catch (err: any) {
            this.error = i18n.t('expenses.csv_wizard.failed_to_parse') + ': ' + (err.message || err);
            this.loading = false;
        }
    }

    autoMap() {
        const lowerHeaders = this.headers.map(h => h.toLowerCase());

        const findMatch = (keywords: string[]) => {
            const idx = lowerHeaders.findIndex(h => keywords.some(k => h.includes(k)));
            return idx >= 0 ? this.headers[idx] : '';
        };

        // First try to apply saved mapping from previous import
        this.applySavedMapping();

        // Only auto-map fields that weren't restored from saved mapping
        if (!this.mapping.date) {
            this.mapping = { ...this.mapping, date: findMatch(['date', 'time', 'when']) };
        }
        if (!this.mapping.amount) {
            this.mapping = { ...this.mapping, amount: findMatch(['amount', 'value', 'cost', 'price']) };
        }
        if (!this.mapping.description) {
            this.mapping = { ...this.mapping, description: findMatch(['desc', 'memo', 'payee', 'narrative']) };
        }
        if (!this.mapping.notes) {
            this.mapping = { ...this.mapping, notes: findMatch(['note', 'comment', 'detail', 'ref']) };
        }
    }

    processData() {
        // Convert mapped data to transaction objects
        this.processedRows = this.parsedData.map((row) => {
            const dateStr = row[this.mapping.date];
            const amountStr = row[this.mapping.amount];
            const descStr = row[this.mapping.description];
            const notesStr = row[this.mapping.notes];

            // Parse amount based on number format setting
            let amount: number;
            if (typeof amountStr === 'string') {
                let cleanedAmount = amountStr.trim();
                // Remove currency symbols and whitespace
                cleanedAmount = cleanedAmount.replace(/[€$£¥\s]/g, '');

                if (this.numberFormat === 'comma') {
                    // European format: 1.234,56 -> 1234.56
                    // Remove dots (thousands separator), replace comma with dot (decimal)
                    cleanedAmount = cleanedAmount.replace(/\./g, '').replace(',', '.');
                } else {
                    // US/UK format: 1,234.56 -> 1234.56
                    // Remove commas (thousands separator)
                    cleanedAmount = cleanedAmount.replace(/,/g, '');
                }
                amount = parseFloat(cleanedAmount);
            } else {
                amount = parseFloat(amountStr);
            }

            let date: Date | null = null;

            // Strict Date Parsing
            if (dateStr) {
                if (this.dateFormat === 'YYYY-MM-DD') {
                    // Handle ISO 8601 formats including:
                    // - YYYY-MM-DD
                    // - YYYY-MM-DDTHH:mm:ss
                    // - YYYY-MM-DDTHH:mm:ss+TZ (e.g., 2025-12-26T00:00:00+01:00)
                    date = new Date(dateStr);
                } else if (this.dateFormat === 'DD.MM.YYYY') {
                    const [day, month, year] = dateStr.split('.');
                    if (day && month && year) date = new Date(`${year}-${month}-${day}`);
                } else if (this.dateFormat === 'DD/MM/YYYY') {
                    const [day, month, year] = dateStr.split('/');
                    if (day && month && year) date = new Date(`${year}-${month}-${day}`);
                } else if (this.dateFormat === 'MM/DD/YYYY') {
                    const [month, day, year] = dateStr.split('/');
                    if (day && month && year) date = new Date(`${year}-${month}-${day}`);
                } else if (this.dateFormat === 'DD-MM-YYYY') {
                    const [day, month, year] = dateStr.split('-');
                    if (day && month && year) date = new Date(`${year}-${month}-${day}`);
                }
            }

            // Check validity
            if (!date || isNaN(date.getTime())) {
                // If invalid, we skip this row or mark as error? 
                // For now, let's return a dummy date but log it, or better yet, default to invalid so it can be filtered/warned.
                // CURRENT DECISION: Filter out invalid dates to prevent messy data, effectively "erroring" on them.
                return null;
            }

            return {
                date: date.toISOString(),
                amount: isNaN(amount) ? 0 : amount,
                description: descStr || 'Imported Transaction',
                notes: notesStr || ''
            };
        }).filter(row => row !== null && row.amount !== 0) as any[]; // Filter nulls (invalid dates) and zero amounts

        if (this.processedRows.length === 0) {
            this.error = i18n.t('expenses.csv_wizard.no_valid_rows');
            return;
        }

        this.step = 3;
    }

    async submit() {
        console.log('[CSV Wizard] Submitting rows:', this.processedRows, 'to account:', this.selectedAccountId);

        // Include accountId in each row if selected
        const rowsWithAccount = this.processedRows.map(row => ({
            ...row,
            accountId: this.selectedAccountId || null
        }));

        try {
            this.loading = true;
            this.error = '';

            // First attempt: check for duplicates (force=false)
            const result = await api.post('/transactions/bulk', { transactions: rowsWithAccount, force: false });

            // If duplicates found, show Step 4
            if (result.duplicates && result.duplicates.length > 0) {
                // Add a temporary unique ID to each duplicate for UI selection
                this.duplicates = result.duplicates.map((d: any, i: number) => ({
                    ...d,
                    tempId: `dup-${i}-${Date.now()}`
                }));
                this.selectedDuplicates = new Set(); // Start with none selected
                this.step = 4;
                this.loading = false;
                return;
            }

            // If manual matches found, show Step 5
            if (result.manualMatches && result.manualMatches.length > 0) {
                this.manualMatches = result.manualMatches;
                this.selectedMerges = new Set();
                this.step = 5;
                this.loading = false;
                return;
            }

            // No duplicates or matches, import successful
            this.savePreferences();
            this.dispatchEvent(new CustomEvent('import', { detail: { result } }));
            this.close();
        } catch (error: any) {
            this.error = error.message || i18n.t('csv_wizard.import_failed');
            this.loading = false;
        }
    }

    isDuplicate(row: any, dup: any) {
        return new Date(row.date).getTime() === new Date(dup.date).getTime() &&
            Math.abs(row.amount - dup.amount) < 0.001 &&
            row.description === dup.description;
    }

    toggleDuplicate(id: string) {
        const newSet = new Set(this.selectedDuplicates);
        if (newSet.has(id)) {
            newSet.delete(id);
        } else {
            newSet.add(id);
        }
        this.selectedDuplicates = newSet;
    }

    async finalSubmit() {
        // If we're on step 5 (merge review), handle merges
        if (this.step === 5) {
            return this.finalSubmitWithMerges();
        }

        console.log('[CSV Wizard] Final submit with selected duplicates:', this.selectedDuplicates.size);

        const rowsWithAccount = this.processedRows.map(row => ({
            ...row,
            accountId: this.selectedAccountId || null
        }));

        try {
            this.loading = true;
            this.error = '';

            // Filter: Keep rows that are NOT duplicates, OR are duplicates that are SELECTED
            // We match by counting occurrences to handle identical rows correctly
            const rowsToImport: any[] = [];
            const dupCounts = new Map<string, number>();

            rowsWithAccount.forEach(row => {
                const isDup = this.duplicates.some(d => this.isDuplicate(row, d));
                if (!isDup) {
                    rowsToImport.push(row);
                    return;
                }

                // It's a duplicate. Find which one it is (index-based match)
                const key = `${row.date}_${row.amount}_${row.description}`;
                const count = (dupCounts.get(key) || 0);
                dupCounts.set(key, count + 1);

                const matches = this.duplicates.filter(d => this.isDuplicate(row, d));
                const targetDup = matches[count];

                if (targetDup && this.selectedDuplicates.has(targetDup.tempId)) {
                    rowsToImport.push(row);
                }
            });

            const transactionsToImport = rowsToImport;

            // Final import with force=true (since we've manually filtered what we want to keep)
            const result = await api.post('/transactions/bulk', {
                transactions: transactionsToImport,
                force: true
            });
            this.savePreferences();
            this.dispatchEvent(new CustomEvent('import', { detail: { result } }));
            this.close();
        } catch (error: any) {
            this.error = error.message || i18n.t('csv_wizard.import_failed');
            this.loading = false;
        }
    }

    async finalSubmitWithMerges() {
        const rowsWithAccount = this.processedRows.map(row => ({
            ...row,
            accountId: this.selectedAccountId || null
        }));

        // Build merge instructions
        const mergeInstructions = Array.from(this.selectedMerges).map(mergeKey => {
            const [manualId, importedTempId] = mergeKey.split('|');
            return { manualId, importedTempId };
        });

        // Validate: check for multiple merges of same manual transaction
        const manualIds = new Set();
        const duplicateManuals = new Set();

        Array.from(this.selectedMerges).forEach(mergeKey => {
            const [manualId] = mergeKey.split('|');
            if (manualIds.has(manualId)) {
                duplicateManuals.add(manualId);
            }
            manualIds.add(manualId);
        });

        if (duplicateManuals.size > 0) {
            this.error = i18n.t('csv_wizard.merge_once');
            return;
        }

        try {
            this.loading = true;
            this.error = '';

            const result = await api.post('/transactions/bulk', {
                transactions: rowsWithAccount,
                force: true,
                mergeInstructions: mergeInstructions
            });
            this.savePreferences();
            this.dispatchEvent(new CustomEvent('import', { detail: { result } }));
            this.close();
        } catch (error: any) {
            this.error = error.message || i18n.t('csv_wizard.import_failed');
            this.loading = false;
        }
    }

    private categoryName(id: string | null | undefined): string {
        if (!id) return i18n.t('common.uncategorized');
        return this.categories.find(c => c.id === id)?.name ?? id;
    }

    toggleMerge(mergeKey: string) {
        const newSet = new Set(this.selectedMerges);
        if (newSet.has(mergeKey)) {
            newSet.delete(mergeKey);
        } else {
            newSet.add(mergeKey);
        }
        this.selectedMerges = newSet;
        this.requestUpdate();
    }

    toggleMergeDetails(mergeKey: string) {
        const newMap = new Map(this.showMergeDetails);
        newMap.set(mergeKey, !newMap.get(mergeKey));
        this.showMergeDetails = newMap;
        this.requestUpdate();
    }

    close() {
        this.open = false;
        this.reset();
        this.dispatchEvent(new CustomEvent('close'));
    }

    reset() {
        this.step = 1;
        this.file = null;
        this.fileFormat = 'csv';
        this.ofxAccountHint = null;
        this.parsedData = [];
        this.headers = [];
        this.mapping = { date: '', amount: '', description: '', notes: '' };
        this.processedRows = [];
        this.error = '';
        this.selectedAccountId = '';
        this.duplicates = [];
        this.selectedDuplicates = new Set();
        this.manualMatches = [];
        this.selectedMerges = new Set();
        this.showMergeDetails = new Map();
    }

    render() {
        if (!this.open) return html``;

        return html`
      <div class="overlay" @click="${(e: Event) => { if (e.target === e.currentTarget) this.close() }}">
        <div class="modal">
          <h2>${i18n.t('expenses.csv_wizard.title')}</h2>
          
          <div class="step-indicator">
            <span class="step ${this.step === 1 ? 'active' : ''}">1. ${i18n.t('expenses.csv_wizard.step_upload')}</span>
            <span class="step ${this.step === 2 ? 'active' : ''}">2. ${i18n.t('expenses.csv_wizard.step_map')}</span>
            <span class="step ${this.step === 3 ? 'active' : ''}">3. ${i18n.t('expenses.csv_wizard.step_review')}</span>
            ${this.step === 4 ? html`<span class="step active">4. ${i18n.t('csv_wizard.duplicates_title')}</span>` : ''}
            ${this.step === 5 ? html`<span class="step active">5. ${i18n.t('csv_wizard.merge_review')}</span>` : ''}
          </div>

          ${this.error ? html`<div class="error">${this.error}</div>` : ''}

          ${this.renderStep()}
        </div>
      </div>
    `;
    }

    renderStep() {
        if (this.step === 1) {
            return html`
        <div style="text-align: center; padding: 2rem; border: 2px dashed var(--md-sys-color-outline-variant); border-radius: 8px;">
            ${this.accounts.length > 0 ? html`
              <div style="margin-bottom: 1rem; text-align: left;">
                <label style="font-weight: 500; display: block; margin-bottom: 0.5rem;">${i18n.t('csv_wizard.import_to_account')}:</label>
                <select class="mapping-select" style="width: 100%;"
                  .value="${this.selectedAccountId}"
                  @change="${(e: any) => this.selectedAccountId = e.target.value}">
                  <option value="">-- ${i18n.t('csv_wizard.select_account')} --</option>
                  ${this.accounts.map(a => html`<option value="${a.id}">${a.name}</option>`)}
                </select>
              </div>
            ` : ''}
            <p>${i18n.t('expenses.csv_wizard.select_file')}</p>
            <input type="file" accept=".csv,.ofx,.qfx" @change="${this.handleFile}" />
            ${this.loading ? html`<p>${i18n.t('expenses.csv_wizard.parsing')}</p>` : ''}
        </div>
        <div class="actions">
            <button class="secondary" @click="${this.close}">${i18n.t('common.cancel')}</button>
        </div>
      `;
        }

        if (this.step === 2) {
            return html`
        <p>${i18n.t('expenses.csv_wizard.map_columns')}</p>
        
        <div class="mapping-row">
            <label class="mapping-label">${i18n.t('expenses.csv_wizard.date_format')}</label>
            <select class="mapping-select" .value="${this.dateFormat}" @change="${(e: any) => this.dateFormat = e.target.value}">
                <option value="YYYY-MM-DD">ISO 8601 (YYYY-MM-DD, 2025-12-26T00:00:00+01:00)</option>
                <option value="DD.MM.YYYY">DD.MM.YYYY (31.01.2024)</option>
                <option value="DD-MM-YYYY">DD-MM-YYYY (31-01-2024)</option>
                <option value="MM/DD/YYYY">MM/DD/YYYY (12/31/2024, ${i18n.t('csv_wizard.date_us')})</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY (31/12/2024)</option>
            </select>
        </div>

        <div class="mapping-row">
            <label class="mapping-label">${i18n.t('csv_wizard.number_format')}</label>
            <select class="mapping-select" .value="${this.numberFormat}" @change="${(e: any) => this.numberFormat = e.target.value}">
                <option value="dot">${i18n.t('csv_wizard.number_format_dot')}</option>
                <option value="comma">${i18n.t('csv_wizard.number_format_comma')}</option>
            </select>
        </div>

        <div class="mapping-row">
            <label class="mapping-label">${i18n.t('expenses.csv_wizard.date')}</label>
            <select class="mapping-select" .value="${this.mapping.date}" @change="${(e: any) => this.mapping = { ...this.mapping, date: e.target.value }}">
                <option value="">${i18n.t('expenses.csv_wizard.select_column')}</option>
                ${this.headers.map(h => html`<option value="${h}" ?selected="${h === this.mapping.date}">${h}</option>`)}
            </select>
        </div>
        
        <div class="mapping-row">
            <label class="mapping-label">${i18n.t('expenses.csv_wizard.amount')}</label>
            <select class="mapping-select" .value="${this.mapping.amount}" @change="${(e: any) => this.mapping = { ...this.mapping, amount: e.target.value }}">
                <option value="">${i18n.t('expenses.csv_wizard.select_column')}</option>
                ${this.headers.map(h => html`<option value="${h}" ?selected="${h === this.mapping.amount}">${h}</option>`)}
            </select>
        </div>
        <div class="mapping-row">
            <label class="mapping-label">${i18n.t('expenses.csv_wizard.description')}</label>
            <select class="mapping-select" .value="${this.mapping.description}" @change="${(e: any) => this.mapping = { ...this.mapping, description: e.target.value }}">
                <option value="">${i18n.t('expenses.csv_wizard.select_column')}</option>
                ${this.headers.map(h => html`<option value="${h}" ?selected="${h === this.mapping.description}">${h}</option>`)}
            </select>
        </div>

        <div class="mapping-row">
            <label class="mapping-label">${i18n.t('expenses.csv_wizard.notes_optional')}</label>
            <select class="mapping-select" .value="${this.mapping.notes}" @change="${(e: any) => this.mapping = { ...this.mapping, notes: e.target.value }}">
                <option value="">${i18n.t('expenses.csv_wizard.select_column')}</option>
                ${this.headers.map(h => html`<option value="${h}" ?selected="${h === this.mapping.notes}">${h}</option>`)}
            </select>
        </div>

        <h3>${i18n.t('expenses.csv_wizard.preview_first_3')}</h3>
        <table class="preview-table">
            <thead><tr>${this.headers.map(h => html`<th>${h}</th>`)}</tr></thead>
            <tbody>
                ${this.parsedData.slice(0, 3).map(row => html`
                    <tr>${this.headers.map(h => html`<td>${row[h]}</td>`)}</tr>
                `)}
            </tbody>
        </table>

        <div class="actions">
            <button class="secondary" @click="${() => this.step = 1}">${i18n.t('expenses.csv_wizard.back')}</button>
            <button class="primary" @click="${this.processData}" ?disabled="${!this.mapping.date || !this.mapping.amount}">${i18n.t('expenses.csv_wizard.next')}</button>
        </div>
      `;
        }

        if (this.step === 3) {
            return html`
        <p>${i18n.t('expenses.csv_wizard.ready_to_import')} <b>${this.processedRows.length}</b> ${i18n.t('expenses.csv_wizard.transactions')}.</p>
        ${this.fileFormat === 'ofx' && this.ofxAccountHint ? html`
            <p style="font-size: 0.85rem; color: var(--md-sys-color-on-surface-variant);">
                ${i18n.t('csv_wizard.ofx_account_hint').replace('{account}', this.ofxAccountHint)}
            </p>
        ` : ''}

        <table class="preview-table">
            <thead><tr><th>${i18n.t('expenses.csv_wizard.date')}</th><th>${i18n.t('expenses.csv_wizard.description')}</th><th>${i18n.t('expenses.csv_wizard.amount')}</th></tr></thead>
            <tbody>
                ${this.processedRows.slice(0, 5).map(row => html`
                    <tr>
                        <td>${new Date(row.date).toLocaleDateString()}</td>
                        <td>${row.description}</td>
                        <td>${row.amount}</td>
                    </tr>
                `)}
            </tbody>
        </table>
        ${this.processedRows.length > 5 ? html`<p>${i18n.t('expenses.csv_wizard.and_more').replace('{count}', String(this.processedRows.length - 5))}</p>` : ''}

        <div class="actions">
            <button class="secondary" @click="${() => this.step = this.fileFormat === 'ofx' ? 1 : 2}">${i18n.t('expenses.csv_wizard.back')}</button>
            <button class="primary" @click="${this.submit}">${i18n.t('expenses.csv_wizard.import_now')}</button>
        </div>
      `;
        }

        if (this.step === 4) {
            return html`
        <div style="background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); padding: 1rem; border-radius: 8px; margin-bottom: 1rem; border-left: 4px solid var(--md-sys-color-error);">
            <strong>⚠️ ${i18n.t('csv_wizard.duplicates_detected')}</strong>
            <p style="margin: 0.5rem 0 0 0; font-size: 0.9rem;">
                ${i18n.t('csv_wizard.duplicates_found').replace('{count}', String(this.duplicates.length))}
            </p>
        </div>

        <div style="margin-bottom: 1rem;">
            <p>${i18n.t('csv_wizard.duplicates_select_prompt')}</p>
        </div>

        <table class="preview-table">
            <thead><tr>
                <th></th>
                <th>${i18n.t('common.date')}</th><th>${i18n.t('common.description')}</th><th>${i18n.t('common.amount')}</th>
            </tr></thead>
            <tbody>
                ${this.duplicates.map(dup => html`
                    <tr class="${this.selectedDuplicates.has(dup.tempId) ? 'selected' : ''}">
                        <td>
                            <input type="checkbox" 
                                .checked="${this.selectedDuplicates.has(dup.tempId)}"
                                @change="${() => {
                    this.toggleDuplicate(dup.tempId);
                    this.requestUpdate();
                }}" 
                            />
                        </td>
                        <td>${new Date(dup.date).toLocaleDateString()}</td>
                        <td>${dup.description}</td>
                        <td>${dup.amount}</td>
                    </tr>
                `)}
            </tbody>
        </table>
        
        <div style="margin-top: 1rem; color: var(--md-sys-color-on-surface-variant); font-size: 0.9em;">
            * ${i18n.t('csv_wizard.duplicates_note')}
        </div>

        <div class="actions">
            <button class="secondary" @click="${() => this.step = 3}">${i18n.t('expenses.csv_wizard.back')}</button>
            <button class="primary" @click="${this.finalSubmit}">${i18n.t('csv_wizard.continue')}</button>
        </div>
      `;
        }

        if (this.step === 5) {
            return html`
        <div style="background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); padding: 1rem; border-radius: 8px; margin-bottom: 1rem; border-left: 4px solid var(--md-sys-color-primary);">
            <strong>🔗 ${i18n.t('csv_wizard.merge_detected')}</strong>
            <p style="margin: 0.5rem 0 0 0; font-size: 0.9rem;">
                ${i18n.t('csv_wizard.merge_found').replace('{count}', String(this.manualMatches.length))}
            </p>
        </div>

        <div style="margin-bottom: 1rem;">
            <p>${i18n.t('csv_wizard.merge_prompt')}</p>
        </div>

        <div style="max-height: 400px; overflow-y: auto;">
            ${this.manualMatches.map(match => {
                const mergeKey = `${match.manualId}|${match.importedTempId}`;
                const isSelected = this.selectedMerges.has(mergeKey);
                const showDetails = this.showMergeDetails.get(mergeKey) || false;

                return html`
                    <div style="border: 1px solid var(--md-sys-color-outline-variant); border-radius: 8px; padding: 1rem; margin-bottom: 1rem; background: ${isSelected ? 'var(--md-sys-color-primary-container)' : 'var(--md-sys-color-surface-container)'}; color: ${isSelected ? 'var(--md-sys-color-on-primary-container)' : 'var(--md-sys-color-on-surface)'};">
                        <div style="display: flex; align-items: center; gap: 1rem; margin-bottom: 0.5rem;">
                            <input type="checkbox"
                                .checked="${isSelected}"
                                @change="${() => this.toggleMerge(mergeKey)}"
                            />
                            <div style="flex: 1;">
                                <strong>${match.importedDescription}</strong>
                                <div style="font-size: 0.85rem; color: var(--md-sys-color-on-surface-variant);">
                                    ${i18n.t('csv_wizard.manual')}: ${new Date(match.manualDate).toLocaleDateString(undefined, { timeZone: 'UTC' })} • ${currencySymbol(getStoredCurrency())}${match.manualAmount.toFixed(2)} |
                                    ${i18n.t('csv_wizard.imported')}: ${new Date(match.importedDate).toLocaleDateString(undefined, { timeZone: 'UTC' })} • ${currencySymbol(getStoredCurrency())}${match.importedAmount.toFixed(2)}
                                </div>
                                <div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); margin-top: 0.25rem;">
                                    ${i18n.t('csv_wizard.match_confidence', { score: match.matchScore })}
                                </div>
                            </div>
                            <button class="secondary" @click="${() => this.toggleMergeDetails(mergeKey)}" style="padding: 0.25rem 0.5rem; font-size: 0.85rem;">
                                ${showDetails ? i18n.t('csv_wizard.hide_details') : i18n.t('csv_wizard.show_details')}
                            </button>
                        </div>

                        ${showDetails ? html`
                            <div style="margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--md-sys-color-outline-variant);">
                                <table style="width: 100%; font-size: 0.85rem;">
                                    <thead>
                                        <tr><th style="text-align: left;">${i18n.t('csv_wizard.field')}</th><th style="text-align: left;">${i18n.t('csv_wizard.manual')}</th><th style="text-align: left;">${i18n.t('csv_wizard.imported')}</th><th style="text-align: left;">${i18n.t('csv_wizard.result')}</th></tr>
                                    </thead>
                                    <tbody>
                                        <tr>
                                            <td>${i18n.t('common.date')}</td>
                                            <td>${new Date(match.manualDate).toLocaleDateString(undefined, { timeZone: 'UTC' })}</td>
                                            <td style="background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);">${new Date(match.importedDate).toLocaleDateString(undefined, { timeZone: 'UTC' })}</td>
                                            <td><strong>${i18n.t('csv_wizard.use_imported')}</strong></td>
                                        </tr>
                                        <tr>
                                            <td>${i18n.t('common.amount')}</td>
                                            <td>${currencySymbol(getStoredCurrency())}${match.manualAmount.toFixed(2)}</td>
                                            <td style="background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);">${currencySymbol(getStoredCurrency())}${match.importedAmount.toFixed(2)}</td>
                                            <td><strong>${i18n.t('csv_wizard.use_imported')}</strong></td>
                                        </tr>
                                        <tr>
                                            <td>${i18n.t('common.category')}</td>
                                            <td style="background: var(--md-sys-color-secondary-container); color: var(--md-sys-color-on-secondary-container);">${this.categoryName(match.manualCategoryId)}</td>
                                            <td>${this.categoryName(match.importedCategoryId)}</td>
                                            <td><strong>${i18n.t('csv_wizard.use_manual')}</strong></td>
                                        </tr>
                                        <tr>
                                            <td>${i18n.t('common.notes')}</td>
                                            <td>${match.manualNotes || '-'}</td>
                                            <td>${match.importedNotes || '-'}</td>
                                            <td><strong>${i18n.t('csv_wizard.combine_both')}</strong></td>
                                        </tr>
                                    </tbody>
                                </table>
                                <div style="margin-top: 0.5rem; font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant);">
                                    <strong>${i18n.t('csv_wizard.what_happens')}</strong> ${i18n.t('csv_wizard.what_happens_text')}
                                </div>
                            </div>
                        ` : ''}
                    </div>
                `;
            })}
        </div>

        <div style="margin-top: 1rem; color: var(--md-sys-color-on-surface-variant); font-size: 0.9em;">
            * ${i18n.t('csv_wizard.merge_note')}
        </div>

        <div class="actions">
            <button class="secondary" @click="${() => this.step = 3}">${i18n.t('expenses.csv_wizard.back')}</button>
            <button class="primary" @click="${this.finalSubmitWithMerges}">
                ${i18n.t('csv_wizard.continue')} (${this.selectedMerges.size} ${i18n.t('csv_wizard.merges')})
            </button>
        </div>
      `;
        }
    }
}
