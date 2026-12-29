import { LitElement, html, css, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { api, getApiBaseUrl, authApi, bankSyncApi, haApi, readApiError, request } from '../api/client';
import { i18n } from '../i18n/i18n';
import { translateServerError } from '../i18n/server-errors';
import { getAppBasePath } from '../utils/router-paths';
import {
  appBar,
  bottomSheet,
  icon,
  mobileUI,
  snackbar,
  watchMobileViewport,
  type SnackbarOptions,
} from '../styles/mobile-ui';

import {
  CHART_PALETTE,
  contentWidth,
  desktopUI,
  field as formField,
  footnote,
  segmented,
  watchViewportWidth,
} from '../styles/desktop-ui';

import 'emoji-picker-element';
import '../components/auto-backups';
import { accountIcon } from '../utils/cash';
import { currencySymbol } from '../utils/currency';
import { NOTIFY_EVENT } from '../components/app-toast';

/** Countries offered when connecting a bank; the browser supplies their names. */
const BANK_COUNTRIES = [
  ['ES', '🇪🇸'],
  ['PT', '🇵🇹'],
  ['FR', '🇫🇷'],
  ['DE', '🇩🇪'],
  ['IT', '🇮🇹'],
  ['NL', '🇳🇱'],
  ['IE', '🇮🇪'],
  ['BE', '🇧🇪'],
  ['AT', '🇦🇹'],
  ['PL', '🇵🇱'],
] as const;

/** The sub-screens the mobile settings list drills into. */
type SettingsSection =
  | 'profile'
  | 'accounts'
  | 'bankSync'
  | 'homeAssistant'
  | 'costObjects'
  | 'backup'
  | 'danger';

/**
 * The desktop content pane also owns the three preference controls the phone
 * reaches through picker sheets, so it has one section the drill-down list
 * does not.
 */
type DesktopSection = SettingsSection | 'general';

@customElement('view-settings')
export class ViewSettings extends LitElement {
    @state() categories: any[] = [];
    @state() accounts: any[] = [];
    @state() loading = false;
    @state() showAddForm = false;
    @state() editModeId: string | null = null;
    @state() categoryToDelete: string | null = null;
    @state() categoryForm: { name: string; icon: string; color: string; budget: number | null; type: string; parentId: string } = {
        name: '',
        icon: '',
        color: '#000000',
        budget: null,
        type: 'EXPENSE',
        parentId: '',
    };
    @state() showEmojiPicker = false;
    @state() currency = 'USD';
    @state() backupLoading = false;
    @state() restoreLoading = false;
    @state() encryptionKey = '';
    @state() decryptionKey = '';

    // Profile management
    @state() currentProfile: any = null;
    @state() profiles: any[] = [];
    @state() showChangePinModal = false;
    @state() showCreateProfileModal = false;
    @state() showDeleteProfileModal = false;
    @state() showDeleteAllDataModal = false;
    @state() changePinForm = { oldPin: '', newPin: '', confirmPin: '' };
    @state() createProfileForm = { name: '', pin: '', confirmPin: '' };
    @state() deleteProfilePin = '';
    @state() deleteAllDataConfirmText = '';

    // Account management
    @state() showAccountForm = false;
    @state() editAccountId: string | null = null;
    @state() accountForm = { name: '', initialBalance: 0, type: 'DEBIT' as 'DEBIT' | 'CREDIT' };
    @state() accountToDelete: string | null = null;

    // Bank Sync management (Enable Banking)
    @state() bankSyncSettings = { hasAppId: false, hasKey: false, redirectUrl: null as string | null, autoSyncEnabled: true };
    @state() bankConnections: any[] = [];
    @state() showBankCredentialsForm = false;
    @state() bankAppId = '';
    @state() bankKey = '';
    @state() bankRedirectUrl = '';
    @state() showConnectBankModal = false;
    @state() bankCountry = 'ES';
    @state() availableBanks: any[] = [];
    @state() selectedBankName = 'Abanca';
    @state() bankSearchQuery = '';
    @state() loadingBanks = false;
    @state() bankSyncLoading = false;
    @state() bankConnecting = false;
    @state() bankAuthUrl: string | null = null;
    @state() initialLookbackDays = 90;

    // Cost Objects management
    @state() costObjects: any[] = [];
    @state() showCostObjectForm = false;
    @state() editCostObjectId: string | null = null;
    @state() costObjectForm = { name: '', icon: '', color: '#6366f1' };
    @state() costObjectToDelete: string | null = null;
    @state() showCostObjectEmojiPicker = false;

    // --- Mobile layer (<= 600px). The desktop scroll above the breakpoint is untouched. ---
    @state() isMobile = false;
    /** Sub-screen being shown, or null for the navigation list. */
    @state() mobileSection: SettingsSection | null = null;
    /** Which single-choice picker sheet is open, if any. */
    @state() enumSheet: 'language' | 'currency' | 'theme' | null = null;
    @state() theme = localStorage.getItem('priperfin_theme') || 'auto';
    @state() snack: SnackbarOptions | null = null;

    // --- Desktop layer (> 600px) ---
    /** The section the content pane is showing. */
    @state() private desktopSection: DesktopSection = 'general';
    /** Account whose inline expand is open. */
    @state() private openAccountId: string | null = null;
    /** Current balance per account, loaded when the section is first opened. */
    @state() private accountBalances: Record<string, number> = {};
    /** This month's transactions, for the cost-object spend bars. */
    @state() private monthTransactions: any[] = [];
    /** Drives the responsive removal of the index pane. */
    @state() viewportWidth = window.innerWidth;

    private unwatchViewport?: () => void;
    private unwatchWidth?: () => void;
    private snackTimer?: number;

    static styles = [css`
        :host {
            display: block;
        }

        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 24px;
        }
        h1 {
            font: var(--md-sys-typescale-headline-medium);
            color: var(--md-sys-color-on-surface);
            margin: 0;
        }

        .section-title {
            font: var(--md-sys-typescale-title-large);
            margin-bottom: 16px;
            color: var(--md-sys-color-on-surface);
            margin-top: 32px;
        }

        .settings-group {
            background: var(--md-sys-color-surface-container-low);
            padding: 24px;
            border-radius: var(--md-sys-shape-corner-medium);
            margin-bottom: 24px;
            box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.12), 0 1px 2px 0 rgba(0, 0, 0, 0.24);
        }

        /* Form Elements */
        .form-group {
            margin-bottom: 16px;
        }
        label {
            display: block;
            margin-bottom: 8px;
            font: var(--md-sys-typescale-label-medium);
            color: var(--md-sys-color-on-surface-variant);
        }
        input,
        select,
        textarea {
            height: 40px;
            padding: 0 16px;
            border: 1px solid var(--md-sys-color-outline);
            border-radius: 4px;
            display: block;
            width: 100%;
            box-sizing: border-box;
            background: transparent;
            color: var(--md-sys-color-on-surface);
            font: var(--md-sys-typescale-body-large);
            transition: border-color 0.2s;
        }
        textarea {
            height: 100px;
            padding: 10px 16px;
            font-family: monospace;
            font-size: 0.85rem;
            resize: vertical;
        }
        input:focus,
        select:focus,
        textarea:focus {
            border-color: var(--md-sys-color-primary);
            outline: 2px solid var(--md-sys-color-primary);
        }

        select option {
            background-color: var(--md-sys-color-surface);
            color: var(--md-sys-color-on-surface);
        }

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
            transition: background-image 0.2s, box-shadow 0.2s, background-color 0.2s;
            background: var(--md-sys-color-secondary-container);
            color: var(--md-sys-color-on-secondary-container);
        }
        button:hover {
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
            background-image: linear-gradient(rgba(29, 25, 43, 0.08), rgba(29, 25, 43, 0.08));
        }
        .btn-primary {
            background-color: var(--md-sys-color-primary);
            color: var(--md-sys-color-on-primary);
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
        }
        .btn-primary:hover {
            box-shadow: 0 1px 3px 1px rgba(0, 0, 0, 0.15);
            background-image: linear-gradient(rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.08));
        }
        .btn-secondary {
            background-color: var(--md-sys-color-surface-container-high);
            color: var(--md-sys-color-on-surface);
        }
        .btn-danger {
            background-color: var(--md-sys-color-error);
            color: var(--md-sys-color-on-error);
        }

        .form-card {
            background: var(--md-sys-color-surface-container);
            padding: 24px;
            border-radius: var(--md-sys-shape-corner-medium);
            margin-bottom: 24px;
            border: 1px solid var(--md-sys-color-outline-variant);
        }
        .form-card h3 {
            margin-top: 0;
            font: var(--md-sys-typescale-title-medium);
            margin-bottom: 16px;
        }

        emoji-picker {
            position: relative;
            width: 350px;
            height: 350px;
            --emoji-size: 1.5rem;
            background: var(--md-sys-color-surface-container-high);
            border: 1px solid var(--md-sys-color-outline-variant);
            border-radius: 12px;
            box-shadow: var(--md-sys-elevation-3, 0 8px 16px rgba(0, 0, 0, 0.2));
            z-index: 1001;
        }

        :host([data-theme='dark']) emoji-picker {
            border-color: var(--md-sys-color-outline);
        }

        /* Tables */
        .table-container {
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            border-radius: var(--md-sys-shape-corner-medium);
            border: 1px solid var(--md-sys-color-outline-variant);
            margin-bottom: 2rem;
            background: var(--md-sys-color-surface);
        }
        table {
            width: 100%;
            min-width: 500px;
            border-collapse: separate;
            border-spacing: 0;
            background: var(--md-sys-color-surface);
        }
        th,
        td {
            padding: 12px 16px;
            text-align: left;
            border-bottom: 1px solid var(--md-sys-color-outline-variant);
            vertical-align: middle;
            color: var(--md-sys-color-on-surface);
        }
        th {
            background: var(--md-sys-color-surface-container);
            font: var(--md-sys-typescale-title-small);
            color: var(--md-sys-color-on-surface-variant);
            text-transform: none;
            letter-spacing: 0.1px;
        }
        td {
            font: var(--md-sys-typescale-body-medium);
        }
        tr:last-child td {
            border-bottom: none;
        }
        tr:hover {
            background-color: var(--md-sys-color-surface-container-highest);
        }

        .category-icon {
            width: 32px;
            height: 32px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 8px;
            margin-right: 12px;
            font-size: 1.25rem;
        }

        .modal-overlay {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 1000;
        }
        .modal {
            background: var(--md-sys-color-surface-container-high);
            padding: 24px;
            border-radius: 28px;
            box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
            max-width: 480px;
            width: 100%;
            color: var(--md-sys-color-on-surface);
            box-sizing: border-box;
            max-height: 90vh;
            overflow-y: auto;
        }
        .modal h3 {
            font: var(--md-sys-typescale-headline-small);
            margin-top: 0;
            color: var(--md-sys-color-on-surface);
            margin-bottom: 16px;
        }
        .modal p {
            color: var(--md-sys-color-on-surface-variant);
            font: var(--md-sys-typescale-body-medium);
            margin-bottom: 24px;
        }
        .modal-actions {
            display: flex;
            justify-content: flex-end;
            gap: 8px;
            margin-top: 20px;
        }

        .actions {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }

        /* Bank Sync Specific Styles */
        .bank-card {
            background: var(--md-sys-color-surface);
            border: 1px solid var(--md-sys-color-outline-variant);
            border-radius: 12px;
            padding: 16px;
            margin-bottom: 16px;
        }
        .bank-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 12px;
        }
        .bank-title {
            font-weight: 600;
            font-size: 1.1rem;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .status-badge {
            padding: 4px 10px;
            border-radius: 12px;
            font-size: 0.75rem;
            font-weight: 600;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .status-active {
            background: rgba(16, 185, 129, 0.15);
            color: rgb(16, 185, 129);
        }
        .status-expiring {
            background: rgba(245, 158, 11, 0.15);
            color: rgb(245, 158, 11);
        }
        .status-expired {
            background: rgba(239, 68, 68, 0.15);
            color: rgb(239, 68, 68);
        }
        .status-pill {
            padding: 3px 8px;
            border-radius: 6px;
            font-size: 0.75rem;
            font-weight: 500;
        }

        @media (max-width: 600px) {
            .header {
                flex-direction: column;
                align-items: flex-start;
                gap: 1rem;
            }
            .section-title {
                margin-top: 1.5rem;
            }
            .settings-group {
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

        .s-group + .s-group { margin-top: 20px; }
        .s-group-label { padding: 0 0 6px; }

        .s-row {
            display: flex;
            align-items: center;
            gap: 12px;
            min-height: 56px;
            padding: 8px 16px;
            margin: 0 -16px;
            width: calc(100% + 32px);
            box-sizing: border-box;
            border: none;
            border-bottom: 1px solid var(--md-sys-color-surface-container-high);
            background: none;
            text-align: left;
            color: var(--md-sys-color-on-surface);
            font: inherit;
            cursor: pointer;
        }
        .s-row:last-child { border-bottom: none; }
        .s-row .m-icon { color: var(--md-sys-color-on-surface-variant); }
        .s-row.danger,
        .s-row.danger .m-icon { color: var(--md-sys-color-error); }

        .s-row-label {
            flex: 1;
            min-width: 0;
            font: var(--md-sys-typescale-body-large);
        }
        .s-row-value {
            font: 400 14px/20px 'Roboto', sans-serif;
            color: var(--md-sys-color-on-surface-variant);
            white-space: nowrap;
        }
        .s-row-caption {
            font: 400 13px/16px 'Roboto', sans-serif;
            color: var(--md-sys-color-on-surface-variant);
        }

        .s-avatar {
            width: 36px;
            height: 36px;
            border-radius: 18px;
            background: var(--md-sys-color-primary-container);
            color: var(--md-sys-color-on-primary-container);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font: 500 16px/1 'Roboto', sans-serif;
            flex-shrink: 0;
        }

        /* Sub-screens reuse the desktop section markup, so undo its outer chrome */
        .s-subscreen .section-title { display: none; }
        .s-subscreen .settings-group {
            background: none;
            box-shadow: none;
            padding: 0;
            margin: 0;
            border-radius: 0;
        }
        /* The mobile styles take the shape off every button */
        .s-subscreen :is(.btn-primary, .btn-secondary, .btn-danger) {
            min-height: 44px;
            padding: 0 20px;
            border-radius: 22px;
            font: 500 14px/20px 'Roboto', sans-serif;
        }
        .s-subscreen .table-container { margin: 0; border-right: none; }
    /* ---------- desktop ---------- */

    /* Index pane: mobile's grouped nav list, made persistent */
    .ds-index {
      display: flex;
      flex-direction: column;
      gap: 18px;
      min-height: 0;
      overflow-y: auto;
      padding-bottom: 8px;
    }
    .ds-group { display: flex; flex-direction: column; gap: 2px; }
    .ds-group-label {
      font: 500 11px/14px 'Roboto', sans-serif;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--md-sys-color-on-surface-variant);
      padding: 0 12px 8px;
    }
    .ds-item {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 44px;
      padding: 6px 12px;
      border-radius: 12px;
      box-sizing: border-box;
      text-align: left;
      color: var(--md-sys-color-on-surface);
      cursor: pointer;
      background: transparent;
    }
    .ds-item:hover { background: var(--md-sys-color-surface-container); }
    .ds-item.selected {
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
    }
    .ds-item.danger { color: var(--md-sys-color-error); }
    .ds-item .m-icon { color: inherit; }
    .ds-item-label {
      display: block;
      font: 400 14px/20px 'Roboto', sans-serif;
      color: inherit;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ds-item-label.selected { font-weight: 500; }
    .ds-item-caption {
      display: block;
      font: 400 11px/14px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ds-item.selected .ds-item-caption { color: inherit; opacity: 0.8; }
    .ds-item-value {
      font: 400 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      flex-shrink: 0;
    }

    /* Content pane */
    .ds-pane-head {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      flex-shrink: 0;
      padding: 16px 20px 12px;
    }
    .ds-section-title {
      font: 500 18px/24px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
    }
    .ds-section-blurb {
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      text-wrap: pretty;
    }
    .ds-pane-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 4px 20px 20px;
    }

    /* Section navigation has to exist at every width, so the pane grows a chip
       row whenever the index is dropped. */
    .ds-chip-row {
      display: flex;
      gap: 8px;
      flex-shrink: 0;
      overflow-x: auto;
      scrollbar-width: none;
      padding: 0 20px 12px;
    }
    .ds-chip-row::-webkit-scrollbar { display: none; }
    .ds-chip {
      height: 34px;
      padding: 0 14px;
      border-radius: 17px;
      border: 1px solid var(--md-sys-color-outline);
      background: transparent;
      color: var(--md-sys-color-on-surface);
      font: 500 13px/16px 'Roboto', sans-serif;
      white-space: nowrap;
      cursor: pointer;
      flex-shrink: 0;
      box-sizing: border-box;
    }
    .ds-chip:hover { background: var(--md-sys-color-surface-container); }
    .ds-chip.selected {
      background: var(--md-sys-color-secondary-container);
      color: var(--md-sys-color-on-secondary-container);
      border-color: transparent;
    }
    .ds-chip.danger { color: var(--md-sys-color-error); }
    .ds-chip.danger.selected { color: var(--md-sys-color-on-secondary-container); }

    /* Profile chip in the page header */
    .ds-profile-chip {
      display: flex;
      align-items: center;
      gap: 10px;
      height: 40px;
      padding: 0 14px 0 8px;
      border-radius: 20px;
      background: var(--md-sys-color-surface-container);
      box-sizing: border-box;
      flex-shrink: 0;
      max-width: 220px;
    }
    .ds-avatar {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--md-sys-color-primary);
      color: var(--md-sys-color-on-primary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font: 500 13px/1 'Roboto', sans-serif;
      flex-shrink: 0;
    }
    .ds-avatar.large { width: 48px; height: 48px; font-size: 20px; }
    .ds-avatar.muted {
      background: var(--md-sys-color-surface-container-highest);
      color: var(--md-sys-color-on-surface-variant);
    }
    .ds-profile-name {
      display: block;
      font: 500 13px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ds-profile-meta {
      display: block;
      font: 400 11px/14px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .ds-profile-title {
      font: 500 16px/22px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
    }

    /* Setting rows */
    .ds-rows { display: flex; flex-direction: column; }
    .ds-row {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 60px;
      padding: 8px 0;
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
      box-sizing: border-box;
    }
    .ds-row:last-child { border-bottom: none; }
    .ds-row.plain { border-bottom: none; }
    .ds-row .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .ds-row-label {
      font: 400 15px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
    }
    .ds-row-caption {
      font: 400 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
      text-wrap: pretty;
    }
    .ds-truncate { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ds-block-title {
      font: 500 15px/20px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
    }

    /* Accounts table */
    .ds-table-head {
      display: grid;
      align-items: center;
      gap: 12px;
      height: 36px;
      border-bottom: 1px solid var(--md-sys-color-outline-variant);
      font: 500 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface-variant);
    }
    .ds-table-head .right { text-align: right; }
    .ds-account-row {
      display: grid;
      align-items: center;
      gap: 12px;
      min-height: 52px;
      padding: 6px 0;
      border-bottom: 1px solid var(--md-sys-color-surface-container-high);
      box-sizing: border-box;
      cursor: pointer;
      width: 100%;
      text-align: left;
      color: inherit;
      font: inherit;
      background: none;
    }
    .ds-account-row:hover { background: var(--md-sys-color-surface-container-low); }
    .ds-account-row .m-icon { color: var(--md-sys-color-on-surface-variant); }
    .ds-account-name {
      font: 500 14px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ds-account-meta {
      font: 400 12px/16px 'Roboto', sans-serif;
      color: var(--md-sys-color-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ds-opening {
      text-align: right;
      font: 400 14px/20px 'Roboto Mono', ui-monospace, monospace;
      color: var(--md-sys-color-on-surface-variant);
      white-space: nowrap;
    }
    .ds-current {
      text-align: right;
      font: 500 14px/20px 'Roboto Mono', ui-monospace, monospace;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
    }
    .ds-current.negative { color: var(--md-sys-color-error); }

    /* Cards: backup, danger zone, credentials */
    .ds-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 16px;
      align-items: start;
    }
    .ds-card {
      padding: 16px;
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 12px;
      box-sizing: border-box;
    }
    .ds-card.danger { border-color: var(--pf-error-border); }
    .ds-card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
    .ds-card-head .m-icon { color: var(--md-sys-color-primary); }
    .ds-card-head.danger .m-icon { color: var(--md-sys-color-error); }
    .ds-textarea {
      height: 96px;
      padding: 10px 12px;
      resize: vertical;
      font: 400 12px/16px 'Roboto Mono', ui-monospace, monospace;
    }

    /* Bank sync */
    .ds-credential {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 16px;
      border-radius: 12px;
      background: var(--md-sys-color-surface-container-low);
      box-sizing: border-box;
    }
    .ds-credential .m-icon { color: var(--pf-positive); }
    .ds-credential.pending .m-icon { color: var(--md-sys-color-outline); }
    .ds-connection {
      border: 1px solid var(--md-sys-color-outline-variant);
      border-radius: 12px;
      padding: 12px 14px;
      margin-top: 10px;
      box-sizing: border-box;
    }
    .ds-connection-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .ds-bank-tile {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: var(--md-sys-color-primary);
      color: var(--md-sys-color-on-primary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font: 500 13px/1 'Roboto', sans-serif;
      flex-shrink: 0;
      overflow: hidden;
    }
    /* A logo sits on white whatever the theme: bank logos assume it. */
    .ds-bank-tile.has-logo { background: #fff; border: 1px solid var(--md-sys-color-outline-variant); }
    .ds-bank-tile img, .bank-logo { width: 100%; height: 100%; object-fit: contain; padding: 4px; box-sizing: border-box; }
    .bank-logo { width: 28px; height: 28px; padding: 2px; border-radius: 6px; background: #fff; }
    .ds-linking { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
    .ds-linking-row {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 40px;
      padding: 0 10px;
      border-radius: 8px;
      background: var(--md-sys-color-surface);
      box-sizing: border-box;
    }
    .ds-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      flex-wrap: nowrap;
      gap: 2px;
      color: var(--md-sys-color-outline);
    }
    .ds-linking-name {
      flex: 1;
      min-width: 0;
      font: 400 13px/18px 'Roboto', sans-serif;
      color: var(--md-sys-color-on-surface);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `, mobileUI, desktopUI];

    async firstUpdated() {
        const storedCurrency = localStorage.getItem('priperfin_currency');
        if (storedCurrency) this.currency = storedCurrency;
        const params = new URLSearchParams(window.location.search);
        // The bank check sends people here to connect a bank again
        if (params.get('section') === 'bankSync') {
            this.desktopSection = 'bankSync';
            this.mobileSection = 'bankSync';
        }
        await this.loadData();

        // Support opening add form via URL parameter
        if (params.get('add') === 'true') {
            this.showAddForm = true;
        }

        // Handle Bank Sync OAuth Callback (?code=...)
        if (params.has('code')) {
            const code = params.get('code')!;
            // Remove code from URL without triggering reload
            params.delete('code');
            params.delete('state');
            const newSearch = params.toString() ? `?${params.toString()}` : '';
            window.history.replaceState({}, '', `${window.location.pathname}${newSearch}`);
            await this.handleBankCallback(code);
        }
    }

    connectedCallback() {
        super.connectedCallback();
        i18n.addEventListener('lang-change', () => this.requestUpdate());
        this.unwatchViewport = watchMobileViewport(this);
        this.unwatchWidth = watchViewportWidth(this);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        i18n.removeEventListener('lang-change', () => this.requestUpdate());
        this.unwatchViewport?.();
        this.unwatchWidth?.();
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

    @state() private pendingConfirm: { message: string; confirmLabel: string } | null = null;

    // ---- Home Assistant ----
    @state() private haUser: { id: string; name: string | null; displayName: string | null } | null = null;
    @state() private haMappedProfileName: string | null = null;
    @state() private haLinked = false;
    @state() private haInfo: { addonHostname: string | null; integrationUrl: string | null; appVersion: string | null; allowDirectAccess: boolean } | null = null;
    @state() private apiTokens: Array<{ id: string; name: string; createdAt: string; lastUsedAt: string | null }> = [];
    @state() private newTokenName = '';
    @state() private createdToken: { name: string; token: string } | null = null;
    @state() private tokenCopied = false;
    @state() private haBusy = false;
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

    async loadData() {
        this.loading = true;
        try {
            const [cats, accts, costObjs, profile, allProfiles, bankSettings, bankConns, haUser, haInfo, tokens] = await Promise.all([
                api.get('/categories'),
                api.get('/accounts'),
                api.get('/cost-objects'),
                authApi.getCurrentProfile().catch(() => null),
                authApi.getProfiles().catch(() => []),
                bankSyncApi.getSettings().catch(() => ({ hasAppId: false, hasKey: false, redirectUrl: null })),
                bankSyncApi.getConnections().catch(() => []),
                authApi.getHaUser().catch(() => null),
                haApi.getInfo().catch(() => null),
                authApi.listApiTokens().catch(() => []),
            ]);
            this.haUser = haUser?.user ?? null;
            this.haMappedProfileName = haUser?.mappedProfileName ?? null;
            this.haLinked = !!haUser?.linkedToCurrentProfile;
            this.haInfo = haInfo;
            this.apiTokens = tokens || [];
            this.categories = cats || [];
            this.accounts = accts || [];
            this.costObjects = costObjs || [];
            this.currentProfile = profile?.profile || null;
            this.profiles = allProfiles || [];
            this.bankSyncSettings = bankSettings || { hasAppId: false, hasKey: false, redirectUrl: null, autoSyncEnabled: true, initialLookbackDays: 90 };
            this.initialLookbackDays = bankSettings?.initialLookbackDays || 90;
            this.bankConnections = bankConns || [];
            if (bankSettings?.redirectUrl) {
                this.bankRedirectUrl = bankSettings.redirectUrl;
            } else if (!this.bankRedirectUrl) {
                this.bankRedirectUrl = `${window.location.origin}${getAppBasePath(document.baseURI)}settings`;
            }
        } catch (e: any) {
            console.error(e);
        } finally {
            this.loading = false;
        }
    }

    async handleCurrencyChange(e: Event) {
        const val = (e.target as HTMLSelectElement).value;
        this.currency = val;
        localStorage.setItem('priperfin_currency', val);
        // Also kept server-side so the Home Assistant integration can label
        // money sensors; the UI itself keeps reading localStorage.
        await api.post('/settings/currency', { value: val }).catch(() => null);
        window.location.reload();
    }

    // ---- Home Assistant ----

    private async toggleHaLink(enable: boolean) {
        this.haBusy = true;
        try {
            if (enable) {
                await authApi.linkHaUser();
                this.haLinked = true;
                this.haMappedProfileName = this.currentProfile?.name ?? null;
                this.notify(i18n.t('settings.home_assistant.link_saved'));
            } else {
                await authApi.unlinkHaUser();
                this.haLinked = false;
                this.haMappedProfileName = null;
                this.notify(i18n.t('settings.home_assistant.unlink_saved'));
            }
        } catch (e: any) {
            this.notify(i18n.t('settings.home_assistant.link_failed') + (e?.message ? `: ${e.message}` : ''));
        } finally {
            this.haBusy = false;
        }
    }

    private async createApiToken() {
        const name = this.newTokenName.trim() || 'Home Assistant';
        this.haBusy = true;
        try {
            const created = await authApi.createApiToken(name);
            this.createdToken = { name: created.name, token: created.token };
            this.tokenCopied = false;
            this.newTokenName = '';
            this.apiTokens = await authApi.listApiTokens().catch(() => this.apiTokens);
        } catch (e: any) {
            this.notify(i18n.t('settings.home_assistant.token_create_failed') + (e?.message ? `: ${e.message}` : ''));
        } finally {
            this.haBusy = false;
        }
    }

    private async revokeApiToken(token: { id: string; name: string }) {
        const ok = await this.askConfirm(
            i18n.t('settings.home_assistant.revoke_confirm', { name: token.name }),
            i18n.t('settings.home_assistant.revoke'),
        );
        if (!ok) return;
        try {
            await authApi.revokeApiToken(token.id);
            this.apiTokens = this.apiTokens.filter(t => t.id !== token.id);
            if (this.createdToken?.name === token.name) this.createdToken = null;
            this.notify(i18n.t('settings.home_assistant.token_revoked'));
        } catch (e: any) {
            this.notify(i18n.t('settings.home_assistant.token_revoke_failed') + (e?.message ? `: ${e.message}` : ''));
        }
    }

    private async copyCreatedToken() {
        if (!this.createdToken) return;
        try {
            await navigator.clipboard.writeText(this.createdToken.token);
            this.tokenCopied = true;
        } catch {
            this.tokenCopied = false;
        }
    }

    private formatDateTime(value: string | null): string {
        if (!value) return i18n.t('settings.home_assistant.never_used');
        return new Date(value).toLocaleString(i18n.getLocale());
    }

    /** The Home Assistant section, shared by the phone sub-screen and the desktop pane. */
    private renderHomeAssistantSection() {
        const t = (key: string, params?: Record<string, string | number>) => i18n.t(`settings.home_assistant.${key}`, params);
        const profileName = this.currentProfile?.name ?? '';
        const userLabel = this.haUser
            ? (this.haUser.displayName || this.haUser.name || this.haUser.id)
            : null;
        const mappedElsewhere = this.haUser && this.haMappedProfileName && !this.haLinked;
        return html`
            <div style="font-size: 0.85rem; color: var(--md-sys-color-on-surface-variant); margin-bottom: 16px;">
                ${t('intro')}
            </div>

            <!-- Ingress user mapping -->
            <div style="display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--md-sys-color-surface-container); border-radius: 8px; margin-bottom: 12px; gap: 12px; flex-wrap: wrap;">
                <div style="flex: 1; min-width: 240px;">
                    <div style="font-weight: 500; font-size: 0.9rem;">
                        ${userLabel
                            ? t('link_toggle', { user: userLabel, profile: profileName })
                            : t('no_user')}
                    </div>
                    <div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);">
                        ${userLabel
                            ? (mappedElsewhere
                                ? t('mapped_elsewhere', { profile: this.haMappedProfileName ?? '' })
                                : t('link_desc'))
                            : t('no_user_desc')}
                    </div>
                </div>
                ${userLabel ? html`
                    <label style="position: relative; display: inline-block; width: 44px; height: 24px; flex-shrink: 0; cursor: pointer;">
                        <input
                            type="checkbox"
                            .checked="${this.haLinked}"
                            ?disabled="${this.haBusy}"
                            @change="${(e: Event) => this.toggleHaLink((e.target as HTMLInputElement).checked)}"
                            style="opacity: 0; width: 0; height: 0; position: absolute;"
                        />
                        <span style="position: absolute; top: 0; left: 0; right: 0; bottom: 0; background-color: ${this.haLinked ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-variant)'}; transition: .3s; border-radius: 24px; border: 1px solid var(--md-sys-color-outline-variant);">
                            <span style="position: absolute; height: 16px; width: 16px; left: ${this.haLinked ? '22px' : '3px'}; bottom: 3px; background-color: var(--md-sys-color-surface); transition: .3s; border-radius: 50%;"></span>
                        </span>
                    </label>
                ` : nothing}
            </div>

            <!-- Integration address -->
            <div style="padding: 12px 16px; background: var(--md-sys-color-surface-container); border-radius: 8px; margin-bottom: 20px;">
                <div style="font-weight: 500; font-size: 0.9rem;">${t('integration_url_label')}</div>
                <div style="font-family: 'Roboto Mono', monospace; font-size: 0.9rem; margin: 6px 0; user-select: all; word-break: break-all;">
                    ${this.haInfo?.integrationUrl ?? t('integration_url_unknown')}
                </div>
                <div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);">
                    ${this.haInfo?.integrationUrl ? t('integration_url_hint') : t('integration_url_unknown_hint')}
                </div>
            </div>

            <!-- API tokens -->
            <div style="font-weight: 500; font-size: 0.95rem; margin-bottom: 4px;">${t('tokens_title')}</div>
            <div style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant); margin-bottom: 12px;">${t('tokens_desc')}</div>

            ${this.createdToken ? html`
                <div style="padding: 12px 16px; background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container); border-radius: 8px; margin-bottom: 12px;">
                    <div style="font-weight: 500; font-size: 0.9rem;">${t('token_created_title', { name: this.createdToken.name })}</div>
                    <div style="font-size: 0.75rem; margin-bottom: 8px;">${t('token_created_desc')}</div>
                    <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                        <code style="flex: 1; min-width: 200px; font-family: 'Roboto Mono', monospace; font-size: 0.85rem; user-select: all; word-break: break-all; background: var(--md-sys-color-surface); color: var(--md-sys-color-on-surface); padding: 8px; border-radius: 6px;">${this.createdToken.token}</code>
                        <button class="d-btn-outlined" @click="${this.copyCreatedToken}">
                            ${this.tokenCopied ? t('copied') : t('copy')}
                        </button>
                        <button class="d-btn-text" @click="${() => { this.createdToken = null; }}">${i18n.t('common.close')}</button>
                    </div>
                </div>
            ` : nothing}

            <div style="display: flex; gap: 8px; align-items: center; margin-bottom: 12px; flex-wrap: wrap;">
                <input
                    class="d-input"
                    style="flex: 1; min-width: 200px;"
                    type="text"
                    maxlength="40"
                    placeholder="${t('token_name_placeholder')}"
                    .value="${this.newTokenName}"
                    @input="${(e: any) => { this.newTokenName = e.target.value; }}"
                    @keydown="${(e: KeyboardEvent) => { if (e.key === 'Enter') this.createApiToken(); }}" />
                <button class="d-btn" ?disabled="${this.haBusy}" @click="${this.createApiToken}">
                    ${icon('add', 20)}
                    <span>${t('create_token')}</span>
                </button>
            </div>

            ${this.apiTokens.length === 0
                ? html`<div style="font-size: 0.85rem; color: var(--md-sys-color-on-surface-variant);">${t('no_tokens')}</div>`
                : html`
                    <div class="ds-rows">
                        ${this.apiTokens.map(token => html`
                            <div class="ds-row">
                                ${icon('key', 20)}
                                <div style="flex: 1; min-width: 0">
                                    <div class="ds-row-label">${token.name}</div>
                                    <div class="ds-row-caption">
                                        ${t('created_on', { date: this.formatDateTime(token.createdAt) })}
                                        · ${t('last_used', { date: this.formatDateTime(token.lastUsedAt) })}
                                    </div>
                                </div>
                                <button class="d-btn-text" @click="${() => this.revokeApiToken(token)}">
                                    ${t('revoke')}
                                </button>
                            </div>
                        `)}
                    </div>
                `}
        `;
    }

    handleLanguageChange(e: Event) {
        const val = (e.target as HTMLSelectElement).value as 'en' | 'es';
        i18n.setLocale(val);
    }

    handleThemeChange(theme: string) {
        localStorage.setItem('priperfin_theme', theme);
        window.dispatchEvent(new CustomEvent('theme-change', { detail: { theme } }));
    }

    // ============= Delete Operations =============
    async deleteProfileData() {
        if (!(await this.askConfirm(`⚠️ ${i18n.t('auth.settings.profileDataDeleteConfirm')}`, i18n.t('common.delete')))) return;

        try {
            await api.delete('/admin/reset');
            this.notify(i18n.t('auth.settings.profileDataResetSuccess'));
            const basePath = getAppBasePath(document.baseURI);
            window.location.href = new URL(basePath, window.location.origin).href;
        } catch (e: any) {
            console.error('Failed to reset profile data', e);
            this.notify(i18n.t('auth.settings.profileDataResetFailed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async handleDeleteProfile() {
        if (!this.deleteProfilePin) {
            this.notify(i18n.t('auth.settings.deleteProfilePinRequired'));
            return;
        }

        try {
            await api.delete('/auth/profile', { pin: this.deleteProfilePin });
            this.notify(i18n.t('auth.settings.profileDeletedSuccess'));
            this.showDeleteProfileModal = false;
            this.deleteProfilePin = '';
            const basePath = getAppBasePath(document.baseURI);
            window.location.href = new URL(basePath + 'login', window.location.origin).href;
        } catch (e: any) {
            this.notify(i18n.t('auth.settings.deleteProfileFailed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async handleDeleteAllData() {
        if (this.deleteAllDataConfirmText !== 'DELETE ALL') {
            this.notify(i18n.t('auth.settings.deleteAllConfirmError'));
            return;
        }

        try {
            await api.delete('/admin/reset-all');
            localStorage.clear();
            this.notify(i18n.t('auth.settings.deleteAllSuccess'));
            this.showDeleteAllDataModal = false;
            this.deleteAllDataConfirmText = '';
            const basePath = getAppBasePath(document.baseURI);
            window.location.href = new URL(basePath + 'setup', window.location.origin).href;
        } catch (e: any) {
            this.notify(i18n.t('auth.settings.deleteAllFailed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    // ============= Profile Management =============
    async handleChangePin() {
        if (this.changePinForm.newPin !== this.changePinForm.confirmPin) {
            this.notify(i18n.t('auth.setup.pinMismatch'));
            return;
        }

        if (this.changePinForm.newPin.length < 4 || this.changePinForm.newPin.length > 6) {
            this.notify(i18n.t('auth.settings.pinLengthError'));
            return;
        }

        try {
            await authApi.changePin(this.changePinForm.oldPin, this.changePinForm.newPin);
            this.notify(i18n.t('auth.settings.pinChangedSuccess'));
            this.showChangePinModal = false;
            this.changePinForm = { oldPin: '', newPin: '', confirmPin: '' };
            const basePath = getAppBasePath(document.baseURI);
            window.location.href = new URL(basePath + 'login', window.location.origin).href;
        } catch (e: any) {
            this.notify(i18n.t('auth.settings.changePinFailed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async handleCreateProfile() {
        if (!this.createProfileForm.name || this.createProfileForm.name.length < 3) {
            this.notify(i18n.t('auth.settings.profileNameLengthError'));
            return;
        }

        if (this.createProfileForm.pin !== this.createProfileForm.confirmPin) {
            this.notify(i18n.t('auth.setup.pinMismatch'));
            return;
        }

        if (this.createProfileForm.pin.length < 4 || this.createProfileForm.pin.length > 6) {
            this.notify(i18n.t('auth.settings.pinLengthError'));
            return;
        }

        try {
            await authApi.createProfile(this.createProfileForm.name, this.createProfileForm.pin);
            this.notify(i18n.t('auth.settings.createProfileSuccess').replace('{name}', this.createProfileForm.name));
            this.showCreateProfileModal = false;
            this.createProfileForm = { name: '', pin: '', confirmPin: '' };
            await this.loadData();
        } catch (e: any) {
            this.notify(i18n.t('auth.settings.createProfileFailed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async handleLogout() {
        try {
            await authApi.logout();
            const basePath = getAppBasePath(document.baseURI);
            window.location.href = new URL(basePath + 'login', window.location.origin).href;
        } catch (e: any) {
            console.error('Logout failed:', e);
            api.clearSession();
            const basePath = getAppBasePath(document.baseURI);
            window.location.href = new URL(basePath + 'login', window.location.origin).href;
        }
    }

    async createBackup() {
        this.backupLoading = true;
        try {
            const response = await api.post('/backup/create', {
                encryptionKey: this.encryptionKey || undefined,
            });
            const { filename, downloadUrl } = response;
            const endpoint = downloadUrl.startsWith('/api') ? downloadUrl.substring(4) : downloadUrl;
            const blob = await api.download(endpoint);

            const blobUrl = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(blobUrl);

            this.notify(i18n.t('settings.backup_created'));
            this.encryptionKey = '';
        } catch (e: any) {
            console.error('[ViewSettings] Backup creation failed:', e);
            this.notify(i18n.t('settings.backup_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        } finally {
            this.backupLoading = false;
        }
    }

    async restoreBackup(event: Event) {
        const input = event.target as HTMLInputElement;
        if (!input.files || input.files.length === 0) return;

        const file = input.files[0];

        if (!(await this.askConfirm(i18n.t('settings.restore_warning'), i18n.t('settings.restore_backup')))) {
            input.value = '';
            return;
        }

        this.restoreLoading = true;
        try {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('confirmOverwrite', 'true');
            if (this.decryptionKey) {
                formData.append('decryptionKey', this.decryptionKey);
            }

            const token = localStorage.getItem('session_token');
            const headers: HeadersInit = {};
            if (token) {
                headers['X-Session-Token'] = token;
            }

            const response = await request(`${getApiBaseUrl()}/backup/restore`, {
                method: 'POST',
                headers: headers,
                body: formData,
                credentials: 'same-origin',
            });

            if (!response.ok) throw await readApiError(response);

            this.notify(i18n.t('settings.backup_restored'));
            this.decryptionKey = '';
            window.location.reload();
        } catch (e: any) {
            console.error('Failed to restore backup', e);
            this.notify(i18n.t('settings.restore_failed') + ':\n\n' + e.message);
        } finally {
            this.restoreLoading = false;
            input.value = '';
        }
    }

    // ============= Bank Sync Management (Enable Banking) =============
    async saveBankCredentials() {
        if (!this.bankAppId && !this.bankKey && !this.bankRedirectUrl) {
            this.notify(i18n.t('bank_sync.fill_one_field'));
            return;
        }

        this.loading = true;
        try {
            const result = await bankSyncApi.saveSettings({
                appId: this.bankAppId ? this.bankAppId.trim() : undefined,
                key: this.bankKey ? this.bankKey.trim() : undefined,
                redirectUrl: this.bankRedirectUrl ? this.bankRedirectUrl.trim() : undefined,
            });
            this.bankSyncSettings = result;
            this.showBankCredentialsForm = false;
            this.bankKey = '';
            this.notify(i18n.t('bank_sync.credentials_saved'));
        } catch (e: any) {
            console.error('Failed to save bank credentials', e);
            this.notify(i18n.t('bank_sync.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        } finally {
            this.loading = false;
        }
    }

    async toggleAutoSync(e: Event) {
        const checkbox = e.target as HTMLInputElement;
        const autoSyncEnabled = checkbox.checked;
        try {
            const result = await bankSyncApi.saveSettings({ autoSyncEnabled });
            this.bankSyncSettings = { ...this.bankSyncSettings, ...result };
        } catch (e: any) {
            console.error('Failed to update auto-sync setting', e);
            checkbox.checked = !autoSyncEnabled;
            this.notify(i18n.t('bank_sync.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async updateInitialLookback(days: number) {
        this.initialLookbackDays = days;
        try {
            const result = await bankSyncApi.saveSettings({ initialLookbackDays: days });
            this.bankSyncSettings = { ...this.bankSyncSettings, ...result };
        } catch (e: any) {
            console.error('Failed to update initial lookback setting', e);
            this.notify(i18n.t('bank_sync.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    handleKeyFileUpload(e: Event) {
        const input = e.target as HTMLInputElement;
        if (!input.files || input.files.length === 0) return;
        const file = input.files[0];
        const reader = new FileReader();
        reader.onload = (event) => {
            if (event.target?.result) {
                this.bankKey = event.target.result as string;
            }
        };
        reader.readAsText(file);
    }

    async openConnectBankModal() {
        if (!this.bankSyncSettings.hasAppId || !this.bankSyncSettings.hasKey) {
            this.notify(i18n.t('bank_sync.configure_first'));
            this.showBankCredentialsForm = true;
            return;
        }
        this.bankAuthUrl = null;
        this.showConnectBankModal = true;
        await this.loadBanksForCountry(this.bankCountry);
    }

    async loadBanksForCountry(country: string) {
        this.loadingBanks = true;
        this.bankCountry = country;
        this.bankAuthUrl = null;
        try {
            const banks = await bankSyncApi.getBanks(country);
            this.availableBanks = banks || [];
            if (this.availableBanks.length > 0) {
                const abanca = this.availableBanks.find((b: any) => b.name.toLowerCase().includes('abanca'));
                this.selectedBankName = abanca ? abanca.name : this.availableBanks[0].name;
            }
        } catch (e: any) {
            console.error('Failed to load banks', e);
            this.notify(i18n.t('bank_sync.load_banks_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        } finally {
            this.loadingBanks = false;
        }
    }

    async connectBank() {
        if (!this.selectedBankName) {
            this.notify(i18n.t('bank_sync.select_bank_required'));
            return;
        }

        this.bankConnecting = true;
        this.bankAuthUrl = null;
        try {
            const redirectUrl = this.bankRedirectUrl || `${window.location.origin}${getAppBasePath(document.baseURI)}settings`;
            const result = await bankSyncApi.startAuth({
                aspspName: this.selectedBankName,
                country: this.bankCountry,
                redirectUrl,
            });

            if (result?.url) {
                this.bankAuthUrl = result.url;
                
                // Banking authorization cannot run inside an iframe (Home Assistant Ingress) due to X-Frame-Options: DENY.
                // We navigate the top browser window or open in a new tab/window.
                if (window.top && window.top !== window) {
                    try {
                        window.top.location.href = result.url;
                        return;
                    } catch (e) {
                        // If cross-origin iframe security blocks window.top, open in a new window/tab
                        window.open(result.url, '_blank', 'noopener,noreferrer');
                    }
                } else {
                    window.location.href = result.url;
                }
            } else {
                throw new Error(i18n.t('bank_sync.no_auth_url'));
            }
        } catch (e: any) {
            console.error('Failed to start bank authorization', e);
            this.notify(i18n.t('bank_sync.sync_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        } finally {
            this.bankConnecting = false;
        }
    }

    async handleBankCallback(code: string) {
        this.bankSyncLoading = true;
        try {
            const result = await bankSyncApi.handleCallback(code);
            const accountCount = result.accounts?.length || 0;
            this.notify(
                i18n.t(accountCount === 1 ? 'bank_sync.connected_one' : 'bank_sync.connected', {
                    bank: result.aspspName,
                    n: accountCount,
                }),
            );
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to complete bank connection callback', e);
            this.notify(i18n.t('bank_sync.connect_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        } finally {
            this.bankSyncLoading = false;
        }
    }

    async promptManualCode() {
        const input = prompt(i18n.t('bank_sync.paste_code_prompt'));
        if (!input) return;
        let code = input.trim();
        if (code.includes('code=')) {
            const match = code.match(/[?&]code=([^&]+)/);
            if (match) {
                code = decodeURIComponent(match[1]);
            }
        }
        await this.handleBankCallback(code);
    }

    async disconnectBank(connectionId: string, bankName: string) {
        if (!(await this.askConfirm(i18n.t('bank_sync.disconnect_confirm').replace('{bank}', bankName), i18n.t('bank_sync.disconnect')))) {
            return;
        }

        try {
            await bankSyncApi.deleteConnection(connectionId);
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to disconnect bank', e);
            this.notify(i18n.t('bank_sync.disconnect_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    /** Card / current account / savings, from the bank's cash account type. */
    private bankAccountKind(bankAcc: any): string {
        const type = String((typeof bankAcc === 'object' && bankAcc?.cash_account_type) || '').toUpperCase();
        if (type === 'CARD') return i18n.t('bank_sync.bank_card');
        if (type === 'CACC') return i18n.t('bank_sync.bank_current_account');
        if (type === 'SVGS') return i18n.t('bank_sync.bank_savings');
        return '';
    }

    /** Mirrors the API's describeBankAccount, for the option label. */
    private suggestedAccountName(bankAcc: any, bankName: string): string {
        const entry = typeof bankAcc === 'object' && bankAcc ? bankAcc : {};
        const base = [entry.name, entry.product, entry.details]
            .map((v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''))
            .find(Boolean) || bankName;
        const iban = String(entry.account_id?.iban || entry.iban || '').replace(/\s+/g, '');
        return iban.length >= 8 ? `${base} ··${iban.slice(-4)}` : base;
    }

    async handleCreateLinkedAccount(connectionId: string, bankAccountUid: string) {
        try {
            const account = await bankSyncApi.createLinkedAccount(connectionId, bankAccountUid);
            this.notify(i18n.t('bank_sync.account_created_linked', { name: account?.name ?? '' }));
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to create linked account', e);
            this.notify(i18n.t('bank_sync.link_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async handleLinkAccount(accountId: string, bankAccountUid: string, connectionId: string, bankAcc?: any) {
        try {
            await bankSyncApi.linkAccount(accountId, bankAccountUid, connectionId);
            const account = this.accounts.find(a => a.id === accountId);
            const isCard = String(bankAcc?.cash_account_type || '').toUpperCase() === 'CARD';
            this.notify(
                isCard && account && account.type !== 'CREDIT'
                    ? i18n.t('bank_sync.card_type_hint', { account: account.name })
                    : i18n.t('bank_sync.account_linked'),
            );
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to link account', e);
            this.notify(i18n.t('bank_sync.link_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async handleUnlinkAccount(accountId: string) {
        try {
            await bankSyncApi.unlinkAccount(accountId);
            this.notify(i18n.t('bank_sync.account_unlinked'));
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to unlink account', e);
            this.notify(i18n.t('bank_sync.unlink_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async syncBankNow(accountId?: string) {
        this.bankSyncLoading = true;
        try {
            const result = await bankSyncApi.syncTransactions(accountId);
            const expiredAcc = result?.accountsSynced?.find((a: any) => a.status === 'EXPIRED');
            const errorAcc = result?.accountsSynced?.find((a: any) => a.status === 'ERROR');

            if (expiredAcc) {
                this.notify(`⚠️ ${expiredAcc.accountName}: ${i18n.t(expiredAcc.reason === 'REVOKED' ? 'bank_sync.sync_revoked_warning' : 'bank_sync.sync_expired_warning')}`);
            } else if (errorAcc && (result?.newCount ?? 0) === 0 && (result?.duplicateCount ?? 0) === 0) {
                this.notify(`⚠️ ${errorAcc.accountName}: ${errorAcc.message ? translateServerError(errorAcc.message) : i18n.t('bank_sync.sync_failed')}`);
            } else {
                const msg = i18n.t('bank_sync.sync_success')
                    .replace('{newCount}', String(result?.newCount || '0'))
                    .replace('{duplicateCount}', String(result?.duplicateCount || '0'));
                this.notify(msg);
            }
            await this.loadData();
        } catch (e: any) {
            console.error('Bank sync failed', e);
            this.notify(i18n.t('bank_sync.sync_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        } finally {
            this.bankSyncLoading = false;
        }
    }

    resetForm() {
        this.categoryForm = { name: '', icon: '', color: '', budget: null, type: 'EXPENSE', parentId: '' };
        this.editModeId = null;
        this.showAddForm = false;
        this.showEmojiPicker = false;
    }

    toggleAddForm() {
        if (this.showAddForm) {
            this.resetForm();
        } else {
            this.resetForm();
            this.showAddForm = true;
        }
    }

    async startEdit(cat: any) {
        this.categoryForm = {
            name: cat.name || '',
            icon: cat.icon || '',
            color: cat.color || '#000000',
            budget: cat.budget !== undefined ? cat.budget : null,
            type: cat.type || 'EXPENSE',
            parentId: cat.parentId || '',
        };
        this.editModeId = cat.id;
        this.showAddForm = true;
        this.showEmojiPicker = false;

        await this.updateComplete;
        const formCard = this.shadowRoot?.querySelector('.form-card');
        if (formCard) {
            formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    async saveCategory() {
        try {
            const payload = {
                name: this.categoryForm.name,
                icon: this.categoryForm.icon,
                budget: this.categoryForm.type === 'EXPENSE' ? this.categoryForm.budget : null,
                type: this.categoryForm.type,
                parentId: this.categoryForm.parentId || null,
            };

            if (this.editModeId) {
                await api.patch(`/categories/${this.editModeId}`, payload);
            } else {
                await api.post('/categories', payload);
            }
            this.resetForm();
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to save category', e);
            this.notify(i18n.t('categories.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async deleteCategory(id: string) {
        this.categoryToDelete = id;
    }

    async confirmDelete() {
        if (!this.categoryToDelete) return;
        const id = this.categoryToDelete;

        try {
            await api.delete(`/categories/${id}`);
            await this.loadData();
            this.categoryToDelete = null;
        } catch (e: any) {
            console.error('Failed to delete category', e);
            this.notify(i18n.t('categories.delete_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    // ============= Account Management =============
    resetAccountForm() {
        this.accountForm = { name: '', initialBalance: 0, type: 'DEBIT' };
        this.editAccountId = null;
        this.showAccountForm = false;
    }

    startEditAccount(account: any) {
        this.accountForm = {
            name: account.name,
            initialBalance: Number(account.initialBalance) || 0,
            type: account.type || 'DEBIT',
        };
        this.editAccountId = account.id;
        this.showAccountForm = true;
    }

    /** Resolves to whether the account was saved. */
    async saveAccount(): Promise<boolean> {
        if (!this.accountForm.name) {
            this.notify(i18n.t('accounts.name_required'));
            return false;
        }

        try {
            const payload = {
                name: this.accountForm.name,
                initialBalance: this.accountForm.initialBalance,
                type: this.accountForm.type,
            };

            if (this.editAccountId) {
                await api.patch(`/accounts/${this.editAccountId}`, payload);
            } else {
                await api.post('/accounts', payload);
            }

            this.resetAccountForm();
            await this.loadData();
            if (!this.isMobile) await this.loadAccountBalances();
            return true;
        } catch (e: any) {
            console.error('Failed to save account', e);
            this.notify(i18n.t('accounts.save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
            return false;
        }
    }

    async confirmDeleteAccount() {
        if (!this.accountToDelete) return;

        try {
            await api.delete(`/accounts/${this.accountToDelete}`);
            await this.loadData();
            this.accountToDelete = null;
        } catch (e: any) {
            console.error('Failed to delete account', e);
            this.notify(i18n.t('accounts.delete_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    // ============= Cost Object Management =============
    resetCostObjectForm() {
        this.costObjectForm = { name: '', icon: '', color: '#6366f1' };
        this.editCostObjectId = null;
        this.showCostObjectForm = false;
        this.showCostObjectEmojiPicker = false;
    }

    startEditCostObject(costObject: any) {
        this.costObjectForm = {
            name: costObject.name,
            icon: costObject.icon,
            color: costObject.color || '#6366f1',
        };
        this.editCostObjectId = costObject.id;
        this.showCostObjectForm = true;
    }

    async saveCostObject() {
        if (!this.costObjectForm.name || !this.costObjectForm.icon) {
            this.notify(i18n.t('settings.cost_object_required'));
            return;
        }

        try {
            const payload = {
                name: this.costObjectForm.name,
                icon: this.costObjectForm.icon,
                color: this.costObjectForm.color,
            };

            if (this.editCostObjectId) {
                await api.patch(`/cost-objects/${this.editCostObjectId}`, payload);
            } else {
                await api.post('/cost-objects', payload);
            }

            this.resetCostObjectForm();
            await this.loadData();
        } catch (e: any) {
            console.error('Failed to save cost object', e);
            this.notify(i18n.t('settings.cost_object_save_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    async confirmDeleteCostObject() {
        if (!this.costObjectToDelete) return;

        try {
            await api.delete(`/cost-objects/${this.costObjectToDelete}`);
            await this.loadData();
            this.costObjectToDelete = null;
        } catch (e: any) {
            console.error('Failed to delete cost object', e);
            this.notify(i18n.t('settings.cost_object_delete_failed') + ': ' + (e.message || i18n.t('common.unknown_error')));
        }
    }

    renderCategoryTable(categories: any[], showParentChild = false, showBudget = true) {
        const symbol = currencySymbol(this.currency);

        let rows = categories;
        if (showParentChild) {
            rows = [];
            const parents = categories.filter((c) => !c.parentId);
            parents.forEach((p) => {
                rows.push({ ...p, level: 0 });
                const children = categories.filter((c) => c.parentId === p.id);
                children.forEach((c) => rows.push({ ...c, level: 1 }));
            });
        }

        if (rows.length === 0)
            return html`<p style="color: #666; font-style: italic; padding: 1rem;">${i18n.t('common.no_data')}</p>`;

        return html`
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th style="width: ${showBudget ? '50%' : '75%'}">${i18n.t('settings.category_name')}</th>
                            ${showBudget ? html`<th style="width: 25%">${i18n.t('settings.monthly_budget')}</th>` : ''}
                            <th style="width: 25%">${i18n.t('common.actions')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map(
                            (cat: any) => html`
                                <tr>
                                    <td>
                                        <div
                                            style="display: flex; align-items: center; padding-left: ${cat.level ? cat.level * 2 : 0}rem;"
                                        >
                                            <span
                                                class="category-icon"
                                                style="color: ${cat.color}; background: ${cat.color}20;"
                                            >
                                                ${cat.icon}
                                            </span>
                                            <span style="font-weight: ${cat.level === 0 ? '600' : '400'}">
                                                ${cat.name}
                                            </span>
                                        </div>
                                    </td>
                                    ${showBudget
                                        ? html` <td>
                                              ${cat.budget
                                                  ? html`${symbol}${cat.budget}`
                                                  : html`<span style="color: #ccc">-</span>`}
                                          </td>`
                                        : ''}
                                    <td>
                                        <div class="actions">
                                            <button @click="${() => this.startEdit(cat)}">${i18n.t('common.edit')}</button>
                                            <button class="btn-danger" @click="${() => this.deleteCategory(cat.id)}">
                                                🗑
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            `,
                        )}
                    </tbody>
                </table>
            </div>
        `;
    }

    // ------------------------------------------------------------------
    // Mobile layout: a navigation list that drills into the sections
    // ------------------------------------------------------------------

    private currencyLabel(): string {
        const labels: Record<string, string> = {
            USD: 'USD ($)', EUR: 'EUR (€)', GBP: 'GBP (£)',
            JPY: 'JPY (¥)', CAD: 'CAD ($)', AUD: 'AUD ($)',
        };
        return labels[this.currency] || this.currency;
    }

    private themeLabel(): string {
        if (this.theme === 'light') return i18n.t('settings.theme_light');
        if (this.theme === 'dark') return i18n.t('settings.theme_dark');
        return i18n.t('settings.theme_auto');
    }

    private lastSyncLabel(): string {
        const dates = this.accounts
            .map(a => a.lastSyncedAt)
            .filter(Boolean)
            .map(d => new Date(d).getTime());
        if (dates.length === 0) return i18n.t('bank_sync.never_synced');
        const latest = new Date(Math.max(...dates));
        return i18n.t('bank_sync.last_synced').replace(
            '{date}',
            latest.toLocaleString(i18n.getLocale(), {
                day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
            }),
        );
    }

    private bankStatus(): { label: string; ok: boolean } | null {
        if (this.bankConnections.length === 0) return null;
        const expired = this.bankConnections.some((c: any) => c.status === 'EXPIRED');
        return expired
            ? { label: i18n.t('bank_sync.status_expired'), ok: false }
            : { label: i18n.t('bank_sync.status_active'), ok: true };
    }

    private settingsRow(opts: {
        glyph: string;
        label: string;
        value?: unknown;
        caption?: string;
        pill?: { label: string; ok: boolean };
        danger?: boolean;
        avatar?: string;
        onSelect: () => void;
    }) {
        return html`
            <button class="s-row ${opts.danger ? 'danger' : ''}" @click="${opts.onSelect}">
                ${opts.avatar
                    ? html`<span class="s-avatar">${opts.avatar}</span>`
                    : icon(opts.glyph, 22)}
                <span class="s-row-label">
                    ${opts.label}
                    ${opts.caption ? html`<div class="s-row-caption">${opts.caption}</div>` : nothing}
                </span>
                ${opts.pill
                    ? html`<span class="m-pill ${opts.pill.ok ? 'ok' : 'behind'}">${opts.pill.label}</span>`
                    : nothing}
                ${opts.value !== undefined ? html`<span class="s-row-value">${opts.value}</span>` : nothing}
                ${icon('chevron_right', 22)}
            </button>
        `;
    }

    /** Single-choice pickers for the three enum settings. */
    private renderEnumSheet() {
        const configs = {
            language: {
                title: i18n.t('settings.language'),
                options: [
                    { value: 'en', label: 'English' },
                    { value: 'es', label: 'Español' },
                ],
                current: i18n.getLocale(),
                apply: (value: string) => this.handleLanguageChange({ target: { value } } as any),
            },
            currency: {
                title: i18n.t('common.currency'),
                options: [
                    { value: 'USD', label: 'USD ($)' },
                    { value: 'EUR', label: 'EUR (€)' },
                    { value: 'GBP', label: 'GBP (£)' },
                    { value: 'JPY', label: 'JPY (¥)' },
                    { value: 'CAD', label: 'CAD ($)' },
                    { value: 'AUD', label: 'AUD ($)' },
                ],
                current: this.currency,
                apply: (value: string) => this.handleCurrencyChange({ target: { value } } as any),
            },
            theme: {
                title: i18n.t('settings.theme'),
                options: [
                    { value: 'auto', label: i18n.t('settings.theme_auto') },
                    { value: 'light', label: i18n.t('settings.theme_light') },
                    { value: 'dark', label: i18n.t('settings.theme_dark') },
                ],
                current: this.theme,
                apply: (value: string) => { this.theme = value; this.handleThemeChange(value); },
            },
        };

        const config = this.enumSheet ? configs[this.enumSheet] : null;

        return bottomSheet({
            open: config !== null,
            onDismiss: () => { this.enumSheet = null; },
            content: config
                ? html`
                    <div class="m-sheet-title">${config.title}</div>
                    <div>
                        ${config.options.map(option => html`
                            <button
                                class="m-row"
                                @click="${() => {
                                    this.enumSheet = null;
                                    if (option.value !== config.current) config.apply(option.value);
                                }}">
                                <span class="m-row-main">
                                    <span class="m-row-primary">${option.label}</span>
                                </span>
                                ${option.value === config.current ? icon('check', 20) : nothing}
                            </button>
                        `)}
                    </div>
                `
                : nothing,
        });
    }

    private renderConfirmSheet() {
        return bottomSheet({
            open: this.pendingConfirm !== null,
            onDismiss: () => this.settleConfirm(false),
            content: html`
                <div class="m-subtitle" style="white-space: pre-line">
                    ${this.pendingConfirm?.message ?? ''}
                </div>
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

    /** One sub-screen: the desktop section markup under a back app bar. */
    private renderMobileSubScreen(section: SettingsSection) {
        const screens: Record<SettingsSection, { title: string; body: unknown }> = {
            profile: { title: i18n.t('auth.settings.title'), body: this.renderProfileSection() },
            accounts: { title: i18n.t('accounts.title'), body: this.renderAccountsSection() },
            bankSync: { title: i18n.t('bank_sync.title'), body: this.renderBankSyncSection() },
            homeAssistant: { title: i18n.t('settings.home_assistant.title'), body: this.renderHomeAssistantSection() },
            costObjects: { title: i18n.t('cost_objects.title'), body: this.renderCostObjectsSection() },
            backup: { title: i18n.t('settings.backup_restore'), body: this.renderBackupSection() },
            danger: { title: i18n.t('mobile.danger_zone'), body: this.renderDangerSection() },
        };
        const screen = screens[section];

        return html`
            <div class="m-screen s-subscreen">
                ${appBar({
                    title: screen.title,
                    onBack: () => { this.mobileSection = null; },
                })}
                ${screen.body}
                ${this.renderModals()}
                ${this.renderConfirmSheet()}
                ${snackbar(this.snack)}
            </div>
        `;
    }

    private renderMobile() {
        if (this.mobileSection) return this.renderMobileSubScreen(this.mobileSection);

        const profileInitial = (this.currentProfile?.name || '?').charAt(0).toUpperCase();
        const pinLength = this.currentProfile?.pinLength;

        return html`
            <div class="m-screen">
                <div class="m-title-row">
                    <h1 class="m-title">${i18n.t('settings.title')}</h1>
                </div>

                <div class="s-group">
                    <div class="m-section-label s-group-label">${i18n.t('mobile.group_general')}</div>
                    ${this.settingsRow({
                        glyph: 'language',
                        label: i18n.t('settings.language'),
                        value: i18n.getLocale() === 'es' ? 'Español' : 'English',
                        onSelect: () => { this.enumSheet = 'language'; },
                    })}
                    ${this.settingsRow({
                        glyph: 'payments',
                        label: i18n.t('common.currency'),
                        value: this.currencyLabel(),
                        onSelect: () => { this.enumSheet = 'currency'; },
                    })}
                    ${this.settingsRow({
                        glyph: 'dark_mode',
                        label: i18n.t('settings.theme'),
                        value: this.themeLabel(),
                        onSelect: () => { this.enumSheet = 'theme'; },
                    })}
                    <a class="s-row" href="payees" style="text-decoration: none">
                        ${icon('storefront', 22)}
                        <span class="s-row-label">
                            ${i18n.t('payees.title')}
                            <div class="s-row-caption">${i18n.t('payees.settings_caption')}</div>
                        </span>
                        ${icon('chevron_right', 22)}
                    </a>
                </div>

                <div class="s-group">
                    <div class="m-section-label s-group-label">${i18n.t('mobile.group_data')}</div>
                    ${this.settingsRow({
                        glyph: 'account_balance',
                        label: i18n.t('accounts.title'),
                        value: this.accounts.length,
                        onSelect: () => { this.mobileSection = 'accounts'; },
                    })}
                    ${this.settingsRow({
                        glyph: 'sync',
                        label: i18n.t('bank_sync.sync_all'),
                        caption: this.lastSyncLabel(),
                        pill: this.bankStatus() ?? undefined,
                        onSelect: () => { this.mobileSection = 'bankSync'; },
                    })}
                    ${this.settingsRow({
                        glyph: 'home',
                        label: i18n.t('settings.home_assistant.title'),
                        caption: this.haLinked ? i18n.t('settings.home_assistant.linked_caption') : undefined,
                        value: this.apiTokens.length || undefined,
                        onSelect: () => { this.mobileSection = 'homeAssistant'; },
                    })}
                    ${this.settingsRow({
                        glyph: 'work',
                        label: i18n.t('cost_objects.title'),
                        value: this.costObjects.length,
                        onSelect: () => { this.mobileSection = 'costObjects'; },
                    })}
                    ${this.settingsRow({
                        glyph: 'backup',
                        label: i18n.t('settings.backup_restore'),
                        onSelect: () => { this.mobileSection = 'backup'; },
                    })}
                </div>

                <div class="s-group">
                    <div class="m-section-label s-group-label">${i18n.t('mobile.group_profile')}</div>
                    ${this.settingsRow({
                        glyph: 'person',
                        avatar: profileInitial,
                        label: this.currentProfile?.name || i18n.t('auth.settings.currentProfile'),
                        caption: pinLength ? i18n.t('mobile.pin_digits', { count: pinLength }) : undefined,
                        onSelect: () => { this.mobileSection = 'profile'; },
                    })}
                    <button class="s-row" @click="${this.handleLogout}">
                        ${icon('logout', 22)}
                        <span class="s-row-label">${i18n.t('mobile.log_out')}</span>
                    </button>
                    ${this.settingsRow({
                        glyph: 'warning',
                        label: i18n.t('mobile.danger_zone'),
                        danger: true,
                        onSelect: () => { this.mobileSection = 'danger'; },
                    })}
                </div>

                ${this.renderEnumSheet()}
                ${this.renderConfirmSheet()}
                ${snackbar(this.snack)}
            </div>
        `;
    }

    /** Dialogs shared by both layouts. */
    renderModals() {
        const countryNames = new Intl.DisplayNames([i18n.getLocale()], { type: 'region' });
        const countryOptions = BANK_COUNTRIES.map(([code, flag]) => ({ code, name: `${flag} ${countryNames.of(code)}` }));

        return html`
            <!-- Modals -->
            ${this.showChangePinModal
                ? html`
                      <div class="modal-overlay" @click="${() => (this.showChangePinModal = false)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3>${i18n.t('auth.settings.changePin')}</h3>
                              <div class="form-group">
                                  <label>${i18n.t('auth.settings.currentPin')}</label>
                                  <input
                                      type="password"
                                      inputmode="numeric"
                                      maxlength="6"
                                      .value="${this.changePinForm.oldPin}"
                                      @input="${(e: any) =>
                                          (this.changePinForm = { ...this.changePinForm, oldPin: e.target.value })}"
                                      placeholder="${i18n.t('auth.settings.currentPinPlaceholder')}"
                                  />
                              </div>
                              <div class="form-group">
                                  <label>${i18n.t('auth.settings.newPinLabel')}</label>
                                  <input
                                      type="password"
                                      inputmode="numeric"
                                      maxlength="6"
                                      .value="${this.changePinForm.newPin}"
                                      @input="${(e: any) =>
                                          (this.changePinForm = { ...this.changePinForm, newPin: e.target.value })}"
                                      placeholder="${i18n.t('auth.settings.newPinPlaceholder')}"
                                  />
                              </div>
                              <div class="form-group">
                                  <label>${i18n.t('auth.settings.confirmNewPin')}</label>
                                  <input
                                      type="password"
                                      inputmode="numeric"
                                      maxlength="6"
                                      .value="${this.changePinForm.confirmPin}"
                                      @input="${(e: any) =>
                                          (this.changePinForm = {
                                              ...this.changePinForm,
                                              confirmPin: e.target.value,
                                          })}"
                                      placeholder="${i18n.t('auth.settings.confirmNewPinPlaceholder')}"
                                  />
                              </div>
                              <div class="modal-actions">
                                  <button
                                      class="btn-secondary"
                                      @click="${() => {
                                          this.showChangePinModal = false;
                                          this.changePinForm = { oldPin: '', newPin: '', confirmPin: '' };
                                      }}"
                                  >
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-primary" @click="${this.handleChangePin}">
                                      ${i18n.t('common.save')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
            ${this.showCreateProfileModal
                ? html`
                      <div class="modal-overlay" @click="${() => (this.showCreateProfileModal = false)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3>${i18n.t('auth.settings.createProfile')}</h3>
                              <div class="form-group">
                                  <label>${i18n.t('auth.settings.profileName')}</label>
                                  <input
                                      type="text"
                                      .value="${this.createProfileForm.name}"
                                      @input="${(e: any) =>
                                          (this.createProfileForm = { ...this.createProfileForm, name: e.target.value })}"
                                      placeholder="${i18n.t('auth.settings.profileNamePlaceholder')}"
                                  />
                              </div>
                              <div class="form-group">
                                  <label>${i18n.t('auth.settings.pinLabel')}</label>
                                  <input
                                      type="password"
                                      inputmode="numeric"
                                      maxlength="6"
                                      .value="${this.createProfileForm.pin}"
                                      @input="${(e: any) =>
                                          (this.createProfileForm = { ...this.createProfileForm, pin: e.target.value })}"
                                      placeholder="${i18n.t('auth.settings.pinPlaceholder')}"
                                  />
                              </div>
                              <div class="form-group">
                                  <label>${i18n.t('auth.settings.confirmPin')}</label>
                                  <input
                                      type="password"
                                      inputmode="numeric"
                                      maxlength="6"
                                      .value="${this.createProfileForm.confirmPin}"
                                      @input="${(e: any) =>
                                          (this.createProfileForm = {
                                              ...this.createProfileForm,
                                              confirmPin: e.target.value,
                                          })}"
                                      placeholder="${i18n.t('auth.settings.confirmPinPlaceholder')}"
                                  />
                              </div>
                              <div class="modal-actions">
                                  <button
                                      class="btn-secondary"
                                      @click="${() => {
                                          this.showCreateProfileModal = false;
                                          this.createProfileForm = { name: '', pin: '', confirmPin: '' };
                                      }}"
                                  >
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-primary" @click="${this.handleCreateProfile}">
                                      ${i18n.t('common.save')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
            ${this.showDeleteProfileModal
                ? html`
                      <div class="modal-overlay" @click="${() => (this.showDeleteProfileModal = false)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3 style="color: var(--md-sys-color-error);">
                                  ⚠️ ${i18n.t('settings.delete_profile_confirm')}
                              </h3>
                              <p style="margin-bottom: 16px; color: var(--md-sys-color-on-surface);">
                                  ${i18n.t('settings.delete_profile_modal_warning')} "<strong
                                      >${this.currentProfile?.name}</strong
                                  >" ${i18n.t('settings.delete_profile_modal_suffix')}
                              </p>
                              <div class="form-group">
                                  <label>${i18n.t('settings.enter_pin_to_confirm')}</label>
                                  <input
                                      type="password"
                                      inputmode="numeric"
                                      maxlength="6"
                                      .value="${this.deleteProfilePin}"
                                      @input="${(e: any) => (this.deleteProfilePin = e.target.value)}"
                                      placeholder="${i18n.t('settings.enter_pin')}"
                                  />
                              </div>
                              <div class="modal-actions">
                                  <button
                                      class="btn-secondary"
                                      @click="${() => {
                                          this.showDeleteProfileModal = false;
                                          this.deleteProfilePin = '';
                                      }}"
                                  >
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-danger" @click="${this.handleDeleteProfile}">
                                      ${i18n.t('settings.delete_profile_confirm')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
            ${this.showDeleteAllDataModal
                ? html`
                      <div class="modal-overlay" @click="${() => (this.showDeleteAllDataModal = false)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3 style="color: var(--md-sys-color-error);">
                                  🚨 ${i18n.t('settings.delete_all_modal_title')}
                              </h3>
                              <p style="margin-bottom: 16px; color: var(--md-sys-color-error); font-weight: bold;">
                                  ⚠️ ${i18n.t('settings.extreme_danger_zone')} ⚠️
                              </p>
                              <p style="margin-bottom: 16px; color: var(--md-sys-color-on-surface);">
                                  ${i18n.t('settings.delete_all_modal_intro')}<br />
                                  • ${i18n.t('settings.delete_all_modal_item_profiles')}<br />
                                  • ${i18n.t('settings.delete_all_modal_item_data')}<br />
                                  • ${i18n.t('settings.delete_all_modal_item_settings')}<br />
                                  <br />
                                  ${i18n.t('settings.delete_all_modal_outro')}
                              </p>
                              <div class="form-group">
                                  <label>${i18n.t('settings.type_delete_all_confirm')}</label>
                                  <input
                                      type="text"
                                      .value="${this.deleteAllDataConfirmText}"
                                      @input="${(e: any) => (this.deleteAllDataConfirmText = e.target.value)}"
                                      placeholder="${i18n.t('settings.type_delete_all_placeholder')}"
                                  />
                              </div>
                              <div class="modal-actions">
                                  <button
                                      class="btn-secondary"
                                      @click="${() => {
                                          this.showDeleteAllDataModal = false;
                                          this.deleteAllDataConfirmText = '';
                                      }}"
                                  >
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-danger" @click="${this.handleDeleteAllData}">
                                      ${i18n.t('settings.delete_everything')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
            ${this.accountToDelete
                ? html`
                      <div class="modal-overlay" @click="${() => (this.accountToDelete = null)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3>${i18n.t('accounts.delete_account')}</h3>
                              <p>${i18n.t('accounts.delete_account_warning')}</p>
                              <div class="modal-actions">
                                  <button class="btn-secondary" @click="${() => (this.accountToDelete = null)}">
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-danger" @click="${this.confirmDeleteAccount}">
                                      ${i18n.t('common.delete')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
            ${this.costObjectToDelete
                ? html`
                      <div class="modal-overlay" @click="${() => (this.costObjectToDelete = null)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3>${i18n.t('settings.delete_cost_object')}</h3>
                              <p>${i18n.t('settings.delete_cost_object_warning')}</p>
                              <div class="modal-actions">
                                  <button class="btn-secondary" @click="${() => (this.costObjectToDelete = null)}">
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-danger" @click="${this.confirmDeleteCostObject}">
                                      ${i18n.t('common.delete')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
            ${this.categoryToDelete
                ? html`
                      <div class="modal-overlay" @click="${() => (this.categoryToDelete = null)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3>${i18n.t('settings.delete_category')}</h3>
                              <p>${i18n.t('settings.delete_category_warning')}</p>
                              <div class="modal-actions">
                                  <button class="btn-secondary" @click="${() => (this.categoryToDelete = null)}">
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button class="btn-danger" @click="${this.confirmDelete}">
                                      ${i18n.t('common.delete')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}

            <!-- Connect Bank Modal -->
            ${this.showConnectBankModal
                ? html`
                      <div class="modal-overlay" @click="${() => (this.showConnectBankModal = false)}">
                          <div class="modal" @click="${(e: Event) => e.stopPropagation()}">
                              <h3>🏛️ ${i18n.t('bank_sync.connect_bank_btn')}</h3>
                              <p>${i18n.t('bank_sync.description')}</p>

                              <div class="form-group">
                                  <label>${i18n.t('bank_sync.select_country')}</label>
                                  <select
                                      .value="${this.bankCountry}"
                                      @change="${(e: any) => this.loadBanksForCountry(e.target.value)}"
                                  >
                                      ${countryOptions.map(
                                          (c) => html`<option value="${c.code}">${c.name}</option>`,
                                      )}
                                  </select>
                              </div>

                              <div class="form-group">
                                  <label>${i18n.t('bank_sync.select_bank')}</label>
                                  ${this.loadingBanks
                                      ? html`<p style="font-size: 0.85rem; color: var(--md-sys-color-primary);">
                                            ⏳ ${i18n.t('bank_sync.loading_banks')}
                                        </p>`
                                      : html`
                                            <input
                                                type="text"
                                                style="margin-bottom: 8px;"
                                                placeholder="${i18n.t('bank_sync.search_bank_placeholder')}"
                                                .value="${this.bankSearchQuery}"
                                                @input="${(e: any) => (this.bankSearchQuery = e.target.value)}"
                                            />
                                            <select
                                                .value="${this.selectedBankName}"
                                                @change="${(e: any) => (this.selectedBankName = e.target.value)}"
                                            >
                                                ${this.availableBanks
                                                    .filter(
                                                        (b: any) =>
                                                            !this.bankSearchQuery ||
                                                            b.name
                                                                .toLowerCase()
                                                                .includes(this.bankSearchQuery.toLowerCase()),
                                                    )
                                                    .map(
                                                        (b: any) => html`<option value="${b.name}">
                                                            ${b.name} ${b.country ? `(${b.country})` : ''}
                                                        </option>`,
                                                    )}
                                            </select>
                                        `}
                              </div>

                              ${this.bankConnecting
                                  ? html`<p style="font-size: 0.85rem; color: var(--md-sys-color-primary); text-align: center; margin: 12px 0;">
                                        🔄 ${i18n.t('bank_sync.connecting_redirect')}
                                    </p>`
                                  : ''}

                              ${this.bankAuthUrl
                                  ? html`
                                        <div
                                            style="margin: 16px 0; padding: 16px; background: var(--md-sys-color-surface-container-high); border: 1px solid var(--md-sys-color-primary); border-radius: 8px; text-align: center;"
                                        >
                                            <p
                                                style="margin: 0 0 12px 0; font-size: 0.85rem; color: var(--md-sys-color-on-surface-variant);"
                                            >
                                                ℹ️ ${i18n.t('bank_sync.open_new_window_hint')}
                                            </p>
                                            <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
                                                <a
                                                    href="${this.bankAuthUrl}"
                                                    target="_top"
                                                    class="btn-primary"
                                                    style="display: inline-block; text-decoration: none; padding: 8px 16px; font-weight: 500;"
                                                >
                                                    ↗️ ${i18n.t('bank_sync.open_in_new_window')}
                                                </a>
                                                <a
                                                    href="${this.bankAuthUrl}"
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    class="btn-secondary"
                                                    style="display: inline-block; text-decoration: none; padding: 8px 16px; font-weight: 500;"
                                                >
                                                    ↗️ ${i18n.t('bank_sync.open_new_tab')}
                                                </a>
                                            </div>
                                        </div>
                                    `
                                  : ''}

                              <div class="modal-actions">
                                  <button
                                      class="btn-secondary"
                                      @click="${() => (this.showConnectBankModal = false)}"
                                  >
                                      ${i18n.t('common.cancel')}
                                  </button>
                                  <button
                                      class="btn-primary"
                                      @click="${this.connectBank}"
                                      ?disabled="${this.bankConnecting || this.loadingBanks || !this.selectedBankName}"
                                  >
                                      ${this.bankConnecting
                                          ? `⏳ ${i18n.t('bank_sync.connecting')}`
                                          : i18n.t('bank_sync.start_auth_btn')}
                                  </button>
                              </div>
                          </div>
                      </div>
                  `
                : ''}
        `;
    }

    renderProfileSection() {
        return html`
            <!-- Profile Settings -->
            <div class="section-title">👤 ${i18n.t('auth.settings.title')}</div>
            <div class="settings-group">
                ${this.currentProfile
                    ? html`
                          <div class="form-group">
                              <label>${i18n.t('auth.settings.currentProfile')}</label>
                              <div
                                  style="
                display: flex;
                align-items: center;
                padding: 12px 16px;
                background: var(--md-sys-color-primary-container);
                color: var(--md-sys-color-on-primary-container);
                border-radius: 8px;
                font-weight: 500;
              "
                              >
                                  👤 ${this.currentProfile.name}
                              </div>
                          </div>
                      `
                    : ''}

                <div class="form-group" style="margin-top: 16px;">
                    <label>${i18n.t('auth.settings.profileActions')}</label>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                        <button class="btn-primary" @click="${() => (this.showChangePinModal = true)}">
                            🔒 ${i18n.t('auth.settings.changePin')}
                        </button>
                        <button @click="${() => (this.showCreateProfileModal = true)}">
                            ➕ ${i18n.t('auth.settings.createProfile')}
                        </button>
                        <button class="btn-danger" @click="${this.handleLogout}">
                            🚪 ${i18n.t('auth.settings.logout')}
                        </button>
                    </div>
                </div>

                ${this.profiles.length > 1
                    ? html`
                          <div class="form-group" style="margin-top: 24px;">
                              <label>${i18n.t('auth.settings.allProfiles')} (${this.profiles.length})</label>
                              <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;">
                                  ${this.profiles.map(
                                      (p) => html`
                                          <div
                                              style="
                      padding: 8px 12px;
                      background: ${p.name === this.currentProfile?.name
                                                  ? 'var(--md-sys-color-primary-container)'
                                                  : 'var(--md-sys-color-surface-container-high)'};
                      color: ${p.name === this.currentProfile?.name
                                                  ? 'var(--md-sys-color-on-primary-container)'
                                                  : 'var(--md-sys-color-on-surface)'};
                      border-radius: 16px;
                      font-size: 0.875rem;
                    "
                                          >
                                              ${p.name === this.currentProfile?.name ? '✓ ' : ''}${p.name}
                                          </div>
                                      `,
                                  )}
                              </div>
                              <p
                                  style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); margin-top: 8px;"
                              >
                                  ${i18n.t('auth.settings.switchProfileHint')}
                              </p>
                          </div>
                      `
                    : ''}
            </div>
        `;
    }

    renderAccountsSection() {
        return html`
            <!-- Accounts Management -->
            <div class="section-title">🏦 ${i18n.t('accounts.title')}</div>
            <div class="settings-group">
                ${this.accounts.length === 0
                    ? html` <p style="color: var(--md-sys-color-on-surface-variant);">${i18n.t('accounts.no_accounts')}</p> `
                    : html`
                          <div class="table-container">
                              <table>
                                  <thead>
                                      <tr>
                                          <th>${i18n.t('accounts.account_name')}</th>
                                          <th>${i18n.t('accounts.account_type')}</th>
                                          <th>${i18n.t('accounts.initial_balance')}</th>
                                          <th>${i18n.t('common.actions')}</th>
                                      </tr>
                                  </thead>
                                  <tbody>
                                      ${this.accounts.map(
                                          (acc) => html`
                                              <tr>
                                                  <td>
                                                      <div style="font-weight: 500;">${acc.name}</div>
                                                      ${acc.bankAccountUid
                                                          ? html`
                                                                <div
                                                                    style="font-size: 0.75rem; color: var(--md-sys-color-primary); margin-top: 2px;"
                                                                >
                                                                    🔗 ${i18n.t('bank_sync.synced_with_bank')}
                                                                    ${acc.lastSyncedAt
                                                                        ? `(${i18n.t('bank_sync.last_synced', { date: new Date(acc.lastSyncedAt).toLocaleDateString() })})`
                                                                        : ''}
                                                                </div>
                                                            `
                                                          : ''}
                                                  </td>
                                                  <td>
                                                      <span
                                                          style="
                            padding: 4px 8px;
                            border-radius: 12px;
                            font-size: 0.75rem;
                            white-space: nowrap;
                            background: ${acc.type === 'CREDIT'
                                                              ? 'var(--md-sys-color-tertiary-container)'
                                                              : 'var(--md-sys-color-secondary-container)'};
                            color: ${acc.type === 'CREDIT'
                                                              ? 'var(--md-sys-color-on-tertiary-container)'
                                                              : 'var(--md-sys-color-on-secondary-container)'};
                          "
                                                      >
                                                          ${accountIcon(acc)} ${i18n.t(acc.isWallet
                                                              ? 'cash.account_type'
                                                              : acc.type === 'CREDIT' ? 'accounts.credit' : 'accounts.debit')}
                                                      </span>
                                                  </td>
                                                  <td>
                                                      ${acc.isWallet ? '—' : `${currencySymbol(this.currency)}${Number(
                                                          acc.initialBalance,
                                                      ).toFixed(2)}`}
                                                  </td>
                                                  <td>
                                                      ${acc.isWallet
                                                          ? html`<a href="${this.cashLink(acc)}">${i18n.t('cash.open')}</a>`
                                                          : html`<div class="actions">
                                                          <button @click="${() => this.startEditAccount(acc)}">
                                                              ${i18n.t('common.edit')}
                                                          </button>
                                                          <button
                                                              class="btn-danger"
                                                              @click="${() => (this.accountToDelete = acc.id)}"
                                                          >
                                                              🗑
                                                          </button>
                                                      </div>`}
                                                  </td>
                                              </tr>
                                          `,
                                      )}
                                  </tbody>
                              </table>
                          </div>
                      `}
                ${!this.showAccountForm
                    ? html`
                          <button
                              class="btn-primary"
                              style="margin-top: 16px;"
                              @click="${() => (this.showAccountForm = true)}"
                          >
                              + ${i18n.t('accounts.new_account')}
                          </button>
                          ${this.renderCashLink()}
                      `
                    : html`
                          <div
                              style="margin-top: 16px; padding: 16px; background: var(--md-sys-color-surface-container-high); border-radius: 8px;"
                          >
                              <h4 style="margin-top: 0;">
                                  ${this.editAccountId
                                      ? i18n.t('accounts.edit_account')
                                      : i18n.t('accounts.new_account')}
                              </h4>
                              <div class="form-group">
                                  <label>${i18n.t('accounts.account_name')}</label>
                                  <input
                                      type="text"
                                      .value="${this.accountForm.name}"
                                      @input="${(e: any) =>
                                          (this.accountForm = { ...this.accountForm, name: e.target.value })}"
                                      placeholder="${i18n.t('accounts.name_placeholder')}"
                                  />
                              </div>
                              <div class="form-group">
                                  <label>${i18n.t('accounts.account_type')}</label>
                                  <select
                                      .value="${this.accountForm.type}"
                                      @change="${(e: any) =>
                                          (this.accountForm = { ...this.accountForm, type: e.target.value })}"
                                  >
                                      <option value="DEBIT">🏦 ${i18n.t('accounts.debit_option')}</option>
                                      <option value="CREDIT">💳 ${i18n.t('accounts.credit_option')}</option>
                                  </select>
                              </div>
                              <div class="form-group">
                                  <label
                                      >${this.accountForm.type === 'CREDIT'
                                          ? i18n.t('accounts.starting_balance_owed')
                                          : i18n.t('accounts.initial_balance')}</label
                                  >
                                  <input
                                      type="number"
                                      step="0.01"
                                      .value="${this.accountForm.initialBalance}"
                                      @input="${(e: any) =>
                                          (this.accountForm = {
                                              ...this.accountForm,
                                              initialBalance: parseFloat(e.target.value) || 0,
                                          })}"
                                  />
                                  ${this.accountForm.type === 'CREDIT'
                                      ? html`
                                            <p
                                                style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); margin-top: 4px;"
                                            >
                                                ${i18n.t('accounts.balance_owed_hint')}
                                            </p>
                                        `
                                      : ''}
                              </div>
                              <div style="display: flex; gap: 8px;">
                                  <button class="btn-primary" @click="${this.saveAccount}">
                                      ${i18n.t('common.save')}
                                  </button>
                                  <button class="btn-secondary" @click="${this.resetAccountForm}">
                                      ${i18n.t('common.cancel')}
                                  </button>
                              </div>
                          </div>
                      `}
            </div>
        `;
    }

    renderBankSyncSection() {
        return html`
            <!-- Bank Synchronization (Enable Banking) -->
            <div class="section-title">🔄 ${i18n.t('bank_sync.title')}</div>
            <div class="settings-group">
                <p style="color: var(--md-sys-color-on-surface-variant); margin-bottom: 16px; font-size: 0.875rem;">
                    ${i18n.t('bank_sync.description')}
                </p>

                <!-- Status & Action Bar -->
                <div
                    style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; padding: 12px 16px; background: var(--md-sys-color-surface-container); border-radius: 8px;"
                >
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <span style="font-weight: 500; font-size: 0.9rem;">${i18n.t('bank_sync.api_status')}:</span>
                        <span
                            class="status-pill"
                            style="
                background: ${this.bankSyncSettings.hasAppId && this.bankSyncSettings.hasKey
                                ? 'rgba(16, 185, 129, 0.2)'
                                : 'rgba(245, 158, 11, 0.2)'};
                color: ${this.bankSyncSettings.hasAppId && this.bankSyncSettings.hasKey
                                ? 'rgb(16, 185, 129)'
                                : 'rgb(245, 158, 11)'};
              "
                        >
                            ${this.bankSyncSettings.hasAppId && this.bankSyncSettings.hasKey
                                ? '✓ ' + i18n.t('bank_sync.configured')
                                : '⚠️ ' + i18n.t('bank_sync.not_configured')}
                        </span>
                    </div>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                        <button
                            class="btn-secondary"
                            @click="${() => (this.showBankCredentialsForm = !this.showBankCredentialsForm)}"
                        >
                            ⚙️ ${i18n.t('bank_sync.credentials_title')}
                        </button>
                        <button
                            class="btn-primary"
                            @click="${this.openConnectBankModal}"
                            ?disabled="${!this.bankSyncSettings.hasAppId || !this.bankSyncSettings.hasKey}"
                        >
                            ${i18n.t('bank_sync.connect_bank_btn')}
                        </button>
                        <button
                            class="btn-secondary"
                            @click="${this.promptManualCode}"
                            ?disabled="${!this.bankSyncSettings.hasAppId || !this.bankSyncSettings.hasKey}"
                            title="${i18n.t('bank_sync.paste_callback_hint')}"
                        >
                            ${i18n.t('bank_sync.paste_callback_btn')}
                        </button>
                        ${this.bankConnections.length > 0
                            ? html`
                                  <button
                                      class="btn-primary"
                                      @click="${() => this.syncBankNow()}"
                                      ?disabled="${this.bankSyncLoading}"
                                  >
                                      ${this.bankSyncLoading ? '⏳ ' + i18n.t('bank_sync.syncing') : '🔄 ' + i18n.t('bank_sync.sync_all')}
                                  </button>
                                  <a class="btn-secondary" style="text-decoration: none" href="bank-check">⚖️ ${i18n.t('bank_check.title')}</a>
                              `
                            : ''}
                    </div>
                </div>

                <!-- Daily Automated Sync Option -->
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--md-sys-color-surface-container); border-radius: 8px; margin-bottom: 12px;">
                    <div>
                        <div style="font-weight: 500; font-size: 0.9rem;">
                            🕒 ${i18n.t('bank_sync.auto_sync_label')}
                        </div>
                        <div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);">
                            ${i18n.t('bank_sync.auto_sync_desc')}
                        </div>
                    </div>
                    <label style="position: relative; display: inline-block; width: 44px; height: 24px; margin-left: 16px; flex-shrink: 0; cursor: pointer;">
                        <input
                            type="checkbox"
                            .checked="${this.bankSyncSettings.autoSyncEnabled !== false}"
                            @change="${this.toggleAutoSync}"
                            style="opacity: 0; width: 0; height: 0; position: absolute;"
                        />
                        <span style="position: absolute; top: 0; left: 0; right: 0; bottom: 0; background-color: ${this.bankSyncSettings.autoSyncEnabled !== false ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-variant)'}; transition: .3s; border-radius: 24px; border: 1px solid var(--md-sys-color-outline-variant);">
                            <span style="position: absolute; height: 16px; width: 16px; left: ${this.bankSyncSettings.autoSyncEnabled !== false ? '22px' : '3px'}; bottom: 3px; background-color: var(--md-sys-color-surface); transition: .3s; border-radius: 50%;"></span>
                        </span>
                    </label>
                </div>

                <!-- Initial Lookback Option -->
                <div style="display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--md-sys-color-surface-container); border-radius: 8px; margin-bottom: 20px; flex-wrap: wrap; gap: 12px;">
                    <div style="flex: 1; min-width: 240px;">
                        <div style="font-weight: 500; font-size: 0.9rem;">
                            📅 ${i18n.t('bank_sync.initial_lookback_label')}
                        </div>
                        <div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);">
                            ${i18n.t('bank_sync.initial_lookback_desc')}
                        </div>
                    </div>
                    <select
                        style="width: auto; min-width: 220px; flex-shrink: 0;"
                        .value="${String(this.initialLookbackDays)}"
                        @change="${(e: any) => this.updateInitialLookback(parseInt(e.target.value, 10))}"
                    >
                        <option value="30">${i18n.t('bank_sync.lookback_30')}</option>
                        <option value="90">${i18n.t('bank_sync.lookback_90')}</option>
                        <option value="180">${i18n.t('bank_sync.lookback_180')}</option>
                        <option value="365">${i18n.t('bank_sync.lookback_365')}</option>
                        <option value="730">${i18n.t('bank_sync.lookback_730')}</option>
                    </select>
                </div>

                <!-- API Credentials Config Form -->
                ${this.showBankCredentialsForm
                    ? html`
                          <div
                              style="margin-bottom: 24px; padding: 20px; background: var(--md-sys-color-surface-container-high); border-radius: 8px; border: 1px solid var(--md-sys-color-outline-variant);"
                          >
                              <h4 style="margin-top: 0; margin-bottom: 8px;">
                                  🔑 ${i18n.t('bank_sync.credentials_title')}
                              </h4>
                              <p
                                  style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant); margin-bottom: 16px;"
                              >
                                  ${i18n.t('bank_sync.credentials_desc')}
                              </p>

                              <div class="form-group">
                                  <label>${i18n.t('bank_sync.app_id_label')}</label>
                                  <input
                                      type="text"
                                      .value="${this.bankAppId}"
                                      @input="${(e: any) => (this.bankAppId = e.target.value)}"
                                      placeholder="${this.bankSyncSettings.hasAppId
                                          ? '••••••••••••••••••••••••••••••••'
                                          : i18n.t('bank_sync.app_id_placeholder')}"
                                  />
                              </div>

                              <div class="form-group">
                                  <label>${i18n.t('bank_sync.key_label')}</label>
                                  <textarea
                                      .value="${this.bankKey}"
                                      @input="${(e: any) => (this.bankKey = e.target.value)}"
                                      placeholder="${this.bankSyncSettings.hasKey
                                          ? `••••• ${i18n.t('bank_sync.key_saved')} •••••`
                                          : i18n.t('bank_sync.key_placeholder')}"
                                  ></textarea>
                                  <div style="margin-top: 6px;">
                                      <label
                                          style="font-size: 0.8rem; color: var(--md-sys-color-primary); cursor: pointer;"
                                      >
                                          📂 ${i18n.t('bank_sync.key_upload')}
                                          <input
                                              type="file"
                                              accept=".pem,.key,.txt"
                                              style="display: none;"
                                              @change="${this.handleKeyFileUpload}"
                                          />
                                      </label>
                                  </div>
                              </div>

                              <div class="form-group">
                                  <label>${i18n.t('bank_sync.redirect_url_label')}</label>
                                  <input
                                      type="text"
                                      .value="${this.bankRedirectUrl}"
                                      @input="${(e: any) => (this.bankRedirectUrl = e.target.value)}"
                                      placeholder="${i18n.t('bank_sync.redirect_url_placeholder')}"
                                  />
                                  <p
                                      style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); margin-top: 4px;"
                                  >
                                      ${i18n.t('bank_sync.redirect_url_hint')}
                                  </p>
                              </div>

                              <div style="display: flex; gap: 8px; margin-top: 16px;">
                                  <button class="btn-primary" @click="${this.saveBankCredentials}">
                                      ${i18n.t('bank_sync.save_credentials')}
                                  </button>
                                  <button
                                      class="btn-secondary"
                                      @click="${() => (this.showBankCredentialsForm = false)}"
                                  >
                                      ${i18n.t('common.cancel')}
                                  </button>
                              </div>
                          </div>
                      `
                    : ''}

                <!-- Active Connected Banks List -->
                ${this.bankConnections.length === 0
                    ? html`
                          <div
                              style="text-align: center; padding: 32px 16px; background: var(--md-sys-color-surface-container); border-radius: 8px;"
                          >
                              <div style="font-size: 2.5rem; margin-bottom: 8px;">🏦</div>
                              <p style="color: var(--md-sys-color-on-surface-variant); margin: 0; font-size: 0.9rem;">
                                  ${i18n.t('bank_sync.no_connections')}
                              </p>
                          </div>
                      `
                    : html`
                          <div style="display: flex; flex-direction: column; gap: 16px;">
                              ${this.bankConnections.map((conn) => {
                                  const expiresAt = conn.validUntil ? new Date(conn.validUntil) : null;
                                  const now = new Date();
                                  const daysLeft = expiresAt
                                      ? Math.ceil((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
                                      : 0;
                                  const isExpired = expiresAt && expiresAt < now;
                                  const isExpiringSoon = daysLeft > 0 && daysLeft <= 14;

                                  const accountsData = Array.isArray(conn.accounts) ? conn.accounts : [];

                                  return html`
                                      <div class="bank-card">
                                          <div class="bank-header">
                                              <div class="bank-title">
                                                  ${conn.logoUrl
                                                      ? html`<img
                                                            class="bank-logo"
                                                            src="${conn.logoUrl}"
                                                            alt=""
                                                            referrerpolicy="no-referrer"
                                                            loading="lazy"
                                                            @error="${(e: Event) => {
                                                                (e.target as HTMLElement).replaceWith('🏛️');
                                                            }}"
                                                        />`
                                                      : html`<span>🏛️</span>`}
                                                  <span>${conn.aspspName}</span>
                                                  <span
                                                      style="font-size: 0.8rem; font-weight: normal; color: var(--md-sys-color-on-surface-variant);"
                                                      >(${conn.aspspCountry})</span
                                                  >
                                              </div>
                                              <div style="display: flex; align-items: center; gap: 8px;">
                                                  ${isExpired
                                                      ? html`<span class="status-badge status-expired"
                                                            >⚠️ ${i18n.t('bank_sync.status_expired')}</span
                                                        >`
                                                      : isExpiringSoon
                                                        ? html`<span class="status-badge status-expiring"
                                                              >⏳ ${i18n.t('bank_sync.status_expiring_soon')}
                                                              (${daysLeft}d)</span
                                                          >`
                                                        : html`<span class="status-badge status-active"
                                                              >✓ ${i18n.t('bank_sync.status_active')}
                                                              (${daysLeft > 0 ? `${daysLeft}d` : ''})</span
                                                          >`}
                                              </div>
                                          </div>

                                          <!-- Accounts detected under this bank connection -->
                                          <div
                                              style="margin-top: 12px; padding: 12px; background: var(--md-sys-color-surface-container); border-radius: 8px;"
                                          >
                                              <div
                                                  style="font-weight: 500; font-size: 0.85rem; margin-bottom: 8px; color: var(--md-sys-color-on-surface-variant);"
                                              >
                                                  💳 ${i18n.t('bank_sync.discovered_accounts')}
                                              </div>

                                              ${accountsData.length === 0
                                                  ? html`<p
                                                        style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant); margin: 0;"
                                                    >
                                                        ${i18n.t('bank_sync.no_bank_accounts')}
                                                    </p>`
                                                  : html`
                                                        <div style="display: flex; flex-direction: column; gap: 8px;">
                                                            ${accountsData.map((bankAcc: any) => {
                                                                const uid =
                                                                    typeof bankAcc === 'string'
                                                                        ? bankAcc
                                                                        : String(bankAcc?.uid || bankAcc?.account_id?.iban || bankAcc?.iban || '');
                                                                const displayName =
                                                                    typeof bankAcc === 'object' && bankAcc
                                                                        ? (bankAcc.account_id?.iban || bankAcc.iban || bankAcc.name || uid)
                                                                        : String(bankAcc);
                                                                const kind = this.bankAccountKind(bankAcc);
                                                                const subInfo = [
                                                                    typeof bankAcc === 'object' && bankAcc?.name && (bankAcc.account_id?.iban || bankAcc.iban)
                                                                        ? bankAcc.name
                                                                        : '',
                                                                    kind,
                                                                    typeof bankAcc === 'object' && bankAcc?.currency ? bankAcc.currency : '',
                                                                ].filter(Boolean).join(' · ');
                                                                const linkedAccount = this.accounts.find(
                                                                    (a) => a.bankAccountUid === uid,
                                                                );

                                                                return html`
                                                                    <div
                                                                        style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding: 8px 12px; background: var(--md-sys-color-surface); border-radius: 6px;"
                                                                    >
                                                                        <div>
                                                                            <div
                                                                                style="font-weight: 500; font-size: 0.9rem;"
                                                                            >
                                                                                ${displayName}
                                                                            </div>
                                                                            ${subInfo
                                                                                ? html`<div style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);">${subInfo}</div>`
                                                                                : ''}
                                                                            <div
                                                                                style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);"
                                                                            >
                                                                                ${linkedAccount
                                                                                    ? html`✓ ${i18n.t('bank_sync.linked_to')}:
                                                                                          <strong
                                                                                              >${linkedAccount.name}</strong
                                                                                          >`
                                                                                    : html`<span style="color: #f59e0b;"
                                                                                          >${i18n.t('bank_sync.not_linked')}</span
                                                                                      >`}
                                                                            </div>
                                                                        </div>

                                                                        <div
                                                                            style="display: flex; align-items: center; gap: 8px;"
                                                                        >
                                                                            ${linkedAccount
                                                                                ? html`
                                                                                      <button
                                                                                          class="btn-secondary"
                                                                                          style="height: 32px; padding: 0 12px; font-size: 0.8rem;"
                                                                                          @click="${() =>
                                                                                              this.handleUnlinkAccount(
                                                                                                  linkedAccount.id,
                                                                                              )}"
                                                                                      >
                                                                                          ${i18n.t(
                                                                                              'bank_sync.unlink_btn',
                                                                                          )}
                                                                                      </button>
                                                                                  `
                                                                                : html`
                                                                                      <select
                                                                                          style="height: 32px; padding: 0 8px; font-size: 0.8rem; width: 160px;"
                                                                                          @change="${(e: any) => {
                                                                                              const accId =
                                                                                                  e.target.value;
                                                                                              if (accId === '__new__') {
                                                                                                  this.handleCreateLinkedAccount(conn.id, uid);
                                                                                              } else if (accId) {
                                                                                                  this.handleLinkAccount(
                                                                                                      accId,
                                                                                                      uid,
                                                                                                      conn.id,
                                                                                                      bankAcc,
                                                                                                  );
                                                                                              }
                                                                                          }}"
                                                                                      >
                                                                                          <option value="">
                                                                                              ${i18n.t(
                                                                                                  'bank_sync.select_account_placeholder',
                                                                                              )}
                                                                                          </option>
                                                                                          <option value="__new__">
                                                                                              ${i18n.t('bank_sync.create_account_option', {
                                                                                                  name: this.suggestedAccountName(bankAcc, conn.aspspName),
                                                                                              })}
                                                                                          </option>
                                                                                          ${this.accounts.filter((a) => !a.isWallet).map(
                                                                                              (a) =>
                                                                                                  html`<option
                                                                                                      value="${a.id}"
                                                                                                  >
                                                                                                      ${a.name}
                                                                                                  </option>`,
                                                                                          )}
                                                                                      </select>
                                                                                  `}
                                                                        </div>
                                                                    </div>
                                                                `;
                                                            })}
                                                        </div>
                                                    `}
                                          </div>

                                          <!-- Connection Action Buttons -->
                                          <div
                                              style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px;"
                                          >
                                              <button
                                                  class="btn-secondary"
                                                  @click="${() => this.openConnectBankModal()}"
                                              >
                                                  🔄 ${i18n.t('bank_sync.reauthorize')}
                                              </button>
                                              <button
                                                  class="btn-danger"
                                                  @click="${() => this.disconnectBank(conn.id, conn.aspspName)}"
                                              >
                                                  🗑 ${i18n.t('bank_sync.disconnect')}
                                              </button>
                                          </div>
                                      </div>
                                  `;
                              })}
                          </div>
                      `}
            </div>
        `;
    }

    renderCostObjectsSection() {
        return html`
            <!-- Cost Objects Settings -->
            <div class="section-title">💼 ${i18n.t('settings.cost_objects')}</div>
            <div class="settings-group">
                <p style="color: var(--md-sys-color-on-surface-variant); margin-bottom: 16px; font-size: 0.875rem;">
                    ${i18n.t('settings.cost_objects_intro')}
                </p>
                ${this.costObjects.length === 0 && !this.showCostObjectForm
                    ? html`
                          <p style="color: var(--md-sys-color-on-surface-variant); font-style: italic;">
                              ${i18n.t('settings.no_cost_objects')}
                          </p>
                      `
                    : html`
                          ${this.costObjects.length > 0
                              ? html`
                                    <div class="table-container">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th style="width: 75%">${i18n.t('settings.cost_object_name')}</th>
                                                    <th style="width: 25%">${i18n.t('common.actions')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                ${this.costObjects.map(
                                                    (co) => html`
                                                        <tr>
                                                            <td>
                                                                <div style="display: flex; align-items: center;">
                                                                    <span
                                                                        class="category-icon"
                                                                        style="color: ${co.color}; background: ${co.color}20;"
                                                                    >
                                                                        ${co.icon}
                                                                    </span>
                                                                    <span>${co.name}</span>
                                                                </div>
                                                            </td>
                                                            <td>
                                                                <div class="actions">
                                                                    <button
                                                                        @click="${() => this.startEditCostObject(co)}"
                                                                    >
                                                                        ${i18n.t('common.edit')}
                                                                    </button>
                                                                    <button
                                                                        class="btn-danger"
                                                                        @click="${() => (this.costObjectToDelete = co.id)}"
                                                                    >
                                                                        🗑
                                                                    </button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    `,
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                `
                              : ''}
                      `}
                ${!this.showCostObjectForm
                    ? html`
                          <button
                              class="btn-primary"
                              style="margin-top: 16px;"
                              @click="${() => (this.showCostObjectForm = true)}"
                          >
                              + ${i18n.t('settings.add_cost_object')}
                          </button>
                      `
                    : html`
                          <div
                              style="margin-top: 16px; padding: 16px; background: var(--md-sys-color-surface-container-high); border-radius: 8px;"
                          >
                              <h4 style="margin-top: 0;">
                                  ${this.editCostObjectId
                                      ? i18n.t('settings.edit_cost_object')
                                      : i18n.t('settings.add_cost_object')}
                              </h4>
                              <div class="form-group">
                                  <label>${i18n.t('settings.cost_object_name')}</label>
                                  <input
                                      type="text"
                                      .value="${this.costObjectForm.name}"
                                      @input="${(e: any) =>
                                          (this.costObjectForm = { ...this.costObjectForm, name: e.target.value })}"
                                      placeholder="${i18n.t('settings.cost_object_placeholder')}"
                                  />
                              </div>
                              <div class="form-group">
                                  <label>${i18n.t('settings.icon')}</label>
                                  <div style="position: relative;">
                                      <div style="display: flex; gap: 0.5rem; align-items: center;">
                                          <input
                                              type="text"
                                              placeholder="Emoji"
                                              style="width: 60px; text-align: center;"
                                              .value="${this.costObjectForm.icon}"
                                              @input="${(e: any) =>
                                                  (this.costObjectForm = {
                                                      ...this.costObjectForm,
                                                      icon: e.target.value,
                                                  })}"
                                          />
                                          <button
                                              @click="${() =>
                                                  (this.showCostObjectEmojiPicker = !this.showCostObjectEmojiPicker)}"
                                              title="${i18n.t('common.pick_emoji')}"
                                          >
                                              😀
                                          </button>
                                      </div>
                                      ${this.showCostObjectEmojiPicker
                                          ? html`
                                                <div
                                                    style="position: absolute; z-index: 2000; bottom: 100%; left: 0; margin-bottom: 8px;"
                                                >
                                                    <div
                                                        style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; z-index: 1000;"
                                                        @click="${() => (this.showCostObjectEmojiPicker = false)}"
                                                    ></div>
                                                    <emoji-picker
                                                        @emoji-click="${(e: any) => {
                                                            this.costObjectForm = {
                                                                ...this.costObjectForm,
                                                                icon: e.detail.unicode,
                                                            };
                                                            this.showCostObjectEmojiPicker = false;
                                                        }}"
                                                    ></emoji-picker>
                                                </div>
                                            `
                                          : ''}
                                  </div>
                              </div>
                              <div style="display: flex; gap: 8px; margin-top: 16px;">
                                  <button class="btn-primary" @click="${this.saveCostObject}">
                                      ${i18n.t('common.save')}
                                  </button>
                                  <button class="btn-secondary" @click="${this.resetCostObjectForm}">
                                      ${i18n.t('common.cancel')}
                                  </button>
                              </div>
                          </div>
                      `}
            </div>
        `;
    }

    renderBackupSection() {
        return html`
            <!-- Backup & Restore -->
            <div class="section-title">${i18n.t('settings.backup_restore')}</div>
            <div class="settings-group"><auto-backups></auto-backups></div>
            <div class="settings-group">
                <div class="form-group">
                    <label>${i18n.t('settings.create_backup')}</label>
                    <p
                        style="font-size: 0.875rem; color: var(--md-sys-color-on-surface-variant); margin-bottom: 1rem;"
                    >
                        ${i18n.t('settings.backup_description')}
                    </p>
                    <div class="form-group">
                        <label>${i18n.t('settings.encryption_key_optional')}</label>
                        <input
                            type="password"
                            placeholder="${i18n.t('settings.encryption_placeholder')}"
                            .value="${this.encryptionKey}"
                            @input="${(e: any) => (this.encryptionKey = e.target.value)}"
                        />
                        <p
                            style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); margin-top: 0.25rem;"
                        >
                            ${i18n.t('settings.leave_empty_no_encryption')}
                        </p>
                    </div>
                    <button class="btn-primary" @click="${this.createBackup}" ?disabled="${this.backupLoading}">
                        ${this.backupLoading ? '⏳ ' + i18n.t('common.loading') : '💾 ' + i18n.t('settings.create_backup')}
                    </button>
                </div>

                <div class="form-group" style="margin-top: 2rem;">
                    <label>${i18n.t('settings.restore_backup')}</label>
                    <p
                        style="font-size: 0.875rem; color: var(--md-sys-color-on-surface-variant); margin-bottom: 1rem;"
                    >
                        ${i18n.t('settings.restore_description')}
                    </p>
                    <div class="form-group">
                        <label>${i18n.t('settings.decryption_key')}</label>
                        <input
                            type="password"
                            placeholder="${i18n.t('settings.decryption_placeholder')}"
                            .value="${this.decryptionKey}"
                            @input="${(e: any) => (this.decryptionKey = e.target.value)}"
                        />
                    </div>
                    <input
                        type="file"
                        accept=".tar.enc,.tar"
                        @change="${this.restoreBackup}"
                        ?disabled="${this.restoreLoading}"
                        style="margin-bottom: 0.5rem;"
                    />
                    ${this.restoreLoading
                        ? html`<p style="color: var(--md-sys-color-primary);">⏳ ${i18n.t('common.loading')}</p>`
                        : ''}
                </div>
            </div>
        `;
    }

    renderDangerSection() {
        return html`
            <!-- Danger Zone -->
            <div class="section-title">⚠️ ${i18n.t('settings.danger_zone')}</div>
            <div class="settings-group">
                <div style="display: flex; flex-direction: column; gap: 12px;">
                    <div>
                        <button class="btn-danger" @click="${() => this.deleteProfileData()}">
                            ${i18n.t('settings.delete_profile_data')}
                        </button>
                        <p
                            style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant); margin-top: 0.5rem;"
                        >
                            ${i18n.t('settings.delete_profile_data_desc')}
                        </p>
                    </div>

                    <div>
                        <button class="btn-danger" @click="${() => (this.showDeleteProfileModal = true)}">
                            ${i18n.t('settings.delete_this_profile')}
                        </button>
                        <p
                            style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant); margin-top: 0.5rem;"
                        >
                            ${i18n.t('settings.delete_this_profile_desc')}
                        </p>
                    </div>

                    <div>
                        <button class="btn-danger" @click="${() => (this.showDeleteAllDataModal = true)}">
                            ${i18n.t('settings.delete_all_profiles_data')}
                        </button>
                        <p
                            style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant); margin-top: 0.5rem;"
                        >
                            ⚠️ ${i18n.t('settings.delete_all_profiles_data_desc')}
                        </p>
                    </div>
                </div>
        `;
    }
    // ------------------------------------------------------------------
    // Desktop layout (> 600px)
    // ------------------------------------------------------------------

    /**
     * Section navigation has to exist at every width: the index is dropped only
     * when the pane cannot hold 260px of it plus 460px of content, and the
     * content header grows a chip row in its place.
     */
    private get showIndex() {
        return contentWidth(this.viewportWidth) - 460 >= 260;
    }

    /** Width the content pane actually gets, which drives its table columns. */
    private get contentPaneWidth() {
        return contentWidth(this.viewportWidth) - (this.showIndex ? 276 : 0);
    }

    private get symbol() {
        return currencySymbol(this.currency);
    }

    private money(value: number, decimals = 2): string {
        return `${this.symbol}${Math.abs(value).toLocaleString(i18n.getLocale(), {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        })}`;
    }

    private get desktopSections(): { id: DesktopSection; title: string; blurb: string }[] {
        return [
            { id: 'general', title: i18n.t('settings.general'), blurb: i18n.t('desktop.blurb_general') },
            { id: 'accounts', title: i18n.t('accounts.title'), blurb: i18n.t('desktop.blurb_accounts') },
            { id: 'bankSync', title: i18n.t('desktop.bank_sync'), blurb: i18n.t('desktop.blurb_bank_sync') },
            { id: 'homeAssistant', title: i18n.t('settings.home_assistant.title'), blurb: i18n.t('desktop.blurb_home_assistant') },
            { id: 'costObjects', title: i18n.t('desktop.cost_objects'), blurb: i18n.t('desktop.blurb_cost_objects') },
            { id: 'backup', title: i18n.t('settings.backup_restore'), blurb: i18n.t('desktop.blurb_backup') },
            { id: 'profile', title: i18n.t('desktop.profile'), blurb: i18n.t('desktop.blurb_profile') },
            { id: 'danger', title: i18n.t('mobile.danger_zone'), blurb: i18n.t('desktop.blurb_danger') },
        ];
    }

    /** Loads what a section needs the first time it is opened. */
    private async selectSection(section: DesktopSection) {
        this.desktopSection = section;
        this.openAccountId = null;

        if (section === 'accounts' && Object.keys(this.accountBalances).length === 0) {
            await this.loadAccountBalances();
        }

        if (section === 'costObjects' && this.monthTransactions.length === 0) {
            const now = new Date();
            const transactions = await api
                .get('/transactions', {
                    filterMode: 'month',
                    month: now.getMonth() + 1,
                    year: now.getFullYear(),
                })
                .catch(() => []);
            this.monthTransactions = Array.isArray(transactions) ? [...transactions] : [];
        }
    }

    /** Current balance per account, for the desktop Accounts pane. */
    private async loadAccountBalances() {
        const entries = await Promise.all(this.accounts.map(async account => {
            const data = await api
                .get('/transactions/balance', { accountId: account.id })
                .catch(() => null);
            return [account.id, Number(data?.balance ?? 0)] as const;
        }));
        this.accountBalances = Object.fromEntries(entries);
    }

    private renderDesktop() {
        const section = this.desktopSections.find(s => s.id === this.desktopSection)
            ?? this.desktopSections[0];
        const showIndex = this.showIndex;

        return html`
            <div class="d-screen">
                <div class="d-header">
                    <h1>${i18n.t('settings.title')}</h1>
                    <div class="d-spacer"></div>

                    <div class="ds-profile-chip">
                        <span class="ds-avatar">
                            ${(this.currentProfile?.name || '?').charAt(0).toUpperCase()}
                        </span>
                        <span style="min-width: 0">
                            <span class="ds-profile-name">
                                ${this.currentProfile?.name || i18n.t('auth.settings.currentProfile')}
                            </span>
                            ${this.currentProfile?.pinLength ? html`
                                <span class="ds-profile-meta">
                                    ${i18n.t('mobile.pin_digits', { count: this.currentProfile.pinLength })}
                                </span>
                            ` : nothing}
                        </span>
                    </div>

                    <button class="d-btn-outlined tall" @click="${this.handleLogout}">
                        ${icon('logout', 18)}
                        <span>${i18n.t('mobile.log_out')}</span>
                    </button>
                </div>

                <div
                    class="d-content"
                    style="grid-template-columns: ${showIndex ? '260px minmax(0, 1fr)' : 'minmax(0, 1fr)'}">
                    ${showIndex ? this.renderIndexPane() : nothing}
                    ${this.renderContentPane(section, !showIndex)}
                </div>

                ${this.renderModals()}
            </div>
        `;
    }

    private renderIndexPane() {
        const bankStatus = this.bankStatus();

        return html`
            <div class="ds-index">
                <div class="ds-group">
                    <div class="ds-group-label">${i18n.t('mobile.group_general')}</div>
                    ${this.indexRow({
                        id: 'general',
                        glyph: 'tune',
                        label: i18n.t('desktop.preferences'),
                        value: `${i18n.getLocale() === 'es' ? 'Español' : 'English'} · ${this.shortThemeLabel()}`,
                    })}
                </div>

                <div class="ds-group">
                    <div class="ds-group-label">${i18n.t('mobile.group_data')}</div>
                    ${this.indexRow({
                        id: 'accounts',
                        glyph: 'account_balance',
                        label: i18n.t('accounts.title'),
                        value: this.accounts.length,
                    })}
                    ${this.indexRow({
                        id: 'bankSync',
                        glyph: 'sync',
                        label: i18n.t('desktop.bank_sync'),
                        caption: this.lastSyncLabel(),
                        pill: this.bankConnections.length > 0
                            ? {
                                label: i18n.t('desktop.linked_count', { count: this.bankConnections.length }),
                                ok: bankStatus?.ok ?? true,
                              }
                            : undefined,
                    })}
                    ${this.indexRow({
                        id: 'homeAssistant',
                        glyph: 'home',
                        label: i18n.t('settings.home_assistant.title'),
                        caption: this.haLinked ? i18n.t('settings.home_assistant.linked_caption') : undefined,
                        value: this.apiTokens.length || undefined,
                    })}
                    ${this.indexRow({
                        id: 'costObjects',
                        glyph: 'work',
                        label: i18n.t('desktop.cost_objects'),
                        value: this.costObjects.length,
                    })}
                    ${this.indexRow({
                        id: 'backup',
                        glyph: 'backup',
                        label: i18n.t('settings.backup_restore'),
                    })}
                </div>

                <div class="ds-group">
                    <div class="ds-group-label">${i18n.t('mobile.group_profile')}</div>
                    ${this.indexRow({
                        id: 'profile',
                        glyph: 'person',
                        label: this.currentProfile?.name || i18n.t('auth.settings.currentProfile'),
                        caption: this.currentProfile?.pinLength
                            ? i18n.t('mobile.pin_digits', { count: this.currentProfile.pinLength })
                            : undefined,
                    })}
                    ${this.indexRow({
                        id: 'danger',
                        glyph: 'warning',
                        label: i18n.t('mobile.danger_zone'),
                        danger: true,
                    })}
                </div>
            </div>
        `;
    }

    private indexRow(opts: {
        id: DesktopSection;
        glyph: string;
        label: string;
        value?: unknown;
        caption?: string;
        pill?: { label: string; ok: boolean };
        danger?: boolean;
    }) {
        const selected = this.desktopSection === opts.id;
        return html`
            <button
                class="ds-item ${selected ? 'selected' : ''} ${opts.danger ? 'danger' : ''}"
                @click="${() => this.selectSection(opts.id)}">
                ${icon(opts.glyph, 20)}
                <span style="flex: 1; min-width: 0">
                    <span class="ds-item-label ${selected ? 'selected' : ''}">${opts.label}</span>
                    ${opts.caption ? html`<span class="ds-item-caption">${opts.caption}</span>` : nothing}
                </span>
                ${opts.pill
                    ? html`<span class="d-tag ${opts.pill.ok ? 'positive' : 'warning'}" style="height: 22px; border-radius: 11px; font-size: 11px">${opts.pill.label}</span>`
                    : nothing}
                ${opts.value !== undefined ? html`<span class="ds-item-value">${opts.value}</span>` : nothing}
            </button>
        `;
    }

    /** The seven sections as a scrolling chip row, when the index is dropped. */
    private renderSectionChips() {
        return html`
            <div class="ds-chip-row">
                ${this.desktopSections.map(section => html`
                    <button
                        class="ds-chip ${this.desktopSection === section.id ? 'selected' : ''} ${section.id === 'danger' ? 'danger' : ''}"
                        @click="${() => this.selectSection(section.id)}">
                        ${section.title}
                    </button>
                `)}
            </div>
        `;
    }

    private renderContentPane(
        section: { id: DesktopSection; title: string; blurb: string },
        withChips: boolean,
    ) {
        const primary = this.sectionPrimaryAction(section.id);

        return html`
            <div class="d-panel">
                <div class="ds-pane-head">
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-section-title">${section.title}</div>
                        <div class="ds-section-blurb">${section.blurb}</div>
                    </div>
                    ${primary ?? nothing}
                </div>
                ${withChips ? this.renderSectionChips() : nothing}

                <div class="ds-pane-body">
                    ${this.renderSectionBody(section.id)}
                </div>
            </div>
        `;
    }

    private sectionPrimaryAction(section: DesktopSection) {
        switch (section) {
            case 'accounts':
                return html`
                    <button class="d-btn" @click="${this.startNewAccount}">
                        ${icon('add', 20)}
                        <span>${i18n.t('desktop.add_account')}</span>
                    </button>
                `;
            case 'bankSync':
                return html`
                    <button
                        class="d-btn"
                        ?disabled="${!this.bankSyncSettings.hasAppId || !this.bankSyncSettings.hasKey}"
                        title="${!this.bankSyncSettings.hasAppId || !this.bankSyncSettings.hasKey
                            ? i18n.t('bank_sync.not_configured')
                            : ''}"
                        @click="${this.openConnectBankModal}">
                        ${icon('add', 20)}
                        <span>${i18n.t('desktop.connect_a_bank')}</span>
                    </button>
                `;
            case 'costObjects':
                return html`
                    <button class="d-btn" @click="${this.startNewCostObject}">
                        ${icon('add', 20)}
                        <span>${i18n.t('settings.add_cost_object')}</span>
                    </button>
                `;
            default:
                return null;
        }
    }

    private renderSectionBody(section: DesktopSection) {
        switch (section) {
            case 'general': return this.renderDesktopGeneral();
            case 'accounts': return this.renderDesktopAccounts();
            case 'bankSync': return this.renderDesktopBankSync();
            case 'homeAssistant': return this.renderHomeAssistantSection();
            case 'costObjects': return this.renderDesktopCostObjects();
            case 'backup': return this.renderDesktopBackup();
            case 'profile': return this.renderDesktopProfile();
            case 'danger': return this.renderDesktopDanger();
        }
    }

    // ---- General ----

    private renderDesktopGeneral() {
        return html`
            <div class="ds-rows">
                <div class="ds-row">
                    ${icon('language', 22)}
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('settings.language')}</div>
                        <div class="ds-row-caption">${i18n.t('desktop.language_caption')}</div>
                    </div>
                    ${segmented(
                        [{ value: 'en', label: 'English' }, { value: 'es', label: 'Español' }],
                        i18n.getLocale(),
                        value => this.handleLanguageChange({ target: { value } } as any),
                        true,
                    )}
                </div>

                <div class="ds-row">
                    ${icon('payments', 22)}
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('common.currency')}</div>
                        <div class="ds-row-caption">${i18n.t('desktop.currency_caption')}</div>
                    </div>
                    <!-- Six options is past what a segmented control can carry -->
                    <select
                        class="d-input"
                        style="width: 160px"
                        .value="${this.currency}"
                        @change="${this.handleCurrencyChange}">
                        ${['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD'].map(code => html`
                            <option value="${code}" ?selected="${code === this.currency}">
                                ${this.currencyLabelFor(code)}
                            </option>
                        `)}
                    </select>
                </div>

                <div class="ds-row">
                    ${icon('dark_mode', 22)}
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('settings.theme')}</div>
                        <div class="ds-row-caption">${i18n.t('desktop.theme_caption')}</div>
                    </div>
                    ${segmented(
                        [
                            { value: 'auto', label: i18n.t('settings.theme_auto') },
                            { value: 'light', label: i18n.t('settings.theme_light') },
                            { value: 'dark', label: i18n.t('settings.theme_dark') },
                        ],
                        this.theme,
                        value => { this.theme = value; this.handleThemeChange(value); },
                        true,
                    )}
                </div>

                <div class="ds-row">
                    ${icon('storefront', 22)}
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('payees.title')}</div>
                        <div class="ds-row-caption">${i18n.t('payees.settings_caption')}</div>
                    </div>
                    <a class="d-btn-outlined" style="text-decoration: none" href="payees">${i18n.t('payees.settings_open')}</a>
                </div>
            </div>
        `;
    }

    /** "Auto" rather than "Auto (System)", which does not fit the index row. */
    private shortThemeLabel(): string {
        if (this.theme === 'light') return i18n.t('settings.theme_light');
        if (this.theme === 'dark') return i18n.t('settings.theme_dark');
        return i18n.t('desktop.theme_auto_short');
    }

    private currencyLabelFor(code: string): string {
        const labels: Record<string, string> = {
            USD: 'USD ($)', EUR: 'EUR (€)', GBP: 'GBP (£)',
            JPY: 'JPY (¥)', CAD: 'CAD ($)', AUD: 'AUD ($)',
        };
        return labels[code] ?? code;
    }

    // ---- Accounts ----

    /**
     * The name column keeps a pixel floor deliberately: with minmax(0, 1fr) the
     * fixed columns win the shrink and the account name collapses to nothing.
     * Below 700px the opening-balance column leaves the DOM entirely.
     */
    private get accountColumns() {
        return this.contentPaneWidth >= 700
            ? 'minmax(160px, 1fr) minmax(0, 110px) minmax(0, 130px) minmax(0, 130px) 60px'
            : 'minmax(140px, 1fr) minmax(0, 100px) minmax(0, 120px) 56px';
    }

    private get showOpeningBalance() {
        return this.contentPaneWidth >= 700;
    }

    private accountGlyph(account: any): string {
        if (account.isWallet) return 'account_balance_wallet';
        if (account.type === 'CREDIT') return 'credit_card';
        if (/saving/i.test(account.name)) return 'savings';
        if (/cash|wallet/i.test(account.name)) return 'wallet';
        return 'account_balance';
    }

    /** True while the desktop "new account" form is open. */
    private get addingAccount() {
        return this.showAccountForm && !this.editAccountId;
    }

    private startNewAccount() {
        this.openAccountId = null;
        this.resetAccountForm();
        this.showAccountForm = true;
        this.revealDesktopForm('.ds-new-account');
    }

    /** Scrolls a just-opened desktop form into view and focuses its first field. */
    private async revealDesktopForm(selector: string) {
        await this.updateComplete;
        const form = this.renderRoot.querySelector<HTMLElement>(selector);
        form?.scrollIntoView?.({ block: 'nearest' });
        form?.querySelector<HTMLInputElement>('input')?.focus();
    }

    private renderDesktopAccounts() {
        const newAccount = this.addingAccount ? this.renderNewAccount() : nothing;

        if (this.accounts.length === 0) {
            return this.addingAccount
                ? newAccount
                : html`<div class="d-empty-row">${i18n.t('accounts.no_accounts')}</div>`;
        }

        return html`
            ${newAccount}
            <div class="ds-table-head" style="grid-template-columns: ${this.accountColumns}">
                <div>${i18n.t('accounts.account_name')}</div>
                <div>${i18n.t('settings.type')}</div>
                ${this.showOpeningBalance
                    ? html`<div class="right">${i18n.t('desktop.opening_balance')}</div>`
                    : nothing}
                <div class="right">${i18n.t('desktop.current_balance')}</div>
                <div></div>
            </div>

            ${this.accounts.map(account => this.renderAccountRow(account))}
            ${this.renderCashLink()}
        `;
    }

    private cashLink = (account: any) => `cash?${new URLSearchParams({ wallet: account.id })}`;

    /** The way to a first wallet; with one, its row leads there. */
    private renderCashLink() {
        if (this.accounts.some(a => a.isWallet)) return nothing;
        return html`<p style="margin: 16px 0 0"><a href="cash?setup" style="color: var(--md-sys-color-primary); font-weight: 500">${i18n.t('cash.intro_title')}</a></p>`;
    }

    /** What is in a wallet follows from its cash, so there is nothing to change here. */
    private renderWalletRow(account: any) {
        const balance = this.accountBalances[account.id];
        return html`
            <a class="ds-account-row" style="grid-template-columns: ${this.accountColumns}; color: inherit; text-decoration: none" href="${this.cashLink(account)}">
                <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
                    ${icon(this.accountGlyph(account), 20)}
                    <div style="min-width: 0">
                        <div class="ds-account-name">${account.name}</div>
                        <div class="ds-account-meta">${i18n.t('cash.account_note')}</div>
                    </div>
                </div>
                <div><span class="d-tag square">${i18n.t('cash.account_type')}</span></div>
                ${this.showOpeningBalance ? html`<div class="ds-opening">—</div>` : nothing}
                <div class="ds-current">${balance === undefined ? '—' : this.money(balance)}</div>
                <div class="ds-actions"><span class="d-row-chevron">${icon('chevron_right', 20)}</span></div>
            </a>
        `;
    }

    private renderAccountRow(account: any) {
        if (account.isWallet) return this.renderWalletRow(account);
        const open = this.openAccountId === account.id;
        const balance = this.accountBalances[account.id];
        const credit = account.type === 'CREDIT';

        return html`
            <div>
                <div
                    class="ds-account-row"
                    style="grid-template-columns: ${this.accountColumns}"
                    role="button"
                    tabindex="0"
                    @click="${() => this.toggleAccountRow(account)}">
                    <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
                        ${icon(this.accountGlyph(account), 20)}
                        <div style="min-width: 0">
                            <div class="ds-account-name">${account.name}</div>
                            ${account.bankAccountUid ? html`
                                <div class="ds-account-meta">
                                    ${i18n.t('desktop.linked_to_sync')}
                                </div>
                            ` : nothing}
                        </div>
                    </div>

                    <div>
                        <span class="d-tag square ${credit ? 'tertiary' : ''}">
                            ${credit ? i18n.t('desktop.credit') : i18n.t('desktop.debit')}
                        </span>
                    </div>

                    ${this.showOpeningBalance ? html`
                        <div class="ds-opening">${this.money(Number(account.initialBalance) || 0)}</div>
                    ` : nothing}

                    <div class="ds-current ${balance !== undefined && balance < 0 ? 'negative' : ''}">
                        ${balance === undefined
                            ? '—'
                            : `${balance < 0 ? '−' : ''}${this.money(balance)}`}
                    </div>

                    <div class="ds-actions">
                        <button
                            class="d-icon-btn inline"
                            title="${i18n.t('common.edit')}"
                            @click="${(e: Event) => { e.stopPropagation(); this.toggleAccountRow(account); }}">
                            ${icon('edit', 18)}
                        </button>
                        <span class="d-row-chevron">${icon(open ? 'expand_less' : 'expand_more', 20)}</span>
                    </div>
                </div>

                ${open ? this.renderAccountExpand(account) : nothing}
            </div>
        `;
    }

    private toggleAccountRow(account: any) {
        if (this.openAccountId === account.id) {
            this.openAccountId = null;
            this.resetAccountForm();
            return;
        }
        this.startEditAccount(account);
        this.showAccountForm = false;
        this.openAccountId = account.id;
    }

    /** Name, type and opening balance, shared by the edit and new-account forms. */
    private renderAccountFields() {
        const form = this.accountForm;

        return html`
            <div class="d-fields">
                ${formField(i18n.t('accounts.account_name'), html`
                    <input
                        class="d-input"
                        type="text"
                        .value="${form.name}"
                        @input="${(e: any) => { this.accountForm = { ...this.accountForm, name: e.target.value }; }}" />
                `)}

                ${formField(i18n.t('settings.type'), html`
                    ${segmented(
                        [
                            { value: 'DEBIT' as const, label: i18n.t('desktop.debit') },
                            { value: 'CREDIT' as const, label: i18n.t('desktop.credit') },
                        ],
                        form.type,
                        value => { this.accountForm = { ...this.accountForm, type: value }; },
                        true,
                    )}
                `)}

                ${formField(i18n.t('desktop.opening_balance'), html`
                    <input
                        class="d-input amount"
                        type="number"
                        step="0.01"
                        .value="${form.initialBalance}"
                        @input="${(e: any) => {
                            this.accountForm = { ...this.accountForm, initialBalance: parseFloat(e.target.value) || 0 };
                        }}" />
                `)}
            </div>
        `;
    }

    private renderNewAccount() {
        const credit = this.accountForm.type === 'CREDIT';

        return html`
            <div class="d-expand ds-new-account">
                <div class="ds-block-title" style="margin-bottom: 12px">${i18n.t('accounts.new_account')}</div>
                ${this.renderAccountFields()}

                <div class="d-actions">
                    <button class="d-btn small plain" @click="${() => this.saveAccount()}">
                        ${i18n.t('common.save')}
                    </button>
                    <button class="d-btn-text" @click="${() => this.resetAccountForm()}">
                        ${i18n.t('common.cancel')}
                    </button>
                </div>

                ${credit ? footnote('info', i18n.t('desktop.note_credit_account')) : nothing}
            </div>
        `;
    }

    private renderAccountExpand(account: any) {
        const credit = this.accountForm.type === 'CREDIT';

        return html`
            <div class="d-expand" @click="${(e: Event) => e.stopPropagation()}">
                ${this.renderAccountFields()}

                <div class="d-actions">
                    <button
                        class="d-btn small plain"
                        @click="${async () => { if (await this.saveAccount()) this.openAccountId = null; }}">
                        ${i18n.t('common.save')}
                    </button>
                    <button class="d-btn-text" @click="${() => this.toggleAccountRow(account)}">
                        ${i18n.t('common.cancel')}
                    </button>

                    <div class="d-spacer"></div>

                    <button
                        class="d-btn-text destructive"
                        @click="${() => { this.accountToDelete = account.id; }}">
                        ${icon('delete', 18)}
                        <span>${i18n.t('desktop.delete_account')}</span>
                    </button>
                </div>

                ${footnote('info', credit
                    ? i18n.t('desktop.note_credit_account')
                    : i18n.t('desktop.note_opening_balance'))}
            </div>
        `;
    }

    // ---- Bank sync ----

    private renderDesktopBankSync() {
        const configured = this.bankSyncSettings.hasAppId && this.bankSyncSettings.hasKey;

        return html`
            <div style="display: flex; flex-direction: column; gap: 16px">
                <div class="ds-credential ${configured ? '' : 'pending'}">
                    ${icon(configured ? 'verified_user' : 'gpp_maybe', 22)}
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('bank_sync.credentials_title')}</div>
                        <div class="ds-row-caption ds-truncate">
                            ${configured
                                ? this.bankSyncSettings.redirectUrl || this.bankRedirectUrl
                                : i18n.t('bank_sync.credentials_desc')}
                        </div>
                    </div>
                    <button
                        class="d-btn-outlined"
                        @click="${() => { this.showBankCredentialsForm = !this.showBankCredentialsForm; }}">
                        ${configured ? i18n.t('desktop.replace') : i18n.t('bank_sync.save_credentials')}
                    </button>
                </div>

                ${this.showBankCredentialsForm ? this.renderBankCredentialsForm() : nothing}

                <div class="ds-row plain">
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('desktop.sync_automatically')}</div>
                        <div class="ds-row-caption">${i18n.t('bank_sync.auto_sync_desc')}</div>
                    </div>
                    <button
                        class="d-switch"
                        role="switch"
                        aria-checked="${this.bankSyncSettings.autoSyncEnabled !== false}"
                        @click="${() => this.toggleAutoSync({
                            target: { checked: this.bankSyncSettings.autoSyncEnabled === false },
                        } as any)}"></button>
                </div>

                <div class="ds-row plain">
                    <div style="flex: 1; min-width: 0">
                        <div class="ds-row-label">${i18n.t('desktop.history_on_connect')}</div>
                        <div class="ds-row-caption">${i18n.t('bank_sync.initial_lookback_desc')}</div>
                    </div>
                    ${segmented(
                        [
                            { value: 30, label: '30d' },
                            { value: 90, label: '90d' },
                            { value: 180, label: '180d' },
                            { value: 365, label: i18n.t('bank_sync.lookback_1y_short') },
                            { value: 730, label: i18n.t('bank_sync.lookback_2y_short') },
                        ],
                        this.initialLookbackDays,
                        value => this.updateInitialLookback(value),
                        true,
                    )}
                </div>

                <div>
                    <div class="ds-block-title">${i18n.t('bank_sync.connections_title')}</div>
                    ${this.bankConnections.length === 0
                        ? html`<div class="ds-row-caption" style="padding: 8px 0">${i18n.t('bank_sync.no_connections')}</div>`
                        : this.bankConnections.map(conn => this.renderBankConnection(conn))}
                </div>

                ${configured || this.bankConnections.length > 0 ? html`
                    <div style="display: flex; gap: 12px; flex-wrap: wrap">
                        ${this.bankConnections.length > 0 ? html`
                            <button
                                class="d-btn-outlined"
                                ?disabled="${this.bankSyncLoading}"
                                @click="${() => this.syncBankNow()}">
                                ${icon('sync', 16)}
                                <span>${this.bankSyncLoading ? i18n.t('bank_sync.syncing') : i18n.t('bank_sync.sync_all')}</span>
                            </button>
                            <a class="d-btn-outlined" style="text-decoration: none" href="bank-check">
                                ${icon('balance', 16)}
                                <span>${i18n.t('bank_check.title')}</span>
                            </a>
                        ` : nothing}
                        <button
                            class="d-btn-outlined"
                            ?disabled="${!configured}"
                            title="${configured ? '' : i18n.t('bank_sync.not_configured')}"
                            @click="${this.openConnectBankModal}">
                            ${icon('add', 16)}
                            <span>${i18n.t('desktop.connect_a_bank')}</span>
                        </button>
                        <button class="d-btn-outlined" @click="${this.promptManualCode}">
                            ${i18n.t('bank_sync.paste_callback_btn')}
                        </button>
                    </div>
                ` : nothing}
            </div>
        `;
    }

    private renderBankCredentialsForm() {
        return html`
            <div class="ds-card">
                <div class="ds-block-title">${i18n.t('bank_sync.credentials_title')}</div>
                <div class="ds-row-caption" style="margin-bottom: 12px">
                    ${i18n.t('bank_sync.credentials_desc')}
                </div>

                <div class="d-fields" style="grid-template-columns: minmax(0, 1fr)">
                    ${formField(i18n.t('bank_sync.app_id_label'), html`
                        <input
                            class="d-input"
                            type="text"
                            .value="${this.bankAppId}"
                            placeholder="${this.bankSyncSettings.hasAppId
                                ? '••••••••••••••••'
                                : i18n.t('bank_sync.app_id_placeholder')}"
                            @input="${(e: any) => { this.bankAppId = e.target.value; }}" />
                    `)}

                    ${formField(i18n.t('bank_sync.key_label'), html`
                        <textarea
                            class="d-input ds-textarea"
                            .value="${this.bankKey}"
                            placeholder="${this.bankSyncSettings.hasKey
                                ? '•••••'
                                : i18n.t('bank_sync.key_placeholder')}"
                            @input="${(e: any) => { this.bankKey = e.target.value; }}"></textarea>
                    `)}

                    ${formField(i18n.t('bank_sync.redirect_url_label'), html`
                        <input
                            class="d-input"
                            type="text"
                            .value="${this.bankRedirectUrl}"
                            placeholder="${i18n.t('bank_sync.redirect_url_placeholder')}"
                            @input="${(e: any) => { this.bankRedirectUrl = e.target.value; }}" />
                    `)}
                </div>

                <label class="d-btn-text" style="padding: 0; margin-top: 10px; cursor: pointer">
                    ${icon('upload_file', 18)}
                    <span>${i18n.t('bank_sync.key_upload')}</span>
                    <input
                        type="file"
                        accept=".pem,.key,.txt"
                        style="display: none"
                        @change="${this.handleKeyFileUpload}" />
                </label>

                <div class="d-actions">
                    <button class="d-btn small plain" @click="${this.saveBankCredentials}">
                        ${i18n.t('bank_sync.save_credentials')}
                    </button>
                    <button
                        class="d-btn-text"
                        @click="${() => { this.showBankCredentialsForm = false; }}">
                        ${i18n.t('common.cancel')}
                    </button>
                </div>

                ${footnote('lock', i18n.t('bank_sync.redirect_url_hint'))}
            </div>
        `;
    }

    private renderBankConnection(conn: any) {
        const expiresAt = conn.validUntil ? new Date(conn.validUntil) : null;
        const daysLeft = expiresAt
            ? Math.ceil((expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : 0;
        const expired = expiresAt !== null && expiresAt.getTime() < Date.now();
        const expiring = daysLeft > 0 && daysLeft <= 14;
        const initials = String(conn.aspspName || '?').slice(0, 2).toUpperCase();
        const bankAccounts = Array.isArray(conn.accounts) ? conn.accounts : [];
        const linkedCount = bankAccounts.filter((bankAcc: any) => {
            const uid = typeof bankAcc === 'string'
                ? bankAcc
                : String(bankAcc?.uid || bankAcc?.account_id?.iban || bankAcc?.iban || '');
            return this.accounts.some(a => a.bankAccountUid === uid);
        }).length;

        return html`
            <div class="ds-connection">
                <div class="ds-connection-head">
                    <span class="ds-bank-tile ${conn.logoUrl ? 'has-logo' : ''}">
                        ${conn.logoUrl
                            ? html`<img
                                src="${conn.logoUrl}"
                                alt=""
                                referrerpolicy="no-referrer"
                                loading="lazy"
                                @error="${(e: Event) => {
                                    const tile = (e.target as HTMLElement).parentElement!;
                                    tile.classList.remove('has-logo');
                                    tile.textContent = initials;
                                }}" />`
                            : initials}
                    </span>
                    <div style="flex: 1; min-width: 0">
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                            <span class="ds-row-label">${conn.aspspName}</span>
                            <span class="d-tag ${expired ? 'warning' : expiring ? 'amber' : 'positive'}">
                                ${expired
                                    ? i18n.t('bank_sync.status_expired')
                                    : expiring
                                        ? i18n.t('bank_sync.status_expiring_soon')
                                        : i18n.t('bank_sync.status_active')}
                            </span>
                        </div>
                        <div class="ds-row-caption">
                            ${i18n.t('desktop.connection_meta', {
                                accounts: linkedCount,
                                sync: this.lastSyncLabel(),
                                days: daysLeft > 0 ? i18n.t('bank_sync.expires_in', { days: daysLeft }) : '—',
                            })}
                        </div>
                    </div>
                    ${expired || expiring
                        ? html`
                            <button class="d-btn tiny" @click="${() => this.openConnectBankModal()}">
                                ${icon('autorenew', 16)}
                                <span>${i18n.t('bank_sync.reauthorize')}</span>
                            </button>
                        `
                        : html`
                            <button class="d-btn-text" @click="${() => this.openConnectBankModal()}">
                                ${i18n.t('bank_sync.reauthorize')}
                            </button>
                        `}
                    ${expired
                        ? nothing
                        : html`
                            <button
                                class="d-btn-tonal tiny"
                                ?disabled="${this.bankSyncLoading}"
                                @click="${() => this.syncBankNow()}">
                                ${i18n.t('bank_sync.sync_now')}
                            </button>
                        `}
                    <button
                        class="d-icon-btn small destructive"
                        title="${i18n.t('bank_sync.disconnect')}"
                        @click="${() => this.disconnectBank(conn.id, conn.aspspName)}">
                        ${icon('link_off', 18)}
                    </button>
                </div>

                <div class="ds-linking">
                    <div class="d-micro">${i18n.t('bank_sync.discovered_accounts')}</div>
                    ${bankAccounts.length === 0
                        ? html`<div class="ds-row-caption">${i18n.t('bank_sync.never_synced')}</div>`
                        : bankAccounts.map((bankAcc: any) => {
                            const uid = typeof bankAcc === 'string'
                                ? bankAcc
                                : String(bankAcc?.uid || bankAcc?.account_id?.iban || bankAcc?.iban || '');
                            const label = typeof bankAcc === 'object' && bankAcc
                                ? (bankAcc.account_id?.iban || bankAcc.iban || bankAcc.name || uid)
                                : String(bankAcc);
                            const linked = this.accounts.find(a => a.bankAccountUid === uid);
                            const kind = this.bankAccountKind(bankAcc);

                            return html`
                                <div class="ds-linking-row">
                                    <span class="ds-linking-name">${label}</span>
                                    ${kind ? html`<span class="d-tag">${kind}</span>` : nothing}
                                    ${linked
                                        ? html`
                                            <span class="d-tag positive">${linked.name}</span>
                                            <button
                                                class="d-btn-text"
                                                @click="${() => this.handleUnlinkAccount(linked.id)}">
                                                ${i18n.t('bank_sync.unlink_btn')}
                                            </button>
                                        `
                                        : html`
                                            <select
                                                class="d-input"
                                                style="width: 180px; height: 32px"
                                                @change="${(e: any) => {
                                                    const accountId = e.target.value;
                                                    if (accountId === '__new__') this.handleCreateLinkedAccount(conn.id, uid);
                                                    else if (accountId) this.handleLinkAccount(accountId, uid, conn.id, bankAcc);
                                                }}">
                                                <option value="">
                                                    ${i18n.t('bank_sync.select_account_placeholder')}
                                                </option>
                                                <option value="__new__">
                                                    ${i18n.t('bank_sync.create_account_option', { name: this.suggestedAccountName(bankAcc, conn.aspspName) })}
                                                </option>
                                                ${this.accounts.filter(a => !a.isWallet).map(a => html`
                                                    <option value="${a.id}">${a.name}</option>
                                                `)}
                                            </select>
                                        `}
                                </div>
                            `;
                        })}
                </div>
            </div>
        `;
    }

    // ---- Cost objects ----

    private renderDesktopCostObjects() {
        // Credit-card spend per cost object this month, ranked, so the list
        // reads the same way the Reports funding panel does
        const spend = new Map<string, { total: number; count: number }>();
        this.monthTransactions.forEach(tx => {
            if (!tx.costObjectId) return;
            const amount = Number(tx.amount) || 0;
            if (amount >= 0) return;
            const entry = spend.get(tx.costObjectId) ?? { total: 0, count: 0 };
            entry.total += Math.abs(amount);
            entry.count += 1;
            spend.set(tx.costObjectId, entry);
        });

        const rows = this.costObjects
            .map(co => ({ co, ...(spend.get(co.id) ?? { total: 0, count: 0 }) }))
            .sort((a, b) => b.total - a.total);
        const max = rows.reduce((peak, row) => Math.max(peak, row.total), 0);

        const adding = this.showCostObjectForm && !this.editCostObjectId;

        if (rows.length === 0) {
            return adding
                ? this.renderCostObjectForm()
                : html`<div class="d-empty-row">${i18n.t('settings.no_cost_objects')}</div>`;
        }

        return html`
            ${adding ? this.renderCostObjectForm() : nothing}
            <div class="ds-rows">
                ${rows.map(row => html`
                    <div class="ds-row">
                        <span class="d-dot" style="background: ${row.co.color || CHART_PALETTE[0]}"></span>
                        <span class="d-emoji">${row.co.icon || ''}</span>
                        <div style="flex: 1; min-width: 0">
                            <div class="ds-row-label">${row.co.name}</div>
                            <div class="ds-row-caption">
                                ${i18n.t('mobile.transactions_count', { count: row.count })}
                            </div>
                        </div>
                        <div class="d-bar" style="width: 140px; flex: 0 0 140px">
                            <div
                                class="d-bar-fill"
                                style="width: ${max > 0 ? (row.total / max) * 100 : 0}%;
                                    background: ${row.co.color || CHART_PALETTE[0]}"></div>
                        </div>
                        <span class="ds-current">${this.money(row.total)}</span>
                        <button
                            class="d-icon-btn small"
                            title="${i18n.t('common.edit')}"
                            @click="${() => this.toggleEditCostObject(row.co)}">
                            ${icon('edit', 18)}
                        </button>
                        <button
                            class="d-icon-btn small destructive"
                            title="${i18n.t('common.delete')}"
                            @click="${() => { this.costObjectToDelete = row.co.id; }}">
                            ${icon('delete', 18)}
                        </button>
                    </div>
                    ${this.showCostObjectForm && this.editCostObjectId === row.co.id
                        ? this.renderCostObjectForm()
                        : nothing}
                `)}

                ${adding ? nothing : html`
                    <button class="d-add-row" @click="${this.startNewCostObject}">
                        ${icon('add', 20)}
                        <span>${i18n.t('settings.add_cost_object')}</span>
                    </button>
                `}
            </div>
        `;
    }

    private startNewCostObject() {
        this.resetCostObjectForm();
        this.showCostObjectForm = true;
        this.revealDesktopForm('.ds-cost-object-form');
    }

    private toggleEditCostObject(costObject: any) {
        if (this.showCostObjectForm && this.editCostObjectId === costObject.id) {
            this.resetCostObjectForm();
            return;
        }
        this.startEditCostObject(costObject);
    }

    /** Desktop form for a new cost object, or under the row being edited. */
    private renderCostObjectForm() {
        const form = this.costObjectForm;

        return html`
            <div class="d-expand ds-cost-object-form">
                <div class="ds-block-title" style="margin-bottom: 12px">
                    ${this.editCostObjectId
                        ? i18n.t('settings.edit_cost_object')
                        : i18n.t('settings.add_cost_object')}
                </div>

                <div class="d-fields">
                    ${formField(i18n.t('settings.cost_object_name'), html`
                        <input
                            class="d-input"
                            type="text"
                            placeholder="${i18n.t('settings.cost_object_placeholder')}"
                            .value="${form.name}"
                            @input="${(e: any) => {
                                this.costObjectForm = { ...this.costObjectForm, name: e.target.value };
                            }}" />
                    `)}

                    <!-- Not a formField: a <label> would hand the picker's clicks to the input -->
                    <div class="d-field">
                        <span class="d-field-label">${i18n.t('settings.icon')}</span>
                        <div style="position: relative; display: flex; gap: 8px; align-items: center">
                            <input
                                class="d-input"
                                type="text"
                                placeholder="Emoji"
                                style="width: 64px; text-align: center"
                                .value="${form.icon}"
                                @input="${(e: any) => {
                                    this.costObjectForm = { ...this.costObjectForm, icon: e.target.value };
                                }}" />
                            <button
                                class="d-icon-btn"
                                title="${i18n.t('common.pick_emoji')}"
                                @click="${() => { this.showCostObjectEmojiPicker = !this.showCostObjectEmojiPicker; }}">
                                ${icon('mood', 20)}
                            </button>
                            ${this.showCostObjectEmojiPicker ? html`
                                <div
                                    style="position: fixed; inset: 0; z-index: 1000"
                                    @click="${() => { this.showCostObjectEmojiPicker = false; }}"></div>
                                <emoji-picker
                                    style="position: absolute; top: 100%; left: 0; margin-top: 8px; z-index: 1001"
                                    @emoji-click="${(e: any) => {
                                        this.costObjectForm = { ...this.costObjectForm, icon: e.detail.unicode };
                                        this.showCostObjectEmojiPicker = false;
                                    }}"></emoji-picker>
                            ` : nothing}
                        </div>
                    </div>
                </div>

                <div class="d-actions">
                    <button class="d-btn small plain" @click="${() => this.saveCostObject()}">
                        ${i18n.t('common.save')}
                    </button>
                    <button class="d-btn-text" @click="${() => this.resetCostObjectForm()}">
                        ${i18n.t('common.cancel')}
                    </button>
                </div>
            </div>
        `;
    }

    // ---- Backup ----

    private renderDesktopBackup() {
        return html`
            <div class="ds-card" style="margin-bottom: 16px"><auto-backups></auto-backups></div>
            <div class="ds-cards">
                <div class="ds-card">
                    <div class="ds-card-head">
                        ${icon('backup', 22)}
                        <span class="ds-block-title">${i18n.t('settings.create_backup')}</span>
                    </div>
                    <div class="ds-row-caption">${i18n.t('settings.backup_description')}</div>

                    <div class="d-fields" style="grid-template-columns: minmax(0, 1fr); margin-top: 12px">
                        ${formField(i18n.t('settings.encryption_key_optional'), html`
                            <input
                                class="d-input password"
                                type="password"
                                placeholder="${i18n.t('settings.encryption_placeholder')}"
                                .value="${this.encryptionKey}"
                                @input="${(e: any) => { this.encryptionKey = e.target.value; }}" />
                        `)}
                    </div>

                    <div class="d-actions">
                        <button
                            class="d-btn small plain"
                            ?disabled="${this.backupLoading}"
                            @click="${this.createBackup}">
                            ${this.backupLoading ? i18n.t('common.loading') : i18n.t('desktop.download_backup')}
                        </button>
                    </div>
                </div>

                <div class="ds-card">
                    <div class="ds-card-head">
                        ${icon('restore', 22)}
                        <span class="ds-block-title">${i18n.t('settings.restore_backup')}</span>
                    </div>
                    <div class="ds-row-caption">${i18n.t('settings.restore_description')}</div>

                    <div class="d-fields" style="grid-template-columns: minmax(0, 1fr); margin-top: 12px">
                        ${formField(i18n.t('settings.decryption_key'), html`
                            <input
                                class="d-input password"
                                type="password"
                                placeholder="${i18n.t('settings.decryption_placeholder')}"
                                .value="${this.decryptionKey}"
                                @input="${(e: any) => { this.decryptionKey = e.target.value; }}" />
                        `)}
                    </div>

                    <div class="d-actions">
                        <label class="d-btn-outlined" style="cursor: pointer">
                            ${icon('upload_file', 16)}
                            <span>
                                ${this.restoreLoading
                                    ? i18n.t('common.loading')
                                    : i18n.t('settings.select_backup_file')}
                            </span>
                            <input
                                type="file"
                                accept=".tar,.enc"
                                style="display: none"
                                ?disabled="${this.restoreLoading}"
                                @change="${this.restoreBackup}" />
                        </label>
                    </div>

                    <div class="d-warn-block" style="margin-top: 12px">
                        ${icon('warning', 18)}
                        <span>${i18n.t('desktop.restore_warning')}</span>
                    </div>
                </div>
            </div>
        `;
    }

    // ---- Profile ----

    private renderDesktopProfile() {
        const profile = this.currentProfile;
        const initial = (profile?.name || '?').charAt(0).toUpperCase();

        return html`
            <div class="ds-card" style="display: flex; align-items: center; gap: 16px">
                <span class="ds-avatar large">${initial}</span>
                <div style="flex: 1; min-width: 0">
                    <div class="ds-profile-title">
                        ${profile?.name || i18n.t('auth.settings.currentProfile')}
                    </div>
                    <div class="ds-row-caption">
                        ${profile?.pinLength
                            ? i18n.t('mobile.pin_digits', { count: profile.pinLength })
                            : ''}
                    </div>
                </div>
                <button class="d-btn-outlined" @click="${() => { this.showChangePinModal = true; }}">
                    ${i18n.t('auth.settings.changePin')}
                </button>
            </div>

            <div class="d-micro" style="margin: 18px 0 6px">
                ${i18n.t('desktop.all_profiles')}
            </div>

            <div class="ds-rows">
                ${this.profiles.map(entry => {
                    const current = entry.id === profile?.id || entry.name === profile?.name;
                    return html`
                        <div class="ds-row">
                            <span class="ds-avatar ${current ? '' : 'muted'}">
                                ${(entry.name || '?').charAt(0).toUpperCase()}
                            </span>
                            <div style="flex: 1; min-width: 0">
                                <div class="ds-row-label">${entry.name}</div>
                                <div class="ds-row-caption">
                                    ${entry.pinLength
                                        ? i18n.t('mobile.pin_digits', { count: entry.pinLength })
                                        : ''}
                                </div>
                            </div>
                            ${current
                                ? html`<span class="d-tag selected">${i18n.t('desktop.current')}</span>`
                                : html`
                                    <button class="d-btn-text" @click="${this.handleLogout}">
                                        ${i18n.t('auth.settings.switchProfile')}
                                    </button>
                                `}
                        </div>
                    `;
                })}

                <button
                    class="d-add-row"
                    @click="${() => { this.showCreateProfileModal = true; }}">
                    ${icon('person_add', 20)}
                    <span>${i18n.t('auth.settings.createProfile')}</span>
                </button>
            </div>

            ${footnote('info', i18n.t('auth.settings.switchProfileHint'))}
        `;
    }

    // ---- Danger zone ----

    private renderDesktopDanger() {
        const cards = [
            {
                glyph: 'delete_forever',
                title: i18n.t('settings.delete_profile_data'),
                body: i18n.t('settings.delete_profile_data_desc'),
                label: i18n.t('desktop.delete_data'),
                action: () => this.deleteProfileData(),
            },
            {
                glyph: 'person_remove',
                title: i18n.t('settings.delete_this_profile'),
                body: i18n.t('settings.delete_this_profile_desc'),
                label: i18n.t('desktop.delete_profile'),
                action: () => { this.showDeleteProfileModal = true; },
            },
            {
                glyph: 'warning',
                title: i18n.t('settings.delete_all_profiles_data'),
                body: i18n.t('settings.delete_all_profiles_data_desc'),
                label: i18n.t('settings.delete_everything'),
                action: () => { this.showDeleteAllDataModal = true; },
            },
        ];

        return html`
            <div class="ds-cards">
                ${cards.map(card => html`
                    <div class="ds-card danger">
                        <div class="ds-card-head danger">
                            ${icon(card.glyph, 22)}
                            <span class="ds-block-title">${card.title}</span>
                        </div>
                        <div class="ds-row-caption" style="text-wrap: pretty">${card.body}</div>
                        <div class="d-actions">
                            <button class="d-btn small plain danger" @click="${card.action}">
                                ${card.label}
                            </button>
                        </div>
                    </div>
                `)}
            </div>

            <div class="d-warn-block" style="margin-top: 16px">
                ${icon('warning', 18)}
                <span>${i18n.t('desktop.danger_note')}</span>
            </div>
        `;
    }

    render() {
        return this.isMobile ? this.renderMobile() : this.renderDesktop();
    }
}
