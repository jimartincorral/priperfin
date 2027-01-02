# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

PriPerFin is a personal finance tracking application built as a pnpm monorepo with two main packages:
- **api**: NestJS backend with Prisma ORM and SQLite database
- **web**: Lit-based web frontend using Vite

## Commands

### Development
```bash
pnpm dev              # Run both apps in parallel (api + web)
pnpm build            # Build all packages
pnpm test             # Run tests across all packages
pnpm test:e2e         # Start the real server on a temporary database and use it
pnpm lint             # Lint all packages
```

### API-specific (from apps/api)
```bash
pnpm start:dev        # Watch mode development
pnpm test             # Run Jest unit tests
pnpm test:watch       # Run tests in watch mode
pnpm test:e2e         # Run e2e tests (test/, also on every pull request)
pnpm lint             # ESLint with auto-fix
pnpm format           # Prettier formatting
```

### Database (from apps/api)
```bash
npx prisma generate   # Regenerate Prisma client after schema changes
npx prisma db push    # Push schema changes to database
npx prisma studio     # Open Prisma Studio GUI
```

### Web-specific (from apps/web)
```bash
pnpm dev              # Vite dev server on 0.0.0.0
pnpm build            # TypeScript compile + Vite build
```

## Architecture

### Backend (apps/api)

NestJS modular architecture with these domain modules:
- **TransactionsModule**: Financial transactions with CSV import support. `GET /api/transactions/search?q=[&year=&limit=]` looks in all years: `transaction-search.ts` (pure functions) decides what matches (every word, in the description, merchant, notes, category, amount, year or IBAN; only the matching parts of a split transaction) and adds up each year. Own transfers are listed but not added up; loan payments and investments count whole, with `notSpending` saying what of it the reports leave out. Its controller must stay before `TransactionsController`, whose `:id` route would take `search`. The web screen is `view-search`, wording in `utils/search.ts`; a result opens on Expenses through `?tx=<id>`
- **CashModule**: Wallets, `GET /api/cash` and below. A wallet is an account with `isWallet`, one per person; a withdrawal is a transfer into it, and what nobody explained of it is kept there as an ordinary expense of the same day and category, so no total changes by setting one up and no report needs to know about wallets. `cash-engine.ts` (pure, whole cents) says what of each withdrawal is not explained: a payment uses the money last counted, then the newest withdrawal before it; a count (`CashCount`) says what is still there, and what it misses becomes a lot of its own. `cash-rows.ts` (pure) turns that into the rows kept (`cashKey`: `left:<id>` and `extra:<id>`, which nobody else may change or delete), `withdrawals.ts` (pure) says which payments are withdrawals, by the card network's code or because the payee's are in already, without word lists; `cash-habits.ts` what is usually paid. Only `CashService` writes `isWallet`, `walletFrom`, `cashCategoryId`, `walletId`, `cashKey`, `cashLot` and `cashLeftOut`. Call its `settle` after anything that can touch what is in a wallet, and `follow` after transactions arrive (it settles too); balances, starting balances, bank links and bank checks refuse wallets. On the web: `view-cash` with `cash-entry`, `wallet-editor`, `cash-lots` and `cash-count`, and `cash-teaser` on Expenses; wording in `utils/cash.ts`, whose `withoutWalletSide` leaves out the wallet's side of a withdrawal where both would show
- **PayeesModule** (global): Names for shops, companies and people (`Payee`). **The bank's text (`description`) is never changed**: a name is worked out on every read and sent next to it as `title`, with `payeeId` or, without a name, `payeeKey` (the same for all payments shown the same; empty for own transfers and rows kept in a wallet). `payee-names.ts` (pure) does it: a name the user gave comes first, by the other party's account and then by the longest of its words (`words`, phrases as `plainText` leaves them, and `ibans`, both JSON); without one, `tidyName` takes off codes and the bank's wording (`bankWording`), which it learns from the payments themselves. **No word lists**; keep it that way. `payee-suggestions.ts` (pure) says what is probably one shop written in several ways, `payee-figures.ts` what one came to and where was paid most, whose total equals that of the category report. `PayeesService.book` gives one profile's names to whoever needs them; routes whose services know nothing of names use `PayeeTitlesInterceptor`. `Payee.categoryId` is given to new payments after the user's rules and before suggestions. Setting `tidy_names` (`off`) shows the bank's text where there is no name. Bank check, CSV import and the rule editor show the bank's text on purpose. `GET /api/payees`, `/spending` (report period parameters), `/details?id=|key=`, `/proposal?transactionId=`, `POST /preview`, `POST|PUT|DELETE`; `POST` with a name that is there adds to it. On the web: `titleOf` in `utils/titles.ts` wherever a payment is shown (never `description` alone), `view-payees`, `view-payee`, `components/payee-editor`, the switch in the breakdown of Reports (`?by=payee`), wording in `utils/payees.ts`
- **RulesModule**: Rules for new payments (`CategorizationRule`, conditions as JSON, checked by `RuleEvaluatorService`). A rule gives a category, or it has `parts` (`RulePart`: AMOUNT, PERCENT or exactly one REST) and divides the payment over several; both kinds can apply to the same payment, a dividing one never sets `Transaction.categoryId`. `division.ts` (pure, whole cents) divides, and says what is a usual size for a rule. Only `DivisionsService` writes `dividedByRuleId` (which rule divided it; null when by hand). Call its `follow` after transactions arrived, once loans, investments and wallets took theirs, and `amountChanged` after an amount did. It never divides what was there before the rule, what is of an unusual size, or what was divided by hand: those are `waiting` and go through Suggestions, or through the user's pick in `GET /api/rules/:id/payments` and `POST …/:id/divide`. `GET /api/rules/division?transactionId=` says what a rule makes of one payment, `POST /api/rules/undivide` makes those a rule divided whole again. A divided payment counts by its parts everywhere: what asks for a category is `WITHOUT_CATEGORY` (`transactions/without-category.ts`), on the web `inCategory` and `lacksCategory` in `expense-utils.ts`. On the web: `split-transaction-modal`, `divide-earlier`, `rule-parts` in `rule-editor`; calculations and wording in `utils/divisions.ts`
- **Exceptional payments** (no module of their own): `Transaction.exceptional`, or `TransactionSplit.exceptional` for a part; a divided payment never carries the mark itself, its parts do. The user sets it (`PATCH /api/transactions/:id`, all parts at once, or per part when splitting) or accepts it as a suggestion; nothing sets it by itself. **It counts in what happened and not in what is usual**: totals of a period, budgets, balances and what a home or car costs include it (`BudgetsService` says how much, as `exceptional`), while everything that averages or predicts leaves it out and says what it left out: `ReportsService.getMonthlySpending` and `getMonthlyCashFlow` give it apart, and Over time, budget suggestions, `CushionCostsService`, `SavingsPaceService` and the Simulator use the rest. A new average must do the same; the exception is the **Monthly average** switch of Reports, by the user's choice. Not for transfers, loan payments (`oneOffPayments` covers early repayments) or rows kept in a wallet. `suggestions/exceptional-suggestions.ts` (pure, no word lists) finds the likely ones. `GET /api/transactions/search?exceptional=true` lists them. On the web: `utils/exceptional.ts` (`leftOutNote` says what was left out, with a link to those payments), `ChartPoint.apart` in `time-chart`
- **CategoriesModule**: Hierarchical categories (income/expense/goal types). `GET /api/categories[?month=YYYY-MM]` gives each budget as it stands in that month
- **BudgetsModule**: The one place budgets are measured against spending, for Expenses, Reports, Categories and Home Assistant. `budget-engine.ts` (pure functions) treats a budget as a timeline of states: `Category.budget`/`budgetPeriod`/`budgetRolloverFrom` hold the latest one, `CategoryBudgetHistory` what applied up to and including `untilMonth`. Only `BudgetsService` may write them. `GET /api/budgets` takes the report period parameters and returns budget, carry, available and spent per category; `PUT /api/budgets/:categoryId` changes a budget from a month on (or for all months) and `POST …/restart` restarts its running balance. Never read `Category.budget` directly: for a past month it is the wrong figure
- **AccountsModule**: Bank accounts with debit/credit types
- **SavingsGoalsModule**: Savings targets linked to categories. What they are filled from is `SavingsPotService` (`GET /api/savings-goals/savings`): the sum of the accounts and investments with `isSavings`, through `NetWorthService.today`, or the figure typed in (setting `goals_total_savings`) when there are none; never read that setting on its own. `savings-division.ts` (pure functions) suggests how to divide what no goal has yet, nearest date first. Only `PUT …/sources` sets `isSavings`; `POST …/assign` hands money out and refuses more than there is. A shortfall is only reported. `SavingsPaceService` (`GET …/savings/pace`, null for a typed total; `savings-pace.ts` has the pure part) says what really stays in the savings per month (six complete months, without what paid for goals or moved between savings accounts) and when each goal is full at that pace, dividing as `savings-division.ts` does; it stores nothing, and on the web it is `components/savings-pace` and a line per goal, wording in `utils/savings-pace.ts`. **Safety cushion** (`CushionService`, `GET /api/cushion`, `cushion.ts` has the pure part): how many months the whole savings would last at the average cost of the last twelve complete months, living as now and with only the essentials. `CushionCostsService` is the one place that cost is worked out: loan payments count whole and are always essential, one-off ones (`LoansService.oneOffPayments`) and transfers do not. `Category.isEssential` speaks only for what is booked in the category itself, never for its subcategories; only `PUT /api/cushion/essentials` sets it, and a new subcategory takes over its parent's. A goal with `cushionMonths` (`PUT /api/cushion/goal`, only one, written by `GoalPaymentsService.setCushion`) gets its amount from that cost on every read. On the web: `components/savings-cushion` (in Reports → Over time), `cushion-essentials` and `cushion-goal`, wording in `utils/cushion.ts`; `goalSource` there says what sets a goal's amount, for payments too. **A goal can follow a payment**: the larger last payment of a loan (`loanId`) or a bill (`recurringId`). `GoalPaymentsService` (`goal-payments.ts` has the pure part) is the only one that may write those fields and `paidOn`/`paidAmount`/`paidFromSavings`; always read goals through its `active`, never from the table, because the amount and day come from the loan or bill on every read and paid goals are left out. When the payment is made the goal is `settled` (no more is saved for it, and it is left out of the division, Home Assistant and the Simulator) until the user answers `POST …/:id/paid`; a loan's goal then stays as a record, a bill's leaves a record and starts again. On the web: `components/goal-questions`, `paid-goals` and `payment-goal`, wording in `utils/goal-payments.ts`
- **ReportsModule**: Financial analytics and reports
- **MonthlyBalancesModule**: Account balance tracking. `BalancesService` is the one balance rule shared by the Expenses screen and the Simulator; `GET /api/monthly-balances/opening/:date[?accountId=]` gives the balance at the start of a day (all accounts in money, or one account, a credit card as the amount owed), which the Expenses screen opens each period with. `AccountLedger` (`ledger.ts`) is the same rule over transactions held in memory, for many days at once; keep the two in step
- **InvestmentsModule**: Holdings no bank sync reaches (`Investment`, `InvestmentValue`). Not an account type: a payment into one is a transaction with `isTransfer: true`, an `investmentId` and no `transferId`, so it left its account and is not spending, and no balance rule knows about it. `investment-engine.ts` (pure functions) decides what it is worth on a day (the last typed-in value plus what moved since; without one, what was put in) and which payments look like it. Only `InvestmentsService` may set `investmentId`; `isTransfer: false` clears it
- **TrendsModule**: `GET /api/trends/spending[?months=&accountId=]` (per category and month, figures of the monthly report through `ReportsService.getMonthlySpending`, budgets through `BudgetsService.getHistory`) and `GET /api/trends/net-worth[?months=]` (month ends and today, in its parts). `net-worth.ts` (pure functions) uses `AccountLedger` plus the investments and valuables, less the loans; its figure for today must equal the Simulator's balance plus those, and Home Assistant's `netWorth`. The web part is **Over time** inside Reports: `components/report-trends`, `investment-list`, `investment-editor` and `time-chart` (own SVG); calculations and wording in `utils/trends.ts`
- **LoansModule**: Loans with a monthly payment (`Loan`, `LoanChange`), French amortisation from the user's own mortgage calculator, fixed or variable rate. `loan-engine.ts` (pure functions, whole cents) runs a loan through its changes and payments: what is owed on a day, the interest in each payment, when it ends, which payments look like it and which are early repayments. `finalPayment` is a larger last payment, counted as one of the `months`. A payment in a loan is a transaction with a `loanId` and a `debtPart` (what of it paid off the debt), and stays an ordinary expense otherwise. **Only the interest is spending**: every figure about spending goes through `spendingOf` (`loans/spending.ts`; on the web `countedLines` in `expense-utils.ts`), while balances and the Simulator's cash flow use the whole amount. **Early repayments** are recognised by amount, day and wording (`LoanHistory`), never by a stored flag; what one changed (`Transaction.earlyRepayment`: SOONER, LOWER or NO) is only the user's answer. `findAll` returns the open ones as `questions` with what each answer would come to, `PUT /api/loans/:id/repayments/:repaymentId` answers, and until then a linked one counts as what later payments say, else as ending sooner. Only `LoansService` may set these fields; `settle` works `debtPart` out again whenever the loan or its payments change, for all loans at start-up and after a restore. New payments are added by themselves only with `followPayments`, which the user switches on, and never an early repayment
- **AssetsModule**: A home, a car and other valuables (`Asset`, `AssetValue`): the last typed-in figure, moved by `yearlyChange` per cent a year (`asset-engine.ts`); 0 means it was sold. `PUT …/values` with `was` moves a value to another day. The web part of both is `loan-list` and `asset-list` in Reports → Over time and the screen `view-loans` (`loan-details`, `loan-editor`, `early-repayment`, `home-purchase`), with `loan-teaser` on Expenses for rate reviews; what-ifs and the cost of buying a home are worked out in the browser (`utils/mortgage.ts`, same rounding as the server), wording in `utils/loans.ts`. **What each costs** (`AssetCostsService`, `GET /api/assets/costs`; `asset-costs.ts` has the pure part): what is spent on it, of its loan only the interest, plus the value it lost; what it gained is told apart and never taken off. What belongs to it goes by payment first (`Transaction.assetId`, or `assetLeftOut` for none), then its loan, its bill (`RecurringPayment.assetId`) and its category (`Category.assetId`, only what is booked in the category itself). Only `PUT …/:id/costs` (replaces categories, bills and fuel) and `PUT …/payments/:transactionId` set these, and `PUT|DELETE …/:id/readings[/:day]` the odometer (`OdometerReading`), which may never go back. Large payments from around the purchase are returned as `asks`: part of the price or not. `likely-costs.ts` (pure) says what probably belongs to which, by the shop codes, the user's own names and the group its loan is booked in, without word lists. On the web: `view-ownership`, `components/asset-costs-editor` and `odometer-readings`, a line in `asset-list` and the field **A cost of** on Expenses, wording in `utils/ownership.ts`. Cost objects (`CostObject`) are something else: labels the user gives by hand. **Keep or replace** (`CarComparisonService`, `GET|PUT /api/assets/:id/comparison`): the server only keeps what the user typed in (`CarComparison`, JSON checked by `car-comparison.dto.ts`, up to three cars, part of the backups; the answer is wrapped as `{ comparison }` because the web client reads an empty body as `{}`). The rest is worked out in the browser from `GET /api/assets/costs`, the assets and the loans, so it follows their figures: `utils/car-choice.ts` runs one car month by month and replaces it (pure), `utils/car-comparison.ts` turns their figures into that and has the wording. Everything is compared until the month of replacing plus the chosen years, for keeping theirs too. On the web: `view-car-choice` and `components/car-offer-editor`
- **BackupModule**: Data backup/restore functionality. `archive.ts` reads and writes the archive in memory and only ever takes `export.json` out of one; `test/fixtures` has backups made by v1.53.0, which must keep restoring. `AutoBackupService` makes one a day per profile (`auto_<time>_<profileId>…`, looks every hour, keeps the last 14, never deletes the user's own); on unless the setting `auto_backup_profile_<id>` is `off`. `GET/PUT /api/backup/automatic`, `POST …/automatic/restore`. A backup belongs to the profile in its file name (`backup_<time>_<profileId>.tar[.enc]`) and only that profile can list or download it
- **SettingsModule**: App configuration (key-value store). `setting-keys.ts` lists the keys the API may read or write and whose they are: shared by the installation, or one profile's (stored as `profile_<id>:<key>`). An unlisted key is refused, so add new ones there
- **AdminModule**: Administrative operations
- **BankSyncModule**: Optional Open Banking import via Enable Banking (PSD2); credentials live in the Settings table under `enable_banking_*` and are excluded from the generic settings endpoints and from backups. An application only reads the bank accounts its owner linked to it, so there is one all profiles share and optionally one per profile (`…_profile_<id>`): `BankCredentialsService` is the only one that reads or writes them. Connecting uses `current` (the profile's own, else the shared one); everything about an existing connection uses `forConnection`, because only the application it was made with (`BankConnection.appId`, null for the shared one) can read it. On the web `components/bank-application` (steps to get one, and the form) and `bank-callback` (the address the bank sent people back to), with `utils/bank-setup.ts`; the desktop app has no `window.prompt()`, so never use it. User guide in README under "Bank sync". **Bank check**: each sync keeps the bank's own balance per day (`BankBalance`) and what went wrong (`Account.syncProblem*`); `GET /api/bank-check` compares them with ours on every request, nothing about the outcome is stored except a difference the user chose to leave (`Account.ignoredBankDifference`). `bank-check.ts` (pure functions) decides: a bank's figure may lag or lead by days, so ours is looked at around that day, by the bank's booking day (`Transaction.bankBookedOn`) first, and a difference counts only once it shows in two daily figures. The web screen is `view-bank-check`, with `components/bank-check-teaser` on Expenses; wording lives in `utils/bank-check.ts`. **It never changes anything by itself**
- **SimulatorModule**: What-if Simulator. `GET /api/simulator/baseline[?accounts=id,id]` returns the last 12 complete months of cash flow (same rules as the reports, via `ReportsService.getMonthlyCashFlow`; with an account filter, transfers to or from accounts outside it count as money in/out), today's balance and the savings goals. Today's balance is always the sum of the parts listed in `accounts`: each account (credit-card initial and monthly starting balances are the amount owed) plus, when it holds anything, a `__no_account__` part (transactions with no account, or the gap between the Expenses all-accounts starting balance and the accounts), which can be picked like an account; `/api/simulator/scenarios` stores saved scenarios (`Scenario` model, changes and basis as validated JSON, included in backups). The projection itself runs in the browser: `apps/web/src/utils/simulator-engine.ts`
- **RecurringModule**: Bills and subscriptions (`RecurringPayment` model). Nothing about their state is stored: `recurring-engine.ts` (pure functions) matches tracked payments to transactions and works out what is due, late, changed in price or charged after it ended, and suggests new ones; `RecurringService` loads the last 25 months and applies it. A dismissed suggestion is a row with status `DISMISSED`. The web screen is `view-recurring`, with `components/recurring-editor` and `components/upcoming-payments` shared with Expenses; wording lives in `utils/recurring.ts`
- **SuggestionsModule**: Suggested categories, rules, budgets and category changes. All of it is worked out from the last 24 months on every request (`GET /api/suggestions`), so nothing goes stale; only what the user turned down is stored (`DismissedSuggestion`, by key; budgets for six months, the rest for good). Pure functions per kind: `history.ts` (what past choices say about a transaction), `rule-suggestions.ts`, `budget-suggestions.ts`, `category-suggestions.ts`; likely payments into an investment come from `InvestmentsService`, those of a loan and its early repayments (kind `loan-repayment`, accepted with `repayment`) from `LoansService`, how to divide new savings from `SavingsPotService` (key `savings-division|<total in cents>`, turned down for 30 days or until more arrives), goals for last payments and large bills (`goal-new|<kind>|<id>`) and whether a goal's savings paid it (`goal-paid|<goal>|<transaction>`, accepted with `fromSavings`) from `GoalPaymentsService`; what probably belongs to a home or car nothing was said about yet (`asset-costs|<asset>`) from `AssetCostsService`; one name for a shop written in several ways (`payee-new|<words>`, accepted with `name`) from `PayeesService`; payments a rule would divide but not without asking (`divide|<payment>`, `divide-all|<rule>|…`, from `DivisionsService.waiting`) and a rule, or other parts, for what the user keeps dividing alike (`rule-divide`, `rule-parts`, `division-suggestions.ts`); a wallet for someone who takes out cash and has none (`cash-wallet`, which only links to Cash) from `CashService.noWallet`. They hold no word lists: which words are filler comes from the data. `POST /api/suggestions/accept` works everything out again and applies by key, so an old page cannot apply something that no longer holds. **Suggestions never change anything until the user accepts them**; keep it that way. On the web `components/suggestion-list` loads, shows and answers them on its own, for `view-suggestions` and, folded, for Rules and Categories; wording lives in `utils/suggestions.ts`
- **HaModule**: `GET /api/ha/summary` (per-profile figures for the Home Assistant integration, bills included) and `GET /api/ha/bills?from&to` (recurring payments made and due, for its calendar) are the only routes that accept a long-lived `ApiToken` via `Authorization: Bearer pfp_…`, see `@AllowApiToken()`; `GET /api/ha/info` takes a session. Tokens are managed under `/api/auth/api-tokens`; the Ingress user → profile mapping under `/api/auth/ha-user`. Imports record `ha_last_import_profile_<id>` so the integration can fire `priperfin_import`.

**Database**: SQLite via Prisma with better-sqlite3 adapter. Schema at `apps/api/prisma/schema.prisma`. Database path configured via `DATABASE_URL` env var.

**Speed**: SQLite answers synchronously, so the server does one thing at a time: a slow request keeps all others waiting, and a Home Assistant device is many times slower than a computer. `PrismaService.untilChanged(key, work)` keeps what `work` came to until anything is written to the database (it asks SQLite's own counters, so nothing has to be invalidated by hand); the key names everything else it depends on, and the answer is shared, so never change it. `UntilChangedInterceptor` does it for all `GET` routes of a controller: only for answers that follow from the database and the date, and before other interceptors. Not on lists of transactions, which are too large to keep. It only helps while requests do not write, so a `GET` must not. `remember` (`src/remember.ts`) keeps the answers of a pure function of a text. In `view-expenses`, whatever is not the list itself goes in `loadExtras`, which runs after it. An edit there goes through `edit` (or `deleteAll`), which shows it at once, saves it and puts it back when that fails; the extras follow with `loadExtrasSoon` once the user pauses, and a list asked for before the edit is asked for again. `GET /api/transactions` leaves out what is null or false, and has no copies of the category or cost object: look those up by their id. The desktop table of Expenses draws only the rows near the screen when there are more than 200 (`utils/row-window.ts`, pure; rows that are open, being edited or focused always stay); all rows have the same height, so keep it that way. `filteredTransactions` is kept until something it depends on changes: what it returns may not be changed, and a new filter must be added to what it compares. The web app loads nothing from other servers: fonts are in `styles/fonts.css` and `assets/fonts` (its README says how to renew the icons), and every `emoji-picker` needs `data-source="${EMOJI_DATA}"`

**API pattern**: REST endpoints at `/api/*`. Controllers use DTOs with class-validator for validation. The rules in a DTO only count where the controller or route has a `ValidationPipe`, so give a new one that (there is no global one: it would turn a missing text in a form into `"null"`). `test/nonsense.e2e-spec.ts` sends nonsense to every route there is: none may answer 500. What `main.ts` does to the server is in `configure-app.ts`, so the end-to-end tests run the same.

**Log**: the add-on log is not private, so nothing of the user's goes in it: no notes, payment texts, names or amounts, and never an error as it is (`Logger.error(..., error)`), because Prisma's contain the whole query. Use `forLog(error)` from `log-error.ts`. `console` is refused by the linter in the API.

### Frontend (apps/web)

Lit web components with Material Design 3 theming:
- **priperfin-app.ts**: Root component with Vaadin Router, navigation, and theme system
- **views/**: Route components (view-expenses, view-recurring, view-suggestions, view-search, view-cash, view-payees, view-payee, view-bank-check, view-loans, view-ownership, view-car-choice, view-goals, view-reports, view-simulator, view-settings)
- **components/**: Reusable components (csv-wizard)
- **api/client.ts**: HTTP client for backend communication (port 3000)
- **i18n/**: Internationalization (en, es translations). The API answers errors in English; `server-errors.ts` translates them for the screen by their English text, and its test fails when an exception in `apps/api` has no translation. To recognise an error in code use `ApiError.status` or `.serverMessage`, never `.message`, which is in the user's language

**Routing**: Vaadin Router with paths: `/`, `/recurring` (not in the phone nav bar; reached from Expenses), `/suggestions` (not in the nav; reached from Expenses), `/search` (not in the nav; reached from Expenses), `/bank-check` and `/cash` (not in the nav; reached from Expenses and Settings), `/payees` (not in the nav; reached from Settings) and `/payee?id=|key=` (one of them; reached from Expenses and Reports), `/loans` and `/ownership` (not in the nav; reached from Reports → Over time), `/car-choice` (not in the nav; reached from `/ownership`), `/goals`, `/reports`, `/simulator`, `/categories`, `/rules`, `/settings`

### Key Data Models

- **Transaction**: date, amount, description, category, account, notes, externalId (for dedup), bankBookedOn (the day the bank counted it, synced rows only), assetId or assetLeftOut (what the user said about this one alone: a cost of that home or car, or of none), cashKey (kept in a wallet by the app itself), cashLot (what it explains) and cashLeftOut (no withdrawal, the user said), dividedByRuleId (the rule that divided it into its splits), exceptional (kept out of averages; on the parts of a divided one)
- **CategorizationRule** / **RulePart**: name, conditions, mode (AUTO_APPLY or SUGGEST), and a category or the parts it divides into
- **Payee**: name, words in the bank's text and bank accounts it goes by, category for new payments
- **Category**: name, icon, color, type (INCOME/EXPENSE/GOAL), parent/children hierarchy, latest budget (monthly or yearly, optional rollover), isEssential (counts in the essentials of the safety cushion), assetId (what is booked in it is a cost of that home or car), isFuel
- **CategoryBudgetHistory**: a category's earlier budgets, each up to and including a month
- **Account**: name, initialBalance, type (DEBIT/CREDIT), bank link and its last sync problem, isSavings (counts towards the savings goals), isWallet with walletFrom and cashCategoryId, and walletId (the wallet its withdrawals go into)
- **CashCount**: how much was in a wallet at the end of a day
- **Investment** / **InvestmentValue**: name, what was put in before (openingAmount, openingDay), what it was worth on a day, and isSavings
- **Asset** / **AssetValue**: name, kind (HOME/CAR/OTHER), yearlyChange, and what it was worth on a day
- **OdometerReading**: what the odometer of a car said, one per day
- **CarComparison**: the cars the user compares one of theirs with, and when they would replace it, as JSON (one per car)
- **Loan** / **LoanChange**: name, amount, firstPayment, months, rate, finalPayment, reviewMonths/firstReview (variable rate), followPayments, assetId; a change is a new rate, an early repayment or what the bank says is owed. Its payments are transactions with `loanId`, `debtPart` and, for early repayments, `earlyRepayment`
- **BankConnection**: a consent at a bank: sessionId, validUntil, its accounts as JSON, appId (the Enable Banking application it was made with)
- **BankBalance**: what the bank said an account held, one per day
- **RecurringPayment**: name, status (ACTIVE/ENDED/DISMISSED), cadence, amount (always positive), anchorDate (one of its due dates), matchText/matchIban, assetId (its payments are a cost of that home or car)
- **DismissedSuggestion**: key of a suggestion turned down, until (null: for good)
- **SavingsGoal**: name, targetAmount, targetDate, savedAmount, category, loanId or recurringId (what it follows), cushionMonths/cushionEssential (it is the safety cushion), and once paid paidOn, paidAmount and paidFromSavings
- **MonthlyBalance**: month, balance, account (unique per month+account)

### Home Assistant custom integration (`custom_components/priperfin`)

A Python integration distributed through HACS from this same repository (`hacs.json`
at the root). It polls `/api/ha/summary` with an API token, creates one device per
profile with sensors and a binary sensor, and fires `priperfin_import` when the
summary's `lastImport.at` changes. It also has a calendar of bills and fires
`priperfin_bill` once per alert key in the summary's `bills.alerts` (the keys
sent are kept in HA storage); both need a server that sends `bills`, and the net
worth sensor one that sends `netWorth` (`coordinator.async_when_sent`). `manifest.json` `version` must equal
`config.yaml`'s version. CI runs hassfest, the HACS validation action and
`pytest tests` (pytest-homeassistant-custom-component). `custom_components/` and
`tests/` are excluded from the add-on image via `.dockerignore`.

## Deployment

### Home Assistant Add-on

**Installation:**
1. Add the PriPerFin add-on repository to Home Assistant
2. Navigate to Settings → Add-ons → Add-on Store
3. Find "Personal Finance Tracker" and click Install
4. Configure options (optional) and click Start
5. Access via the sidebar panel or Ingress

**Configuration Options:**
- `database_path`: SQLite database location (default: `file:/data/priperfin.db`)
- `backup_dir`: Backup storage directory (default: `/backup/priperfin`)
- `backup_encryption_key`: Optional encryption key for backups
- `reset_pin_profile`: Optional; resets a forgotten PIN (see below)

The add-on runs on port 3000 with Ingress support and is available on aarch64 and amd64 architectures.

### Desktop App (Windows / macOS)

PriPerFin also ships as a standalone Electron app, built from `apps/desktop`.
It bundles the NestJS API, the built frontend and a private SQLite database, so
end users need no Node.js, pnpm or terminal.

**Artifacts** of every GitHub Release:
- `PriPerFin-Setup-X.Y.Z.exe` — Windows x64, NSIS, per-user install; attached by the
  `desktop` job in `release.yml`
- `PriPerFin-X.Y.Z-arm64.dmg` — macOS Apple silicon; built and attached by
  `mac-installer.yml`, which `release.yml` starts and does not wait for. GitHub often
  has no free Mac and gives a job up after 15 minutes, so it also looks every three
  hours whether the newest release lacks one. Until it is there, the release has a note
  between `<!-- mac-installer -->` marks (`.github/scripts/mac-installer.sh`). Without a
  Mac a run cancels itself after 13 minutes, before GitHub would fail it; it is red only
  when it had a Mac and the build failed. After three of those the schedule leaves that
  release alone until someone starts it by hand

**How it runs**: the Electron main process runs `prisma db push` (the bundled
CLI, same as `run.sh` does in the container but without `--accept-data-loss`),
then spawns `dist/src/main.js` as a child process using Electron's own binary
with `ELECTRON_RUN_AS_NODE=1`, on a loopback port picked at startup. It waits
for `GET /health` before loading the window.

**Data** lives under `app.getPath('userData')` (`%APPDATA%/desktop`,
`~/Library/Application Support/desktop`: Electron takes the name from
`apps/desktop/package.json`, so never change `name` or add a `productName` there),
in `data/`, `backups/` and `logs/`.

**Local builds**: `pnpm desktop:win` / `pnpm desktop:mac`. A `.dmg` can only be
produced on macOS and an `.exe` only on Windows, because the native modules
(`better-sqlite3`, `bcrypt`) are compiled for the host at package time.

Builds are **unsigned by decision** — signing costs money on both platforms and
the project spends none. Users get past SmartScreen / Gatekeeper with the steps in
the README; Windows PCs with Smart App Control on must switch it off (it blocks
unsigned apps on every launch) or use Docker. Don't describe signing as a planned
fix in docs or release notes.

- **macOS bundles are ad-hoc sealed** by `apps/desktop/scripts/adhoc-sign.cjs`
  (electron-builder `afterPack`). electron-builder with `mac.identity: null` skips
  signing entirely, which leaves a broken signature that macOS reports as
  "damaged" with no "Open Anyway" button. CI runs
  `codesign --verify --deep --strict` on the `.app`; never remove that step.
- The Developer ID / notarization hooks (`CSC_*`, `APPLE_*`,
  `scripts/notarize.cjs`) stay in place and activate automatically if those
  secrets are ever added; the ad-hoc hook then steps aside.

### Releasing New Versions

**IMPORTANT RULE**: Every time you push a new version to GitHub, you MUST ensure it is released as a GitHub Release. This is critical because Home Assistant only detects updates via GitHub Releases. Simply pushing to `main` is NOT sufficient for deployment.

**VERSION RULE**: `apps/desktop/package.json` is committed as `"version": "0.0.0"` and is stamped from `config.yaml` at package time (`--config.extraMetadata.version`). Never hand-edit it. `config.yaml` stays the only source of truth. (`apps/api/package.json` and `apps/web/package.json` carry a stale, unused `1.2.3` — do not follow that example.)

**PUBLISHING RULE**: the desktop build must always run electron-builder with `--publish never` (handled by `apps/desktop/scripts/pack.mjs`). electron-builder's own GitHub publisher creates a *draft* release, which Home Assistant cannot see; the repository already accumulated a dozen stray drafts that way. Installers are attached to the published release with `gh release upload` instead.

### Release Process

1. **Update Version**: Increment the `version` field in `config.yaml` (e.g., `1.4.7` -> `1.5.0`).
2. **Update Changelog**: Add release notes entry to `CHANGELOG.md` for Home Assistant update dialog.
3. **Commit & Push**: Commit the version bump and any other changes, then push to `main`.
4. **Create Release**: Create a GitHub Release matching the version in `config.yaml`.
   - **Tag**: `vX.Y.Z` (must match `config.yaml` version)
   - **Title**: `vX.Y.Z`
   - **Description**: Detailed summary of changes.
5. **Verify installers**: the same workflow run builds the Windows installer and
   attaches it to the release. If the `Verify Release Assets` job is red, re-run the
   failed `Desktop Installer` job from the Actions tab. Do **not** delete and re-cut
   the tag — the Home Assistant image is already published against it. The macOS
   installer follows by itself (`macOS Installer` workflow, minutes to days later);
   a release without it is not a failed one.

   Before tagging, work through `apps/desktop/TESTING.md` against the
   installers built by the PR's `Installer (…)` jobs. Every PR produces
   downloadable `.exe` and `.dmg` artifacts, so a release never has to be cut
   just to test one.

### Quick Release Command
```bash
# 1. Update config.yaml and CHANGELOG.md first!
# 2. Commit and push:
git add config.yaml CHANGELOG.md
git commit -m "chore: bump version to vX.Y.Z"
git push origin main

# 3. Create tag and release:
git tag vX.Y.Z
git push origin vX.Y.Z
gh release create vX.Y.Z --title "vX.Y.Z" --generate-notes
```

## Development Notes

- API serves static files from `apps/web/dist` in dev, `/app/client` in Docker
- Frontend derives the API base URL from `window.location.origin` at runtime (`getApiBaseUrl()` in `apps/web/src/api/client.ts`), so any port works without a rebuild
- **Forgotten PIN**: PINs are bcrypt hashes and cannot be recovered or reset from the login screen alone. A reset is started from outside the app: `PRIPERFIN_RESET_PIN_PROFILE` at startup (set by `run.sh` from the add-on's `reset_pin_profile` option, which it then empties; applied once per value, see `AuthService.onApplicationBootstrap`), or the desktop menu, which calls `POST /api/auth/local-admin/reset-pin` with the per-launch `PRIPERFIN_LOCAL_ADMIN_SECRET`. It stores `pin_reset_profile_<id>`; the login screen then calls `POST /api/auth/reset-pin` to choose the new PIN
- Theme system supports light/dark/auto modes via `data-theme` attribute
- Tests use Jest with ts-jest transform; test files match `*.spec.ts`
