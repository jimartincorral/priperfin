import { i18n } from '../i18n/i18n';
import { translateServerError } from '../i18n/server-errors';

// Cache the API base URL on first call to prevent it from changing during SPA navigation
let cachedApiBaseUrl: string | null = null;

/** A refusal from the API: `message` is for the user, `serverMessage` for code to recognise it by. */
export class ApiError extends Error {
    constructor(readonly status: number, readonly serverMessage: string, message: string) {
        super(message);
        this.name = 'ApiError';
    }
}

/** What a failed response says went wrong, in the user's language. */
export async function readApiError(response: Response): Promise<ApiError> {
    const body = await response.json().catch(() => null);
    // The API answers { error: { message } }, { error: 'text' } or { message };
    // the validator sends several messages at once. A proxy sends no JSON.
    const sent = body?.error?.message ?? (typeof body?.error === 'string' ? body.error : body?.message);
    const messages: string[] = [sent ?? []].flat().filter(m => typeof m === 'string' && m);
    if (messages.length === 0) messages.push(response.statusText || `HTTP ${response.status}`);
    return new ApiError(
        response.status,
        messages.join(', '),
        [...new Set(messages.map(translateServerError))].join(', '),
    );
}

/** `fetch`, with words of our own when the server cannot be reached at all. */
export async function request(url: string, init?: RequestInit): Promise<Response> {
    try {
        return await fetch(url, init);
    } catch (e) {
        console.error('[ApiClient] No answer from the server:', e);
        throw new Error(i18n.t('common.server_unreachable'));
    }
}

// Session management
class SessionManager {
    private static readonly TOKEN_KEY = 'session_token';
    private static readonly EXPIRY_KEY = 'session_expiry';

    static saveSession(token: string, expiresAt: string) {
        localStorage.setItem(this.TOKEN_KEY, token);
        localStorage.setItem(this.EXPIRY_KEY, expiresAt);
    }

    static clearSession() {
        localStorage.removeItem(this.TOKEN_KEY);
        localStorage.removeItem(this.EXPIRY_KEY);
    }

    static isSessionValid(): boolean {
        const token = localStorage.getItem(this.TOKEN_KEY);
        const expiry = localStorage.getItem(this.EXPIRY_KEY);

        if (!token || !expiry) return false;

        const expiryDate = new Date(expiry);
        return expiryDate > new Date();
    }

    static getToken(): string | null {
        return this.isSessionValid() ? localStorage.getItem(this.TOKEN_KEY) : null;
    }

    static hasSession(): boolean {
        return !!this.getToken();
    }
}

// Helper to get base URL for API calls (handles ingress)
export function getApiBaseUrl(): string {
    // Return cached URL if available
    if (cachedApiBaseUrl) {
        console.log('[getApiBaseUrl] Using cached URL:', cachedApiBaseUrl);
        return cachedApiBaseUrl;
    }

    // Robustly determine API URL relative to the application base using document.baseURI
    // Home Assistant Ingress injects a <base href="..."> tag which points to the ingress root.
    // By using the URL constructor relative to baseURI, we automatically handle the ingress path.
    try {
        // Use window.location.href as the starting point instead of document.baseURI
        // This is because document.baseURI can change during SPA navigation
        const currentUrl = window.location.href;
        console.log('[getApiBaseUrl] Current URL:', currentUrl);
        
        // Check if we're in Home Assistant Ingress (URL contains /api/hassio_ingress/)
        const ingressMatch = currentUrl.match(/(.*\/api\/hassio_ingress\/[^\/]+)(?:\/|$)/);
        if (ingressMatch) {
            // We're in HA Ingress - use the ingress path
            const ingressBase = ingressMatch[1];
            cachedApiBaseUrl = `${ingressBase}/api`;
            console.log('[getApiBaseUrl] Detected HA Ingress, resolved base URL:', cachedApiBaseUrl);
            return cachedApiBaseUrl;
        }
        
        // Not in Ingress - use standard relative path
        // Get the origin (protocol + host + port)
        const origin = window.location.origin;
        cachedApiBaseUrl = `${origin}/api`;
        console.log('[getApiBaseUrl] Standard mode, resolved base URL:', cachedApiBaseUrl);
        return cachedApiBaseUrl;
    } catch (e) {
        console.warn('[getApiBaseUrl] Error resolving URL:', e);
        // Fallback for dev/direct access
        return '/api';
    }
}

export class ApiClient {
    private baseUrl: string;
    private sessionToken: string | null = null;

    constructor() {
        this.baseUrl = getApiBaseUrl();
        this.sessionToken = SessionManager.getToken();
        console.log('[ApiClient] Base URL:', this.baseUrl);
    }

    setSession(token: string, expiresAt: string) {
        this.sessionToken = token;
        SessionManager.saveSession(token, expiresAt);
    }

    clearSession() {
        this.sessionToken = null;
        SessionManager.clearSession();
    }

    hasSession(): boolean {
        return SessionManager.hasSession();
    }

    private getHeaders(): HeadersInit {
        const headers: HeadersInit = {};
        if (this.sessionToken) {
            headers['X-Session-Token'] = this.sessionToken;
        }
        return headers;
    }

    private handleUnauthorized() {
        this.clearSession();
        window.dispatchEvent(new CustomEvent('session-expired'));
    }

    /**
     * Endpoints where a 401 means "wrong PIN", not "your session is gone".
     * For these the server's own message is surfaced and the session is left
     * alone; treating them as expiry cleared storage and reloaded the login
     * page on every mistyped PIN.
     */
    private isCredentialCheck(response: Response): boolean {
        const path = new URL(response.url, window.location.origin).pathname;
        return /\/api\/auth\/(login|setup|change-pin|profile)$/.test(path);
    }

    private async parseResponse(response: Response) {
        if (response.status === 401 && !this.isCredentialCheck(response)) {
            this.handleUnauthorized();
            throw new Error(i18n.t('common.session_expired'));
        }

        if (!response.ok) throw await readApiError(response);
        const text = await response.text();
        try {
            return text ? JSON.parse(text) : {};
        } catch (e) {
            console.error('[ApiClient] JSON Parse Error:', e);
            console.error('[ApiClient] Raw Response Text:', text);
            console.error('[ApiClient] Status:', response.status, response.statusText);
            throw e;
        }
    }

    async get(endpoint: string, params: Record<string, any> = {}) {
        const url = new URL(`${this.baseUrl}${endpoint}`, window.location.origin);
        Object.keys(params).forEach(key => url.searchParams.append(key, params[key]));

        const response = await request(url.toString(), {
            headers: this.getHeaders(),
            credentials: 'same-origin',
        });
        return this.parseResponse(response);
    }

    async post(endpoint: string, data: any) {
        const response = await request(`${this.baseUrl}${endpoint}`, {
            method: 'POST',
            headers: { ...this.getHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
            credentials: 'same-origin',
        });
        return this.parseResponse(response);
    }

    async put(endpoint: string, data: any) {
        const response = await request(`${this.baseUrl}${endpoint}`, {
            method: 'PUT',
            headers: { ...this.getHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
            credentials: 'same-origin',
        });
        return this.parseResponse(response);
    }

    async upload(endpoint: string, file: File) {
        const formData = new FormData();
        formData.append('file', file);

        const response = await request(`${this.baseUrl}${endpoint}`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: formData,
            credentials: 'same-origin',
        });
        return this.parseResponse(response);
    }

    async patch(endpoint: string, data: any) {
        const response = await request(`${this.baseUrl}${endpoint}`, {
            method: 'PATCH',
            headers: { ...this.getHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
            credentials: 'same-origin',
        });
        return this.parseResponse(response);
    }

    async delete(endpoint: string, data?: any) {
        const options: RequestInit = {
            method: 'DELETE',
            headers: this.getHeaders(),
            credentials: 'same-origin',
        };
        
        if (data) {
            options.headers = { ...options.headers, 'Content-Type': 'application/json' };
            options.body = JSON.stringify(data);
        }
        
        const response = await request(`${this.baseUrl}${endpoint}`, options);
        return this.parseResponse(response);
    }

    async download(endpoint: string): Promise<Blob> {
        const response = await request(`${this.baseUrl}${endpoint}`, {
            method: 'GET',
            headers: this.getHeaders(),
            credentials: 'same-origin',
        });
        
        if (response.status === 401) {
            this.handleUnauthorized();
            throw new Error(i18n.t('common.session_expired'));
        }
        
        if (!response.ok) throw await readApiError(response);
        
        return response.blob();
    }
}

export const api = new ApiClient();

// Auth-specific API methods
export const authApi = {
    async getStatus() {
        return api.get('/auth/status');
    },

    async getProfiles() {
        return api.get('/auth/profiles');
    },

    async setup(name: string, pin: string) {
        return api.post('/auth/setup', { name, pin });
    },

    async login(name: string, pin: string) {
        const response = await api.post('/auth/login', { name, pin });
        if (response.token && response.expiresAt) {
            api.setSession(response.token, response.expiresAt);
        }
        return response;
    },

    /** Choose a new PIN for a profile whose reset is pending; signs in. */
    async completePinReset(name: string, newPin: string) {
        const response = await api.post('/auth/reset-pin', { name, newPin });
        if (response.token && response.expiresAt) {
            api.setSession(response.token, response.expiresAt);
        }
        return response;
    },

    async logout() {
        try {
            await api.post('/auth/logout', {});
        } finally {
            api.clearSession();
        }
    },

    async getCurrentProfile() {
        return api.get('/auth/me');
    },

    async createProfile(name: string, pin: string) {
        return api.post('/auth/profile', { name, pin });
    },

    async changePin(oldPin: string, newPin: string) {
        const response = await api.post('/auth/change-pin', { oldPin, newPin });
        api.clearSession(); // Force re-login
        return response;
    },

    // ---- Home Assistant user (only meaningful through Ingress) ----
    async getHaUser(): Promise<{
        user: { id: string; name: string | null; displayName: string | null } | null;
        mappedProfileName: string | null;
        linkedToCurrentProfile: boolean;
    }> {
        return api.get('/auth/ha-user');
    },
    async linkHaUser() {
        return api.post('/auth/ha-user/link', {});
    },
    async unlinkHaUser() {
        return api.delete('/auth/ha-user/link');
    },

    // ---- Long-lived API tokens for the Home Assistant integration ----
    async listApiTokens(): Promise<Array<{ id: string; name: string; createdAt: string; lastUsedAt: string | null }>> {
        return api.get('/auth/api-tokens');
    },
    async createApiToken(name: string): Promise<{ id: string; name: string; createdAt: string; token: string }> {
        return api.post('/auth/api-tokens', { name });
    },
    async revokeApiToken(id: string) {
        return api.delete(`/auth/api-tokens/${id}`);
    },
};

// Home Assistant integration helpers
export const haApi = {
    async getInfo(): Promise<{
        addonHostname: string | null;
        integrationUrl: string | null;
        appVersion: string | null;
        allowDirectAccess: boolean;
    }> {
        return api.get('/ha/info');
    },
};

// Bank Sync API methods (Enable Banking)
export interface BankSyncSettings {
    /** About the application this profile uses: its own, or the one all share. */
    hasAppId: boolean;
    hasKey: boolean;
    ownApplication: boolean;
    /** Whether there is one that all profiles share. */
    sharedApplication: boolean;
    redirectUrl: string | null;
    autoSyncEnabled: boolean;
    initialLookbackDays: number;
}

export const bankSyncApi = {
    async getSettings(): Promise<BankSyncSettings> {
        return api.get('/bank-sync/settings');
    },

    /** Back to the application all profiles share. */
    async removeOwnApplication(): Promise<BankSyncSettings> {
        return api.delete('/bank-sync/settings/own-application');
    },

    async saveSettings(data: {
        ownApplication?: boolean;
        appId?: string;
        key?: string;
        redirectUrl?: string;
        autoSyncEnabled?: boolean;
        initialLookbackDays?: number;
    }): Promise<BankSyncSettings> {
        return api.post('/bank-sync/settings', data);
    },

    async getBanks(country: string = 'ES') {
        return api.get(`/bank-sync/banks?country=${encodeURIComponent(country)}`);
    },

    async startAuth(data: { aspspName: string; country?: string; redirectUrl?: string }) {
        return api.post('/bank-sync/auth', data);
    },

    async handleCallback(code: string) {
        return api.post('/bank-sync/callback', { code });
    },

    async getConnections() {
        return api.get('/bank-sync/connections');
    },

    async deleteConnection(id: string) {
        return api.delete(`/bank-sync/connections/${id}`);
    },

    async linkAccount(accountId: string, bankAccountUid: string, connectionId: string) {
        return api.post('/bank-sync/link-account', { accountId, bankAccountUid, connectionId });
    },

    async createLinkedAccount(connectionId: string, bankAccountUid: string) {
        return api.post('/bank-sync/create-account', { connectionId, bankAccountUid });
    },

    async unlinkAccount(accountId: string) {
        return api.post('/bank-sync/unlink-account', { accountId });
    },

    async syncTransactions(accountId?: string) {
        return api.post('/bank-sync/sync', { accountId });
    },
};



// What-if Simulator: the starting point and saved scenarios
export interface SavedScenario {
    id: string;
    name: string;
    changes: unknown[];
    basis: Record<string, unknown>;
}

export const simulatorApi = {
    /** `accountIds` limits the starting point to those accounts; empty means all. */
    async getBaseline(accountIds: string[] = []) {
        return api.get('/simulator/baseline', accountIds.length ? { accounts: accountIds.join(',') } : {});
    },
    async listScenarios(): Promise<SavedScenario[]> {
        return api.get('/simulator/scenarios');
    },
    async createScenario(data: { name: string; changes: unknown[]; basis: unknown }): Promise<SavedScenario> {
        return api.post('/simulator/scenarios', data);
    },
    async updateScenario(id: string, data: { name: string; changes: unknown[]; basis: unknown }): Promise<SavedScenario> {
        return api.put(`/simulator/scenarios/${id}`, data);
    },
    async deleteScenario(id: string) {
        return api.delete(`/simulator/scenarios/${id}`);
    },
};

// Recurring payments: bills and subscriptions
export type RecurringCadence =
    | 'WEEKLY'
    | 'BIWEEKLY'
    | 'MONTHLY'
    | 'BIMONTHLY'
    | 'QUARTERLY'
    | 'SEMIANNUAL'
    | 'YEARLY';

export interface RecurringCategory {
    id: string;
    name: string;
    icon: string;
    type: 'INCOME' | 'EXPENSE' | 'GOAL';
    /** Set when it is a subcategory: the top-level one it belongs to. */
    parentName: string | null;
}

/** Days are 'YYYY-MM-DD'; amounts are what is paid, always positive. */
export interface RecurringPayment {
    id: string;
    name: string;
    status: 'ACTIVE' | 'ENDED';
    cadence: RecurringCadence;
    amount: number;
    amountVaries: boolean;
    matchText: string | null;
    matchIban: string | null;
    state: 'upcoming' | 'due' | 'late' | 'stopped';
    /** The payment `state` is about. */
    dueDate: string;
    /** The next one from today on. */
    nextDate: string;
    /** What the next one should be. */
    expected: number;
    monthlyCost: number;
    priceChange: { from: number; to: number; date: string } | null;
    chargedAfterEnd: { date: string; amount: number } | null;
    endedAt: string | null;
    category: RecurringCategory | null;
    accountId: string | null;
    /** Newest first. */
    payments: Array<{ id: string; date: string; amount: number }>;
}

export interface RecurringSuggestion {
    name: string;
    cadence: RecurringCadence;
    amount: number;
    amountVaries: boolean;
    anchorDate: string;
    nextDate: string;
    monthlyCost: number;
    matchText: string | null;
    matchIban: string | null;
    category: RecurringCategory | null;
    accountId: string | null;
    payments: Array<{ id: string; date: string; amount: number }>;
}

export interface RecurringOverview {
    today: string;
    summary: {
        activeCount: number;
        monthlyCost: number;
        dueThisMonth: number;
        paidThisMonth: number;
        lateCount: number;
        next: { id: string; name: string; amount: number; date: string } | null;
    };
    payments: RecurringPayment[];
    suggestions: RecurringSuggestion[];
}

export interface RecurringInput {
    name: string;
    cadence: RecurringCadence;
    amount: number;
    amountVaries?: boolean;
    /** One of its due dates. */
    anchorDate: string;
    matchText?: string | null;
    matchIban?: string | null;
}

export const recurringApi = {
    async getOverview(): Promise<RecurringOverview> {
        return api.get('/recurring');
    },
    async create(data: RecurringInput): Promise<RecurringPayment> {
        return api.post('/recurring', data);
    },
    /** Turns a suggestion down for good. */
    async dismiss(data: RecurringInput) {
        return api.post('/recurring/dismiss', data);
    },
    async update(
        id: string,
        data: Partial<Omit<RecurringInput, 'matchIban'>> & { status?: 'ACTIVE' | 'ENDED' },
    ): Promise<RecurringPayment> {
        return api.patch(`/recurring/${id}`, data);
    },
    /** The payment it is waiting for will not come: move on to the next one. */
    async skip(id: string): Promise<RecurringPayment> {
        return api.post(`/recurring/${id}/skip`, {});
    },
    async remove(id: string) {
        return api.delete(`/recurring/${id}`);
    },
};

// --- Budgets ---------------------------------------------------------------

export type BudgetPeriod = 'MONTHLY' | 'YEARLY';

/** A category's budget measured against what was spent. */
export interface BudgetItem {
    id: string;
    name: string;
    icon: string;
    color: string | null;
    parentId: string | null;
    period: BudgetPeriod;
    /** The period's own budget, before anything carried into it. */
    budget: number;
    rollover: boolean;
    /** Carried in from earlier months: negative after overspending. */
    carry: number;
    /** `budget` + `carry`: what there is to spend. */
    available: number;
    /** For a yearly budget in a month view: the year so far. */
    spent: number;
    remaining: number;
    over: boolean;
    /** What of `spent` was exceptional. It counts all the same. */
    exceptional: number;
    /** How many of the period's months had a budget; only those count. */
    budgetedMonths: number;
}

export interface BudgetReport {
    /** `none`: a budget cannot be scaled to this period. */
    kind: 'month' | 'year' | 'average' | 'none';
    months: number;
    items: BudgetItem[];
    /** Without double counting groups, and in a month without yearly budgets. */
    totals: { available: number; spent: number; remaining: number; overCount: number };
}

export interface BudgetInput {
    amount: number | null;
    period: BudgetPeriod;
    rollover: boolean;
    /** The first month it applies to (YYYY-MM). */
    month: string;
    /** Give every earlier month the same amount and period. */
    allMonths?: boolean;
}

export const budgetsApi = {
    /** Takes the same period parameters as the reports. */
    async getReport(params: Record<string, unknown>): Promise<BudgetReport> {
        return api.get('/budgets', params);
    },
    async set(categoryId: string, data: BudgetInput) {
        return api.put(`/budgets/${categoryId}`, data);
    },
    /** Starts the running balance again from zero in `month`. */
    async restart(categoryId: string, month: string) {
        return api.post(`/budgets/${categoryId}/restart`, { month });
    },
};

/** Why a category is suggested. */
export interface SuggestionReason {
    kind: 'payee' | 'iban' | 'words' | 'mcc' | 'rule' | 'named';
    text: string;
    /** Of the last `total` times, `agree` went to this category. */
    agree: number;
    total: number;
}

export interface CategoriseSuggestion {
    key: string;
    kind: 'categorise';
    payee: string;
    categoryId: string;
    because: SuggestionReason;
    transactions: { id: string; date: string; amount: number; description: string; title?: string }[];
}

/** How a rule takes one part of a payment: always so much, a percentage, or what is left. */
export type RulePartKind = 'AMOUNT' | 'PERCENT' | 'REST';

export interface RulePart {
    kind: RulePartKind;
    /** Positive: money, or per cent. Null for what is left. */
    value: number | null;
    categoryId: string | null;
    costObjectId: string | null;
    description: string | null;
}

/** One part of a payment, with the sign of the payment. */
export interface SplitPart {
    amount: number;
    categoryId: string | null;
    costObjectId: string | null;
    description: string | null;
    /** Marked by the user; a rule leaves it out. */
    exceptional?: boolean;
}

/** A payment, with what a rule would make of it. */
export interface DividedPayment {
    id: string;
    date: string;
    amount: number;
    description: string;
    title?: string;
    /** Null when the fixed amounts leave nothing for the rest. */
    splits: SplitPart[] | null;
}

/** What a rule says about one payment, or else words for a new rule. */
export interface PaymentDivision {
    rule: { id: string; name: string; parts: RulePart[] } | null;
    splits: SplitPart[] | null;
    words: string | null;
}

export interface EarlierPayments {
    rule: { id: string; name: string };
    transactions: (DividedPayment & {
        /** Of the size this rule is known for. */
        usual: boolean;
        /** The user said before that it stays whole. */
        left: boolean;
    })[];
}

/** Payments a rule would divide, but not without asking. */
export interface DivideSuggestion {
    key: string;
    kind: 'divide';
    rule: { id: string; name: string };
    /** Of an unusual size, or the fixed amounts do not fit. */
    unusual: boolean;
    /** What such a payment usually is, signed. */
    typical: number | null;
    transactions: DividedPayment[];
}

export interface RuleSuggestion {
    key: string;
    kind: 'rule-new' | 'rule-automatic' | 'rule-category' | 'rule-corrected' | 'rule-unused';
    /** rule-new and rule-category: where its transactions would go. */
    categoryId: string | null;
    agree: number;
    total: number;
    /** The rule it is about; null for a new one. */
    rule: { name: string; categoryId: string | null } | null;
    /** rule-new only: what it looks for. */
    field?: 'description' | 'mcc';
    text?: string;
    conditionsJson?: string;
}

/** The user keeps dividing such payments the same way: a rule for it, or another way for the one there is. */
export interface DivisionSuggestion {
    key: string;
    kind: 'rule-divide' | 'rule-parts';
    parts: RulePart[];
    agree: number;
    total: number;
    /** The rule it is about; null for a new one. */
    rule: { name: string; categoryId: string | null } | null;
    /** rule-divide only: what it looks for. */
    text?: string;
    conditionsJson?: string;
}

export interface BudgetSuggestion {
    key: string;
    kind: 'budget-new' | 'budget-raise' | 'budget-lower' | 'budget-yearly';
    categoryId: string;
    amount: number;
    period: BudgetPeriod;
    current: number | null;
    /** A typical month, or the last twelve together for a yearly budget. */
    typical: number;
    count: number;
    months: number;
}

export interface CategorySuggestion {
    key: string;
    kind: 'category-split' | 'category-new' | 'category-merge';
    basis: { kind: 'words' | 'mcc'; text: string } | null;
    name: string | null;
    fromId: string | null;
    intoId: string | null;
    transactionIds: string[];
    amount: number;
    share: number | null;
}

/** A payment that looks like one into, or out of, an investment. */
export interface InvestmentSuggestion {
    key: string;
    kind: 'investment-payment';
    investmentId: string;
    investment: string;
    transaction: { id: string; date: string; amount: number; description: string; title?: string };
}

/** Payments that look like the ones of a loan. */
export interface LoanSuggestion {
    key: string;
    kind: 'loan-payments';
    loanId: string;
    loan: string;
    transactions: { id: string; date: string; amount: number; description: string; title?: string }[];
}

/** An early repayment of a loan: what did it change? */
export interface RepaymentSuggestion {
    key: string;
    kind: 'loan-repayment';
    loanId: string;
    loan: string;
    repayment: RepaymentQuestion;
}

/** What probably is a cost of a home or car nothing was said about yet. */
export interface AssetCostsSuggestion {
    key: string;
    kind: 'asset-costs';
    assetId: string;
    asset: string;
    assetKind: AssetKind;
    /** The categories and bills it is about. */
    names: string[];
}

/** Cash is taken out, and no wallet says what it goes on. */
export interface CashSuggestion {
    key: string;
    kind: 'cash-wallet';
    withdrawals: number;
    amount: number;
    /** YYYY-MM-DD */
    since: string;
}

/** Several texts of the bank that are probably one shop, company or person. */
export interface NameSuggestion {
    key: string;
    kind: 'payee-new';
    name: string;
    words: string[];
    ibans: string[];
    payments: number;
    /** How it is written now, the most used first. */
    shown: string[];
}

/** What a goal would get of the savings no goal has yet. */
export interface GoalShare {
    goalId: string;
    name: string;
    targetAmount: number;
    savedAmount: number;
    /** YYYY-MM-DD, when it should be full. */
    due: string | null;
    amount: number;
}

export interface SavingsSuggestion {
    key: string;
    kind: 'savings-division';
    /** What there is to divide. */
    amount: number;
    shares: GoalShare[];
    /** What is left once every goal is full. */
    left: number;
}

export interface SavingsOption {
    kind: 'account' | 'investment';
    id: string;
    name: string;
    amount: number;
    /** Whether it counts as savings. */
    counted: boolean;
}

/** What the savings goals are filled from. */
export interface SavingsPot {
    /** Added up from accounts and investments, or typed in. */
    source: 'followed' | 'typed';
    total: number;
    assigned: number;
    /** Below zero when the goals hold more than there is. */
    unassigned: number;
    options: SavingsOption[];
    division: Pick<SavingsSuggestion, 'key' | 'shares' | 'left'> | null;
}

/** When a goal is full if saving goes on as it did. */
export interface GoalForecast {
    goalId: string;
    /** What no goal has yet is enough for it: it only has to be divided. */
    ready: boolean;
    /** YYYY-MM; null: it never is, or its payment comes first. */
    full: string | null;
    /** Months after its date. */
    late: number;
    /** What is missing on the day its payment is due. */
    short: number;
    /** It is not there in time. */
    missed: boolean;
}

/** What really reached the savings, and what that means for the goals. */
export interface SavingsPace {
    /** On average per month; null while too few months are known. */
    monthly: number | null;
    /** The complete months that comes from, oldest first. */
    months: { month: string; amount: number }[];
    /** The first month in which it is known; null when nothing ever moved. */
    knownFrom: string | null;
    /** Taken out for goals that were paid, which the months leave out. */
    forGoals: number;
    /** Exceptional payments, which they leave out as well. */
    exceptional: { out: number; in: number };
    /** Per month, for every goal to be in time; null: no need, or no help. */
    enough: number | null;
    /** Only the goals that are not full yet. */
    goals: GoalForecast[];
}

/** What a goal takes its amount and day from. */
export interface GoalFollows {
    kind: 'loan' | 'bill';
    id: string;
    name: string;
    /** The loan is paid off or the bill has ended. */
    over: boolean;
}

/** A goal as the server sends it: money as text, days as timestamps. */
export interface SavingsGoal {
    id: string;
    name: string;
    targetAmount: string;
    savedAmount: string;
    startDate: string;
    targetDate: string | null;
    categoryId: string | null;
    isEvergreen: boolean;
    targetMonths: number | null;
    follows: GoalFollows | null;
    /** It looks paid: the user has to say whether these savings paid it. */
    payment: { id: string; key: string; day: string; amount: number; description: string; title?: string } | null;
    /** Paid, or nothing left to pay: no more has to be saved for it. */
    settled: boolean;
    /** The safety cushion: its amount is this many months of spending. */
    cushionMonths: number | null;
    /** Of the essentials only. */
    cushionEssential: boolean;
}

export interface PaidGoal {
    id: string;
    name: string;
    kind: 'loan' | 'bill' | null;
    paidOn: string;
    amount: number;
    /** What of it the goal had saved. */
    fromSavings: number;
    /** Only the latest one of a bill can be taken back. */
    latest: boolean;
}

export interface CushionPoint {
    /** The end of a month, or today. */
    day: string;
    savings: number;
    /** The months it covered; null: it cannot be told. */
    all: number | null;
    essential: number | null;
}

export interface CushionCategory {
    id: string;
    name: string;
    icon: string;
    parentId: string | null;
    /** Only what is booked in it, not in its subcategories. */
    isEssential: boolean;
    /** What is booked in it, on average. */
    own: number;
    /** The same with its subcategories. */
    monthly: number;
}

/** How long the savings would last if no more money came in. */
export interface Cushion {
    source: 'followed' | 'typed';
    savings: number;
    /** What a month costs; null: too few months yet, or nobody said what is essential. */
    monthly: { all: number | null; essential: number | null };
    /** The complete months that comes from. */
    from: string | null;
    to: string | null;
    /** Spent in those months, and left out as exceptional. */
    exceptional: number;
    /** The first month in which it is known; null: nothing is recorded. */
    knownFrom: string | null;
    /** Oldest first, today last. Only today for savings that are typed in. */
    points: CushionPoint[];
    categories: CushionCategory[];
    /** What the loans cost per month: always essential. */
    loans: number;
    goal: { id: string; months: number; essential: boolean } | null;
}

export const cushionApi = {
    async get(): Promise<Cushion> {
        return api.get('/cushion');
    },
    /** Every essential category, each one on its own; the others are not. */
    async setEssentials(categoryIds: string[]): Promise<Cushion> {
        return api.put('/cushion/essentials', { categoryIds });
    },
    /** Makes it a goal, new or one there is, or changes that goal. */
    async setGoal(goal: { months: number; essential: boolean; goalId?: string; name?: string }): Promise<Cushion> {
        return api.put('/cushion/goal', goal);
    },
};

export const goalsApi = {
    async list(): Promise<SavingsGoal[]> {
        return api.get('/savings-goals');
    },
    async paid(): Promise<PaidGoal[]> {
        return api.get('/savings-goals/paid');
    },
    async create(goal: { name: string; targetAmount: number; targetDate: string }): Promise<{ id: string }> {
        return api.post('/savings-goals', goal);
    },
    /** A goal for the last payment of a loan, or for a bill. */
    async follow(what: { loanId: string } | { recurringId: string }): Promise<{ id: string }> {
        return api.post('/savings-goals/follow', what);
    },
    async unfollow(id: string) {
        return api.delete(`/savings-goals/${id}/follow`);
    },
    async markPaid(id: string, answer: { paymentId?: string; fromSavings: boolean }): Promise<{ paidId: string }> {
        return api.post(`/savings-goals/${id}/paid`, answer);
    },
    async markUnpaid(paidId: string) {
        return api.delete(`/savings-goals/${paidId}/paid`);
    },
    async remove(id: string) {
        return api.delete(`/savings-goals/${id}`);
    },
};

/** Every answer is the savings as they are after it. */
export const savingsApi = {
    async get(): Promise<SavingsPot> {
        return api.get('/savings-goals/savings');
    },
    /** Null when the savings are a typed total. */
    async pace(): Promise<SavingsPace | null> {
        return api.get('/savings-goals/savings/pace');
    },
    /** Everything that counts as savings from now on; nothing: a typed total. */
    async setSources(sources: { accountIds: string[]; investmentIds: string[] }): Promise<SavingsPot> {
        return api.put('/savings-goals/savings/sources', sources);
    },
    /** Puts savings no goal has yet into goals, or takes them out again. */
    async assign(amounts: { goalId: string; amount: number }[], undo = false): Promise<SavingsPot> {
        return api.post('/savings-goals/savings/assign', { amounts, undo });
    },
};

/** Something to be paid that has no goal yet. */
export interface GoalSuggestion {
    key: string;
    kind: 'goal-new';
    for: { kind: 'loan' | 'bill'; id: string; name: string; amount: number; due: string };
}

/** What a goal was for was paid: did its savings pay it? */
export interface GoalPaidSuggestion {
    key: string;
    kind: 'goal-paid';
    for: 'loan' | 'bill';
    goalId: string;
    goal: string;
    savedAmount: number;
    payment: { id: string; day: string; amount: number; description: string; title?: string };
}

/** A payment so unlike the others that it says nothing about a usual month. */
export interface ExceptionalSuggestion {
    key: string;
    kind: 'exceptional';
    transaction: { id: string; date: string; amount: number; description: string; title?: string };
    /** What it adds to the average month of a year. */
    monthly: number;
    /** What usually is spent, or comes in, in a month. */
    usual: number;
    /** Too little is recorded to know whether it comes back every year. */
    unsure: boolean;
}

export type Suggestion =
    | ExceptionalSuggestion
    | SavingsSuggestion
    | GoalSuggestion
    | GoalPaidSuggestion
    | CategoriseSuggestion
    | DivideSuggestion
    | RuleSuggestion
    | DivisionSuggestion
    | BudgetSuggestion
    | CategorySuggestion
    | InvestmentSuggestion
    | LoanSuggestion
    | RepaymentSuggestion
    | AssetCostsSuggestion
    | CashSuggestion
    | NameSuggestion;

export interface Suggestions {
    savings: (SavingsSuggestion | GoalSuggestion | GoalPaidSuggestion)[];
    categorise: CategoriseSuggestion[];
    divide: DivideSuggestion[];
    rules: (RuleSuggestion | DivisionSuggestion)[];
    budgets: BudgetSuggestion[];
    categories: CategorySuggestion[];
    investments: InvestmentSuggestion[];
    loans: (LoanSuggestion | RepaymentSuggestion)[];
    assets: AssetCostsSuggestion[];
    cash: CashSuggestion[];
    names: NameSuggestion[];
    exceptional: ExceptionalSuggestion[];
    total: number;
}

export interface AcceptSuggestion {
    key: string;
    /** Categories, loans and payments to divide: only these of its transactions. */
    transactionIds?: string[];
    /** New categories, rules and names. */
    name?: string;
    icon?: string;
    /** Budgets: the month it applies from. */
    from?: 'this' | 'next';
    /** Early repayments: what it changed. */
    repayment?: RepaymentEffect;
    /** Goals that were paid: false when other money paid it. */
    fromSavings?: boolean;
}

/** What an accept changed on transactions, to take it back with. */
export type Categorised = { categoryId: string; transactionIds: string[] }[];

export interface BankCheckTransaction {
    id: string;
    day: string;
    amount: number;
    description: string;
    pending: boolean;
    /** Typed in, and not matched with anything from the bank or a file. */
    byHand: boolean;
    /** Where it is recorded, when that is another account. */
    accountName?: string | null;
}

export type BankCheckCause =
    | { kind: 'start'; month: string | null; current: number; corrected: number }
    | { kind: 'duplicate' | 'by_hand' | 'elsewhere' | 'by_hand_other'; transactions: BankCheckTransaction[] };

/** How a bank-linked account compares with its bank, and whether it still syncs. */
export interface BankCheck {
    accountId: string;
    accountName: string;
    accountType: string;
    bankName: string;
    sync: {
        state: 'OK' | 'EXPIRING' | 'FAILED' | 'EXPIRED' | 'REVOKED';
        lastSyncedAt: string | null;
        failedAt: string | null;
        message: string | null;
        daysLeft: number;
    };
    balance: {
        state: 'MATCH' | 'OFF' | 'IGNORED' | 'CHECKING' | 'UNKNOWN';
        /** The bank's figure minus PriPerFin's, in money (what is owed is negative). */
        difference: number;
        bank: number | null;
        asOf: string | null;
        booked: boolean;
        lastMatch: string | null;
        since: string | null;
        always: boolean;
        causes: BankCheckCause[];
        window: { from: string; to: string } | null;
    };
}

/** Every answer is the accounts as they are after it. */
export const bankCheckApi = {
    async getAll(): Promise<BankCheck[]> {
        return api.get('/bank-check');
    },
    /** Makes the account start from what the bank's balance implies. */
    async correctStart(accountId: string, difference: number): Promise<BankCheck[]> {
        return api.post(`/bank-check/${accountId}/start`, { difference });
    },
    /** Stops reporting a difference; null reports it again. */
    async ignore(accountId: string, difference: number | null): Promise<BankCheck[]> {
        return api.post(`/bank-check/${accountId}/ignore`, { difference });
    },
};

/** Days are 'YYYY-MM-DD'. */
export interface FoundTransaction {
    id: string;
    day: string;
    amount: number;
    /** What of `amount` was looked for: less when only some parts of it match. */
    matched: number;
    description: string;
    /** What it is called; `description` is the bank's own text. */
    title?: string;
    notes: string | null;
    category: Pick<RecurringCategory, 'name' | 'icon' | 'parentName'> | null;
    /** What was found is split over several categories. */
    split: boolean;
    accountName: string | null;
    pending: boolean;
    /** What was found of it, or a part of that, is marked as exceptional. */
    exceptional: boolean;
    kind: 'transfer' | 'investment' | 'loan' | null;
}

export interface YearFound {
    year: number;
    count: number;
    paid: number;
    received: number;
}

export interface SearchResult {
    count: number;
    /** How many of them only move money between the user's own accounts. */
    transfers: number;
    paid: number;
    received: number;
    /** What of that paid off a loan or went into an investment. */
    notSpending: number;
    first: string | null;
    last: string | null;
    years: YearFound[];
    /** How many there are in the year asked for, or in all. */
    listed: number;
    transactions: FoundTransaction[];
}

/** Marks a payment, with every part of it, as one that says nothing about a usual month. */
export const exceptionalApi = {
    async set(id: string, exceptional: boolean) {
        return api.patch(`/transactions/${id}`, { exceptional });
    },
};

/** Transactions of all years at once, and what they come to. */
export const searchApi = {
    /** `exceptional`: only those the user marked; then `q` can be empty. */
    async find(q: string, opts: { year?: number | null; limit?: number; exceptional?: boolean } = {}): Promise<SearchResult> {
        return api.get('/transactions/search', {
            q,
            ...(opts.exceptional && { exceptional: true }),
            ...(opts.year && { year: opts.year }),
            ...(opts.limit && { limit: opts.limit }),
        });
    },
};

/** Categories, rules and budgets PriPerFin suggests; nothing changes until one is accepted. */
export const suggestionsApi = {
    async getAll(): Promise<Suggestions> {
        return api.get('/suggestions');
    },
    /** The category for a transaction being typed in. */
    async forDescription(description: string, amount?: number): Promise<{ categoryId: string | null; because: SuggestionReason | null }> {
        return api.get('/suggestions/category', { description, ...(amount ? { amount } : {}) });
    },
    /**
     * `divided`: the payments that now are; `rules`: the new rules that divide;
     * `exceptional`: the payments now marked as such.
     */
    async accept(items: AcceptSuggestion[]): Promise<{
        accepted: number;
        categorised: Categorised;
        divided?: string[];
        rules?: string[];
        exceptional?: string[];
    }> {
        return api.post('/suggestions/accept', { items });
    },
    async dismiss(key: string, undo = false) {
        return api.post('/suggestions/dismiss', { key, undo });
    },
    /** The others from the same payee that still have no category. */
    async similar(transactionId: string): Promise<{ payee: string; transactionIds: string[] }> {
        return api.get('/suggestions/similar', { transactionId });
    },
    async applyToSimilar(transactionId: string): Promise<Categorised[number]> {
        return api.post('/suggestions/similar', { transactionId });
    },
    async undoCategories(categorised: Categorised) {
        return api.post('/suggestions/undo-categories', { categorised });
    },
};

/** Rules that divide a payment; the others go through `api` as they always did. */
export const divisionsApi = {
    async forPayment(transactionId: string): Promise<PaymentDivision> {
        return api.get('/rules/division', { transactionId });
    },
    /** The payments that are whole and that this rule fits. */
    async payments(ruleId: string): Promise<EarlierPayments> {
        return api.get(`/rules/${ruleId}/payments`);
    },
    async divide(ruleId: string, transactionIds: string[]): Promise<{ transactionIds: string[] }> {
        return api.post(`/rules/${ruleId}/divide`, { transactionIds });
    },
    /** Makes those whole again that a rule divided. */
    async undo(transactionIds: string[]): Promise<{ count: number }> {
        return api.post('/rules/undivide', { transactionIds });
    },
};

export interface CategoryTrend {
    id: string;
    name: string;
    icon: string;
    color: string | null;
    parentId: string | null;
    /** Per month; a group's includes its subcategories. */
    spent: number[];
    /** What of it was exceptional; below zero for a refund. */
    exceptional: number[];
    /** The budget in each month; empty when only one account is looked at. */
    budgets: ({ amount: number; period: BudgetPeriod } | null)[];
}

export interface SpendingTrends {
    /** YYYY-MM. The last one is the current month, still running. */
    months: string[];
    total: number[];
    totalExceptional: number[];
    uncategorized: number[];
    uncategorizedExceptional: number[];
    categories: CategoryTrend[];
}

export interface NetWorthPoint {
    day: string;
    total: number;
    accounts: number;
    /** What is owed, as a negative figure. */
    cards: number;
    /** Money that is in no account. */
    other: number;
    investments: number;
    /** A home, a car and other valuables. */
    assets: number;
    /** What is owed on loans, as a negative figure. */
    loans: number;
}

export interface NetWorthHistory {
    /** The end of each month, then today. */
    points: NetWorthPoint[];
    /** What today's total, and each one before, is made of. */
    parts: {
        kind: 'account' | 'card' | 'other' | 'investment' | 'asset' | 'loan';
        id: string | null;
        name: string;
        values: number[];
    }[];
}

export const trendsApi = {
    /** Everything recorded; the screen shows the part it wants. */
    async getSpending(accountId?: string): Promise<SpendingTrends> {
        return api.get('/trends/spending', accountId ? { accountId } : undefined);
    },
    async getNetWorth(): Promise<NetWorthHistory> {
        return api.get('/trends/net-worth');
    },
};

// ---- Cash ----

/** Cash taken out, or missing at a count, that is not explained yet. */
export interface CashLot {
    id: string;
    kind: 'WITHDRAWAL' | 'RECEIVED' | 'COUNT';
    day: string;
    amount: number;
    /** Not explained yet. */
    left: number;
    description: string | null;
    title?: string;
    /** The bank's side of a withdrawal. */
    transactionId: string | null;
    accountName: string | null;
}

/** Something paid in cash. */
export interface CashHabit {
    amount: number;
    description: string;
    categoryId: string | null;
}

export interface CashEntry extends CashHabit {
    id: string;
    day: string;
    /** The withdrawal it was said about, if any. */
    lot: string | null;
    /** Split over several categories on Expenses. */
    divided: boolean;
}

export interface CashWallet {
    id: string;
    name: string;
    /** For what is not explained of a withdrawal without a category. */
    categoryId: string | null;
    from: string | null;
    /** The accounts whose withdrawals go into it. */
    accountIds: string[];
    /** What the last count found, less what was paid from it since. */
    held: number;
    count: { day: string; amount: number } | null;
    /** Newest first. */
    lots: CashLot[];
    /** What was entered, newest first. */
    entries: CashEntry[];
    /** How the last withdrawal was divided. */
    lastTime: CashHabit[];
    /** What is usually paid in cash. */
    often: CashHabit[];
    since: string;
    /** Where it went since then. */
    went: { categories: { categoryId: string | null; amount: number }[]; unexplained: number };
}

export interface CashFound {
    accountId: string;
    accountName: string;
    withdrawals: { id: string; day: string; amount: number; description: string; title?: string }[];
}

export interface CashOverview {
    wallets: CashWallet[];
    accounts: { id: string; name: string; walletId: string | null }[];
    /** What looks like a withdrawal and is in no wallet, by account. */
    found: CashFound[];
}

export interface WalletInput {
    name: string;
    accountIds: string[];
    categoryId: string | null;
}

export type CashPart = Omit<CashHabit, 'description'> & { description?: string };

export const cashApi = {
    async get(): Promise<CashOverview> {
        return api.get('/cash');
    },
    async create(wallet: WalletInput & { from: string }): Promise<{ id: string; added: number }> {
        return api.post('/cash/wallets', wallet);
    },
    async update(id: string, wallet: WalletInput): Promise<{ id: string; added: number }> {
        return api.put(`/cash/wallets/${id}`, wallet);
    },
    /** Its withdrawals count as before, and what was said about them goes. */
    async remove(id: string) {
        return api.delete(`/cash/wallets/${id}`);
    },
    async spend(id: string, part: CashPart & { day: string }) {
        return api.post(`/cash/wallets/${id}/spent`, part);
    },
    async explain(id: string, lotId: string, parts: CashPart[]) {
        return api.post(`/cash/wallets/${id}/lots/${lotId}`, { parts });
    },
    async count(id: string, day: string, amount: number) {
        return api.put(`/cash/wallets/${id}/count`, { day, amount });
    },
    async removeCount(id: string, day: string) {
        return api.delete(`/cash/wallets/${id}/count/${day}`);
    },
    /** Payments that can be put into a wallet, or paid from it into the bank. */
    async search(search: string): Promise<InvestmentPayment[]> {
        return api.get('/cash/withdrawals', { search });
    },
    /** Also from one wallet into another. */
    async put(id: string, transactionIds: string[]) {
        return api.post(`/cash/wallets/${id}/withdrawals`, { transactionIds });
    },
    /** They are no withdrawals: they count as before, and are not asked about. */
    async leaveOut(transactionIds: string[]) {
        return api.post('/cash/withdrawals/leave-out', { transactionIds });
    },
};

export interface InvestmentPayment {
    id: string;
    day: string;
    amount: number;
    description: string;
    /** What it is called; `description` is the bank's own text. */
    title?: string;
    accountName: string | null;
}

export interface Investment {
    id: string;
    name: string;
    /** Put in before, or outside, the payments PriPerFin knows. */
    openingAmount: number;
    openingDay: string | null;
    worth: number;
    putIn: number;
    gain: number;
    gainRate: number | null;
    /** The day the last value was typed in for. */
    valuedOn: string | null;
    values: { day: string; value: number }[];
    payments: InvestmentPayment[];
    /** Payments that look like it and wait for an answer. */
    likely: InvestmentPayment[];
}

export interface InvestmentInput {
    name: string;
    openingAmount?: number;
    openingDay?: string | null;
}

export const investmentsApi = {
    async getAll(): Promise<Investment[]> {
        return api.get('/investments');
    },
    async create(data: InvestmentInput & { worth?: { day: string; value: number } }): Promise<{ id: string }> {
        return api.post('/investments', data);
    },
    async update(id: string, data: Partial<InvestmentInput>) {
        return api.patch(`/investments/${id}`, data);
    },
    async remove(id: string) {
        return api.delete(`/investments/${id}`);
    },
    async setValue(id: string, day: string, value: number) {
        return api.put(`/investments/${id}/values`, { day, value });
    },
    async removeValue(id: string, day: string) {
        return api.delete(`/investments/${id}/values/${day}`);
    },
    async searchPayments(id: string, search: string): Promise<InvestmentPayment[]> {
        return api.get(`/investments/${id}/payments`, { search });
    },
    async addPayments(id: string, transactionIds: string[]) {
        return api.post(`/investments/${id}/payments`, { transactionIds });
    },
    /** They are not payments into it: stop asking. */
    async dismissPayments(id: string, transactionIds: string[]) {
        return api.post(`/investments/${id}/payments/dismiss`, { transactionIds });
    },
    async removePayment(id: string, transactionId: string) {
        return api.delete(`/investments/${id}/payments/${transactionId}`);
    },
};

export type LoanChange = { id: string; day: string } & (
    | { kind: 'RATE'; rate: number }
    /** Repaid early; `shorter` when it ends sooner instead of costing less a month. */
    | { kind: 'EXTRA'; amount: number; shorter: boolean }
    /** What the bank says is owed, and how many payments are left. */
    | { kind: 'BALANCE'; amount: number; months: number | null }
);

export interface LoanPayment extends InvestmentPayment {
    /** What it was; `unknown` when no payment was due around that day. */
    kind: 'payment' | 'interest' | 'principal' | 'extra' | 'unknown';
    interest: number;
    /** What it paid off. */
    debt: number;
    /**
     * Only an early repayment that was not typed in has one: what the user said
     * it changed, null when they have not.
     */
    answer?: RepaymentEffect | null;
}

/** An early repayment ends the loan SOONER, or makes the payment LOWER. */
export type RepaymentEffect = 'SOONER' | 'LOWER';

/** An early repayment the user has to say the effect of. */
export interface RepaymentQuestion {
    /** A payment's, or a change's when it was typed in. */
    id: string;
    /** `typed`: its payments since then say the other of what was typed in. */
    from: 'linked' | 'new' | 'typed';
    day: string;
    amount: number;
    description: string | null;
    title?: string;
    accountName: string | null;
    /** The next payment and the end, each way. */
    sooner: { amount: number; endsOn: string };
    lower: { amount: number; endsOn: string };
    /** What the payments since then say. */
    guess: RepaymentEffect | null;
}

export interface LoanYear {
    year: number;
    interest: number;
    principal: number;
    /** Repaid early. */
    extra: number;
    /** At the end of the year. */
    owed: number;
}

export interface LoanInput {
    name: string;
    assetId: string | null;
    /** Owed one month before the first payment. */
    amount: number;
    firstPayment: string;
    months: number;
    /** Per cent a year. */
    rate: number;
    /** What the last of those payments is when it is a larger one. */
    finalPayment: number | null;
    /** Variable rate: how often it is reviewed, and when first. */
    reviewMonths: number | null;
    firstReview: string | null;
    followPayments: boolean;
}

export interface Loan extends Omit<LoanInput, 'rate'> {
    id: string;
    startsOn: string;
    firstRate: number;
    owed: number;
    /** Today's. */
    rate: number;
    /** Null once it is paid off. */
    next: { due: string; amount: number; interest: number; principal: number } | null;
    paymentsLeft: number;
    lastAmount: number;
    endsOn: string | null;
    interestPaid: number;
    interestLeft: number;
    repaid: number;
    /** A review that has no new rate yet; it can have passed. */
    nextReview: string | null;
    /** The oldest first. */
    changes: LoanChange[];
    years: LoanYear[];
    payments: LoanPayment[];
    likely: InvestmentPayment[];
    questions: RepaymentQuestion[];
}

export const loansApi = {
    async getAll(): Promise<Loan[]> {
        return api.get('/loans');
    },
    async create(data: LoanInput): Promise<{ id: string }> {
        return api.post('/loans', data);
    },
    async update(id: string, data: LoanInput) {
        return api.put(`/loans/${id}`, data);
    },
    async remove(id: string) {
        return api.delete(`/loans/${id}`);
    },
    /** One of a kind per day: the same day again replaces it. */
    async setChange(
        id: string,
        change: { day: string } & (
            | { kind: 'RATE'; rate: number }
            | { kind: 'EXTRA'; amount: number; shorter: boolean }
            | { kind: 'BALANCE'; amount: number; months?: number }
        ),
    ) {
        return api.put(`/loans/${id}/changes`, change);
    },
    async removeChange(id: string, changeId: string) {
        return api.delete(`/loans/${id}/changes/${changeId}`);
    },
    /** NO: it is not an early repayment. */
    async answerRepayment(id: string, repaymentId: string, answer: RepaymentEffect | 'NO') {
        return api.put(`/loans/${id}/repayments/${repaymentId}`, { answer });
    },
    async searchPayments(id: string, search: string): Promise<InvestmentPayment[]> {
        return api.get(`/loans/${id}/payments`, { search });
    },
    async addPayments(id: string, transactionIds: string[]) {
        return api.post(`/loans/${id}/payments`, { transactionIds });
    },
    /** They are not payments on it: stop asking. */
    async dismissPayments(id: string, transactionIds: string[]) {
        return api.post(`/loans/${id}/payments/dismiss`, { transactionIds });
    },
    async removePayment(id: string, transactionId: string) {
        return api.delete(`/loans/${id}/payments/${transactionId}`);
    },
};

export type AssetKind = 'HOME' | 'CAR' | 'OTHER';

export interface AssetInput {
    name: string;
    kind: AssetKind;
    /** Per cent a year it goes up or down from its last value; null: it stays. */
    yearlyChange: number | null;
}

/** What is owned besides money: a home, a car, other valuables. */
export interface Asset extends AssetInput {
    id: string;
    worth: number;
    valuedOn?: string;
    /** The newest first. The oldest is the day it became theirs. */
    values: { day: string; value: number }[];
}

export const assetsApi = {
    async getAll(): Promise<Asset[]> {
        return api.get('/assets');
    },
    async create(data: AssetInput & { worth: { day: string; value: number } }): Promise<{ id: string }> {
        return api.post('/assets', data);
    },
    async update(id: string, data: AssetInput) {
        return api.put(`/assets/${id}`, data);
    },
    async remove(id: string) {
        return api.delete(`/assets/${id}`);
    },
    /** `was`: corrects the value of that day instead of adding one. */
    async setValue(id: string, day: string, value: number, was?: string) {
        return api.put(`/assets/${id}/values`, { day, value, ...(was ? { was } : {}) });
    },
    async removeValue(id: string, day: string) {
        return api.delete(`/assets/${id}/values/${day}`);
    },
};

/** What is a cost of a home or car: these categories and bills. */
export interface AssetCostsInput {
    categoryIds: string[];
    recurringIds: string[];
    /** Those of the categories that are fuel. */
    fuelIds: string[];
}

export interface CostPayment {
    id: string;
    day: string;
    description: string;
    title?: string;
    /** Above zero: it was paid. */
    amount: number;
}

export interface CostPart {
    kind: 'loan' | 'bill' | 'category' | 'none';
    id: string | null;
    name: string | null;
    icon: string | null;
    amount: number;
    payments: CostPayment[];
}

export interface CostYear {
    from: string;
    to: string;
    months: number;
    total: number;
    perMonth: number;
    /** What it lost in value, which is in the total, or gained, which is not. */
    lost: number;
    gained: number;
}

export interface AssetCost {
    id: string;
    name: string;
    kind: AssetKind;
    since: string | null;
    soldOn: string | null;
    /** Something was said to be a cost of it. */
    chosen: boolean;
    /** Whether it is known how its value changes. */
    changes: boolean;
    /** The last twelve complete months, or fewer; null: too soon. */
    year: (CostYear & {
        /** What left the accounts per month, loan payments whole. */
        paidPerMonth: number;
        parts: CostPart[];
    }) | null;
    /** Each calendar year, the newest first. */
    years: CostYear[];
    /** What the odometer said, the newest first. */
    readings: { day: string; km: number }[];
    km: { perYear: number; each: number; fuel: number | null } | null;
    /** Large payments from when it was bought: were they part of the price? */
    asks: CostPayment[];
    /** What probably belongs to it and was not said yet. */
    likely: AssetCostsInput;
}

export interface AssetCosts {
    assets: AssetCost[];
    categories: {
        id: string;
        name: string;
        icon: string;
        parentId: string | null;
        assetId: string | null;
        isFuel: boolean;
        /** What is booked in it per month, not in its subcategories. */
        own: number;
    }[];
    bills: { id: string; name: string; ended: boolean; assetId: string | null; monthly: number }[];
    loans: { id: string; name: string; assetId: string | null }[];
}

/** What a home or a car costs. */
export type CarEnergy = 'PETROL' | 'DIESEL' | 'POWER';

/** What a category or bill comes to a year with that car. */
export interface CarPart { key: string; name: string; amount: number }

/** Another car, to compare with their own. Null: the usual figure. */
export interface CarOffer {
    name: string;
    price: number;
    /** Years old when bought; 0: new. */
    age: number;
    /** Taxes and other costs of buying it. */
    fees: number;
    borrowed: number;
    rate: number;
    months: number;
    final: number | null;
    energy: CarEnergy;
    /** Litres or kWh per 100 km. */
    uses: number;
    /** Of a litre or a kWh. */
    unitPrice: number | null;
    /** Per cent of its value a year. */
    loses: number | null;
    /** Only what is not as for their own. */
    parts: CarPart[];
}

/** Keeping a car against replacing it: only what was typed in. */
export interface CarComparison {
    /** `now`, `last` (the loan's larger last payment) or YYYY-MM. */
    when: string;
    years: number;
    kmPerYear: number | null;
    sellFor: number | null;
    handBack: boolean;
    earlyFee: number;
    /** What their own will cost more a year than now. */
    repairs: number;
    loses: number | null;
    cars: CarOffer[];
}

export const assetCostsApi = {
    async get(): Promise<AssetCosts> {
        return api.get('/assets/costs');
    },
    /** Replaces what was said before about categories and bills. */
    async setCosts(id: string, costs: AssetCostsInput) {
        return api.put(`/assets/${id}/costs`, costs);
    },
    /**
     * Says it for one payment alone. Null: what its bill or category says, or
     * with `leftOut` nothing at all.
     */
    async setPayment(transactionId: string, assetId: string | null, leftOut = false) {
        return api.put(`/assets/payments/${transactionId}`, { assetId, leftOut });
    },
    /** `was`: corrects the reading of that day instead of adding one. */
    async setReading(id: string, day: string, km: number, was?: string) {
        return api.put(`/assets/${id}/readings`, { day, km, ...(was ? { was } : {}) });
    },
    async removeReading(id: string, day: string) {
        return api.delete(`/assets/${id}/readings/${day}`);
    },
    /** Null: nothing was compared yet. */
    async getComparison(id: string): Promise<CarComparison | null> {
        return (await api.get(`/assets/${id}/comparison`)).comparison;
    },
    async setComparison(id: string, comparison: CarComparison): Promise<CarComparison> {
        return api.put(`/assets/${id}/comparison`, comparison);
    },
};

/** The backup PriPerFin makes by itself every day. */
export interface AutoBackups {
    enabled: boolean;
    /** How many are kept. */
    kept: number;
    /** The newest first. */
    backups: { filename: string; at: string; size: number }[];
}

export const autoBackupApi = {
    async get(): Promise<AutoBackups> {
        return api.get('/backup/automatic');
    },
    async setEnabled(enabled: boolean): Promise<AutoBackups> {
        return api.put('/backup/automatic', { enabled });
    },
    async restore(filename: string) {
        return api.post('/backup/automatic/restore', { filename });
    },
};

/** A shop, company or person the user gave a name. */
export interface Payee {
    id: string;
    name: string;
    /** Its payments have one of these in the bank's text, or go to one of these accounts. */
    words: string[];
    ibans: string[];
    /** New payments get it by themselves. */
    categoryId: string | null;
}

export interface PayeeList {
    /** Whether what has no name is shown tidied. */
    tidy: boolean;
    payees: (Payee & { payments: number; last: string | null })[];
    /** Without a name, as they are shown; the most used first. */
    unnamed: { key: string; name: string; payments: number; last: string }[];
}

/** What giving a name starts from. */
export interface PayeeProposal {
    /** The name it has already. */
    payee: Payee | null;
    name: string;
    words: string[];
    ibans: string[];
    description: string;
}

export interface PayeePreview {
    payments: number;
    withoutCategory: number;
    texts: { description: string; payments: number }[];
    /** Another name that goes by the same. */
    taken: string | null;
}

export interface PayeeInput {
    name: string;
    words: string[];
    ibans: string[];
    categoryId: string | null;
    /** Also give the category to its payments that have none. */
    categorise?: boolean;
}

/** Where was paid the most in a period. */
export interface PayeeSpending {
    total: number;
    count: number;
    items: { id: string | null; key: string; name: string; amount: number; payments: number }[];
}

/** One shop, company or person, in every year. */
export interface PayeeDetails {
    /** Null: it has no name yet, and this is only how it is shown. */
    payee: Payee | null;
    key: string;
    name: string;
    count: number;
    /** Which way most of the money went. */
    way: 'out' | 'in';
    paid: number;
    received: number;
    /** What of `paid` paid off a loan or went into an investment. */
    notSpending: number;
    first: string | null;
    last: string | null;
    years: YearFound[];
    /** The last 24, the oldest first; net, the way it mostly went. */
    months: { month: string; amount: number }[];
    usual: { amount: number; steady: boolean; count: number; months: number } | null;
    categories: { categoryId: string | null; amount: number }[];
    texts: { description: string; payments: number }[];
    payments: {
        id: string;
        day: string;
        amount: number;
        description: string;
        notes: string | null;
        categoryId: string | null;
        split: boolean;
        accountName: string | null;
        pending: boolean;
    }[];
}

type SavedPayee = { payee: Payee; categorised: Categorised[number] | null };

export const payeesApi = {
    async getAll(): Promise<PayeeList> {
        return api.get('/payees');
    },
    async details(of: { id: string } | { key: string }): Promise<PayeeDetails> {
        return api.get('/payees/details', of);
    },
    /** Takes the period parameters of the reports. */
    async spending(params: Record<string, any>): Promise<PayeeSpending> {
        return api.get('/payees/spending', params);
    },
    async propose(transactionId: string): Promise<PayeeProposal> {
        return api.get('/payees/proposal', { transactionId });
    },
    async preview(of: { id?: string; words: string[]; ibans: string[] }): Promise<PayeePreview> {
        return api.post('/payees/preview', of);
    },
    /** With a name that is there already, this adds to what it goes by. */
    async create(payee: PayeeInput): Promise<SavedPayee> {
        return api.post('/payees', payee);
    },
    async update(id: string, payee: PayeeInput): Promise<SavedPayee> {
        return api.put(`/payees/${id}`, payee);
    },
    async remove(id: string) {
        return api.delete(`/payees/${id}`);
    },
    async setTidy(on: boolean) {
        return api.post('/settings/tidy_names', { value: on ? 'on' : 'off' });
    },
};
