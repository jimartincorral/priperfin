# Personal Finance Tracker

A comprehensive personal finance management system for Home Assistant.

## Features

- **Expense Tracking**: Track all your expenses with categories, notes, and custom fields
- **Income Management**: Record income transactions
- **Savings Goals**: Set and track progress toward savings goals with target dates, filled from the accounts you save in, see [Savings goals](#savings-goals)
- **Monthly Balances**: Set starting balances for each month
- **Reports & Analytics**: 
  - Category breakdown charts
  - Monthly and yearly summaries
  - Spending per category, net worth and investments over time, see [Over time](#reports-over-time)
  - How long your savings would last without income, see [Safety cushion](#safety-cushion)
- **Loans and property**: What you owe on a mortgage or another loan, what your home or car is worth, and what repaying early would save, see [Loans, home and valuables](#loans-home-and-valuables)
- **What your home and car cost**: Everything you spend on each, with the interest of its loan and the value it loses, per month, per year and per kilometre, see [What it costs you](#what-it-costs-you)
- **Keep or replace the car**: What keeping your car would cost next to up to three others, now or in a later month, see [Keep or replace the car](#keep-or-replace-the-car)
- **Where cash goes**: A wallet per person that fills with what is taken out of the bank, and shows what it went on and what nobody explained, see [Cash](#cash)
- **Budgets**: Monthly or yearly budgets per category, with unspent money rolling over where you want it, see [Budgets](#budgets)
- **Recurring payments**: Finds the bills and subscriptions in your transactions, shows what is due, and tells you when one is late, changes price or is charged again after you cancelled it, see [Recurring payments](#recurring-payments)
- **Names you can read**: Shows shops, companies and people by name instead of the bank's text, and what each of them came to, see [Shops and people](#shops-and-people)
- **Split payments**: Divides a payment over several categories, by itself each time if you like, see [Splitting payments](#splitting-payments)
- **Exceptional payments**: Keeps a new sofa or a big repair out of your averages and forecasts, see [Exceptional payments](#exceptional-payments)
- **Search**: Looks in all your years at once and adds up what each one came to, see [Search](#search)
- **Suggestions**: Proposes categories, rules and budgets from what you did before, on your own installation; nothing changes until you accept it, see [Suggestions](#suggestions)
- **Simulator**: Explore what-ifs (a pay cut, a mortgage instead of rent, a loan, a one-off purchase, a cancelled subscription, more or less spent on a category or one of its subcategories) and see their effect on your balance, monthly surplus and savings goals against your current path; save scenarios and compare them side by side
- **CSV Import**: Bulk import transactions from CSV files
- **Backup & Restore**: A backup every day by itself, and encrypted ones when you want them, see [Backups](#backups)
- **Bank Sync**: Optional automatic import from European banks via Enable Banking (PSD2), see [Bank sync](#bank-sync-enable-banking)
- **Bank check**: Compares each linked account with the balance your bank reports, and helps you find what is off, see [Bank check](#bank-check)
- **Home Assistant entities**: A HACS integration exposes each profile as a device with finance sensors, a calendar of bills, and events for imports and bills, see [Home Assistant integration](#home-assistant-integration)
- **Responsive UI**: Modern web interface built with Lit web components

## Installation

PriPerFin runs three ways, all the same application against your own local
database:

| | Best for |
| --- | --- |
| [Home Assistant add-on](#home-assistant-add-on) | You already run Home Assistant |
| [Local server via Docker](#run-as-a-local-server-docker) | Windows or macOS, no Home Assistant, nothing to code-sign |
| [Desktop app](#desktop-app) | A real app window. Unsigned, so both systems ask you to confirm on first launch; Windows PCs with Smart App Control on need it switched off |

### Home Assistant add-on

1. Add this repository to your Home Assistant add-on store
2. Install the "Personal Finance Tracker" add-on
3. Configure the add-on options (optional)
4. Start the add-on
5. Open it from the **Finance** entry in the Home Assistant sidebar (the add-on
   is only reachable through Ingress, not on a port of its own)

## Run as a local server (Docker)

If you just want PriPerFin running on your own machine, this is the most
reliable option on Windows and macOS. Everything inside the container is Linux,
so **Windows Smart App Control and macOS Gatekeeper are not involved** — there
are no unsigned Windows or macOS binaries for them to object to.

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/)
(free for personal use). Then, from a copy of this repository:

```bash
docker compose up -d
```

Open <http://localhost:3000>.

On Apple silicon, point it at the arm64 image first:

```bash
PRIPERFIN_IMAGE=ghcr.io/jimartincorral/priperfin-aarch64:1.28.0 docker compose up -d
```

Your database and backups live in the `priperfin-data` Docker volume, so they
survive upgrades. To update, `docker compose pull && docker compose up -d`. To
stop it, `docker compose down` (this keeps the volume; `docker compose down -v`
would delete your data).

Trade-off: it runs in a browser tab rather than an app window, and it needs
Docker Desktop installed. In exchange there is nothing to code-sign and nothing
for Windows to block.

## Desktop App

Download the latest installer from the
[Releases page](https://github.com/jimartincorral/priperfin/releases/latest).
Home Assistant is not required, and nothing needs to be installed first — no
Node.js, no pnpm, no terminal.

| System | File |
| --- | --- |
| Windows 10/11 (64-bit) | `PriPerFin-Setup-<version>.exe` |
| macOS 11+ on Apple silicon (M1 and later) | `PriPerFin-<version>-arm64.dmg` |

The macOS installer is built separately and can arrive hours after a release, or
later when GitHub has no Mac free. The release says so until it is there; use the one
of an [earlier version](https://github.com/jimartincorral/priperfin/releases) until then.

Intel Macs are not currently covered. The Home Assistant add-on still works on
any machine that can reach your Home Assistant instance.

### First launch

The installers are **not code-signed**. That is deliberate: signing costs money
every year on both platforms, and PriPerFin is a free project. Windows and macOS
will therefore warn you before running it. Here is how to get past each warning.

#### Windows

**SmartScreen** — *"Windows protected your PC"*. This is the usual case. Click
**More info**, then **Run anyway**. You only need to do this once.

**Smart App Control** — *"Smart App Control has blocked this app"*. This is a
different, stricter feature, and it has **no "Run anyway" button**: it blocks
every app that isn't signed, and it checks again **every time the app starts**,
not just when you install it. So if your PC has it switched on, PriPerFin can
only run with Smart App Control switched **off — and left off**.

It is on by default only on some clean installs of Windows 11; PCs upgraded
from an older Windows usually have it off. To check or change it, open **Windows
Security → App & browser control → Smart App Control settings**.

> **Before you switch it off, check your Windows version** (press Win+R, type
> `winver`). On Windows 11 24H2 build 26100.8116, 25H2 build 26200.8116 and
> later, you can switch it back on whenever you like. On earlier builds,
> switching it off is **permanent** until you reset or reinstall Windows.

If you'd rather keep Smart App Control on, use the
[Docker option](#run-as-a-local-server-docker) instead. Clearing the file's
mark-of-the-web (`Unblock-File` in PowerShell) does not help — Smart App Control
judges the signature, not where the file came from.

#### macOS

Open the `.dmg` and drag **PriPerFin** into your **Applications** folder.

**macOS 15 Sequoia and later:**

1. Double-click **PriPerFin** in Applications. macOS blocks it, saying Apple
   could not verify it is free of malware. Click **Done**.
2. Open **System Settings → Privacy & Security** and scroll down to the
   message about PriPerFin.
3. Click **Open Anyway**, then enter your Mac's password.
4. Click **Open** in the confirmation that follows.

**macOS 14 Sonoma and earlier:** right-click (or Control-click) **PriPerFin** in
Applications, choose **Open**, then click **Open** again.

You only need to do this once per downloaded version. The app doesn't update
itself, so each new version you download asks again.

If macOS instead says the app *"is damaged and can't be opened"*, please
[open an issue](https://github.com/jimartincorral/priperfin/issues) — the build
is meant to prevent that. As a workaround, run this in Terminal and open the app
again:

```bash
xattr -dr com.apple.quarantine /Applications/PriPerFin.app
```

### Where your data lives

The desktop app keeps everything under your user account, so it survives
upgrades and is never written into the application folder:

| | Location |
| --- | --- |
| Windows | `%APPDATA%\desktop` |
| macOS | `~/Library/Application Support/desktop` |

The folder really is called `desktop`, not PriPerFin. The app menu has **Open
Data Folder**, **Open Backups Folder** and **Open Logs Folder** entries, so you
do not have to find it by hand. Inside it, `data/` holds the SQLite database,
`backups/` the backups and `logs/` the application logs. Uninstalling does not
delete this folder.

The app runs its own server on a loopback port that is chosen at startup, so it
never listens on your local network and does not conflict with a Home Assistant
add-on or a development server on port 3000.

## Recurring payments

The **Recurring** screen (on a phone, the line under the month on the Expenses
screen) follows bills and subscriptions:

- **Suggestions.** Payments that repeat in your transactions, weekly to yearly,
  are listed under *Found in your transactions*. **Track** the ones that are
  bills; **Not recurring** turns one down for good.
- **By hand.** Use **Add payment**, or open an expense on the Expenses screen
  and choose **Mark as recurring**.
- **Late.** A payment is only called late once a few days have passed *and* your
  transactions reach past them, so a bank that has not been synced does not
  raise false alarms. **Skip this one** if it will not come this time; **Mark as
  ended** if you cancelled it.
- **Price changes.** Shown with the old and the new price until you accept the
  new one. For bills that are different every time, such as electricity, tick
  *The amount changes from one payment to the next*.
- **Charged again.** One you marked as ended says so if it is charged later.
- **Save for it.** Makes a [savings goal](#saving-for-a-payment-you-know-is-coming)
  of a yearly or half-yearly one, and starts it again after each payment.

Payments are recognised by the words their description has in common, or by the
account they are paid to; **Edit** shows and changes the words. What is due next
also appears on the Expenses screen, and the Simulator has **Cancel a payment**
to see what you would save.

## Budgets

Set a budget on any expense category under **Categories**. A group's budget
covers all its subcategories. Expenses, Reports, Categories and the Home
Assistant sensors all show the same figures.

- **For each month or year.** A yearly budget suits insurance or holidays: every
  month shows what you have spent so far this year against the whole amount, so
  one large bill does not look like an overspent month.
- **Roll over to the next month.** Off unless you switch it on for a category.
  What is left is added to the next month and overspending is taken off, for as
  long as you like. **Start again from zero** drops the running balance from this
  month on.
- **Past months keep their own figures.** When you change an amount, PriPerFin
  asks whether it applies from this month, from next month, or to all months.
  Months from before version 1.35 have no history, so they use the budget you had
  when you updated until you change them.

In a year view, only the months that had a budget are compared, and it says how
many those were.

## Savings goals

Goals are filled from your **savings pot**. You can type its total in, or let it
follow your accounts: choose **Follow my savings accounts** on the **Goals**
screen (on a phone, tap **Saved so far** first) and tick the accounts you save
in. From then on their balance is the total.

- [Investments](#reports-over-time) can count as well. The total then goes up
  and down with what they are worth.
- Credit cards cannot be ticked, because what is owed on one is not savings.
- With nothing ticked, the total you typed in before is back.

**When new money arrives**, a card on Goals suggests how to divide it. The goal
with the nearest date is filled first, then the next one; goals without a date
come last. You can change every amount before you choose **Divide**. The same
suggestion is on the **Suggestions** screen. **Not now** puts it off until more
money arrives, or for 30 days. Less than 1 in your currency is not suggested.

**When you take money out**, your goals may hold more than you have saved. Goals
then says by how much. It never lowers a goal by itself.

### Whether your goals will be ready in time

When the pot follows your accounts, Goals also says how much really stays in
them, and what that means for each goal.

- **You save about … a month** is the average of the last six complete months:
  what you put in, less what you took out. **Month by month** shows each one.
  It needs three complete months, and leaves out the first one PriPerFin knows,
  which is seldom whole.
- **It is not lower because you paid for a goal.** What
  [these savings paid](#saving-for-a-payment-you-know-is-coming) is left out.
  Money moved from one of these accounts to another does not count either, and
  neither does an investment going up or down.
- **Each goal says when it will be full** if you go on like that, and how many
  months late that is. For the last payment of a loan or a bill, it says how
  much will be missing on that day.
- **When a goal will not be ready in time**, the card says how much a month
  would be enough for all of them.

It fills the goal with the nearest date first, as the suggestions do. So a goal
can be **On track** today and still not be ready, when earlier ones take the
money first. This only informs: it changes nothing.

### Saving for a payment you know is coming

A goal can follow the [larger last payment of a loan](#loans) or a yearly or
half-yearly [bill](#recurring-payments). It takes its amount and date from there
and changes with it.

- **Add it** with **Save for the last payment** on the loan, or with **Save for
  it** on the bill. The last payment of a loan and the bills that are large next
  to a normal month are also suggested.
- **When it is paid**, PriPerFin recognises the payment and asks whether these
  savings paid it. With **Yes, these savings** the amount leaves the goal. With
  **No, other money** the savings are free again, or stay for the next bill.
  Either way the goal is kept under **Paid**, at the bottom of Goals, where you
  can also take it back. The goal of a bill starts again for the next payment.
- **Your savings total** follows your bank. If you paid from your everyday
  account, the money counts as free savings until you move it there. A total you
  type in yourself goes down by the amount.
- **Stop following** on the goal keeps the amount and the date it has, and lets
  you change them.

## Reports over time

The switch at the top of **Reports** goes from **This period** to **Over time**.

- **Spending per month**, for everything or for the category you choose, with
  its average and, if it has a monthly budget, that budget as it was in each
  month. The current month is lighter and does not count in the average.
  [Exceptional payments](#exceptional-payments) are an outline on top of the rest of
  their month, and do not count in it either.
- **Net worth**: all accounts and investments, your
  [home and valuables](#loans-home-and-valuables), minus what is owed on credit
  cards and loans, at the end of each month and today. **Money only** leaves out
  the valuables and the loans. It always covers every account, also when you
  look at the spending of one.
- **Investments**: for a fund, shares or a pension plan that no bank sync
  reaches. Add it with the name your bank uses in the payments.
  - Type in what it is worth whenever you look it up. Between two values it
    moves with what you put in or take out.
  - Add the payments that went into it. PriPerFin suggests the ones that look
    like it, also on the **Suggestions** screen, and you can search for others.
    They stop counting as spending or income, as a transfer does, because the
    money is still yours. The Simulator leaves them out too.
  - With **Put in earlier** you add money that is not among your transactions.
  - Deleting an investment deletes its values. Its payments stay, and count as
    spending or income again.

Pointing at a month, tapping it or using the arrow keys shows its figures, and
**Show as a table** lists them all.

### Safety cushion

Below net worth, PriPerFin says how many months your savings would last if no
more money came in.

- **Living as you do now** divides your savings by what you spent on average in
  the last twelve complete months, so that yearly bills are in it. It needs three
  complete months, and leaves out the first one PriPerFin knows, which is seldom
  whole.
- **With only the essentials** counts the categories you tick under **Choose the
  essentials**. A subcategory you add later is as essential as the category it
  belongs to.
- **Your savings** are those of [Goals](#savings-goals), all of them, also what is
  meant for other goals. When they follow your accounts, a chart shows how the
  cushion changed. It uses the essentials you have ticked now for past months too.
- **Loan payments** count whole, not only their interest, and are always
  essential. Early repayments, the larger last payment of a loan, and money you
  save or invest do not count: they are not what a normal month costs. Neither do
  [exceptional payments](#exceptional-payments).

**Make it a goal** adds it to Goals. Choose the months to cover, and whether of
everything you spend or of the essentials. The amount follows your spending from
then on. You can also use a goal you already have: it keeps its name and what is
saved for it, and no longer has a date. **Stop following** on the goal keeps the
amount it has, and lets you change it.

## Loans, home and valuables

Both are under **Reports → Over time**, below the net worth chart.

### Loans

For a mortgage, a car loan or any other loan with a monthly payment that stays
the same until something changes (the *French* system, usual in Spain).

- **Add it** from the day you signed it, so your past net worth and payments are
  right, or from what you owe now if you do not have the first figures at hand.
  Use the name your bank writes in the payments.
- **A larger last payment**, common for cars, goes in under **The last payment is
  larger**. It counts as one of the payments: 48 a month and then the large one
  are 49. **Save for the last payment** makes a
  [savings goal](#saving-for-a-payment-you-know-is-coming) of it.
- **Fixed, variable or mixed rate.** For the last two, say when the first review
  is and how often it is reviewed after that. PriPerFin reminds you on Expenses
  two weeks before; type in the new rate and the payment is worked out again.
- **Payments.** PriPerFin suggests the ones that look like the loan's, also on
  the **Suggestions** screen. In a payment you add, **only the interest counts as
  spending**. The rest pays off your debt, so reports and budgets leave it out.
  Balances and the Simulator still use the whole payment, because all of it
  leaves your account. Switch on **Add new payments by itself**
  to have those with the same text added as they arrive; it is off until you do.
- **Early repayments.** PriPerFin recognises one among the loan's payments and
  among those that are not in it yet, and asks what it changed: **the payment
  goes down** or **the loan ends sooner**. For each it shows the payment and the
  end date, and which one fits what you have paid since. It asks on Expenses, on
  the loan and under **Suggestions**, and never adds one by itself. Until you
  answer, one that is already in the loan counts as ending it sooner, unless
  your later payments say otherwise. You can change your answer under **What has
  changed**.
- **What has changed.** Add an early repayment that is in none of your accounts, a
  new rate, or what the bank says you owe when its figure differs from the one
  here.
- **What if you repay early?** What you save by paying more once, every month, or
  up to a fixed sum a month, with a shorter loan or a lower payment. Nothing in
  it is saved.
- Deleting a loan leaves its payments in your accounts, and they count as
  spending in full again.

**Buying a home**, next to your loans, works out what you need to have saved: the
deposit, the tax of the region and the other costs. The taxes are the usual rates
of the Spanish regions. They change, and some depend on the price or on you, so
check them before you decide. Elsewhere, type in the tax yourself.

### Home and valuables

A home, a car or anything else of value, by what you type in now and then.

- With **Yours since** and **You paid** it counts in past months too. **Edit**
  corrects both.
- **Details** lists every value you typed in. The pencil corrects one, or its day.
- It can go up or down by a percentage a year after the last value you typed in,
  for example −15 for a car.
- When you sell it, type in a value of 0. Deleting it takes it out of the past as
  well.

### What it costs you

Under each home and car, **See what it costs you** opens what it cost on average
per month in the last twelve complete months, what that consists of, and each
calendar year.

- **Choose what belongs to it.** Tick whole categories, such as fuel or
  electricity, and single bills, such as the car's insurance when it shares a
  category with the home's. The likely ones are ticked the first time, from the
  kind of shop, the names you gave and what is booked next to its loan. You also
  find them under [Suggestions](#suggestions). Nothing counts until you save or
  accept.
- **One payment can be different.** Open it on **Expenses** and choose under **A
  cost of** what it belongs to, or **Nothing you own**. The cross next to a
  payment on the costs screen leaves it out as well. What you say about a payment
  comes first, then its loan, then its bill, and then its category.
- **What you paid for it is no cost**, because you have it now. PriPerFin asks
  about large payments from around the day it became yours.
- **The value it loses is a cost.** It comes from the values you typed in, or from
  the percentage a year. What it gains is shown apart and not taken off, because
  you only have it if you sell.
- **Of its loan only the interest is a cost.** The loan has to say what it paid
  for: open it and choose the home or car. **Leaves your accounts a month** shows
  what you really pay, with the whole loan payment and without the lost value.
  Early repayments are in neither.
- **Kilometres**, for a car and only if you like. Type in what the odometer says
  now and then. With two readings a month or more apart, you see what each
  kilometre costs, all in and for the categories you marked as fuel.

It starts with the first complete month PriPerFin knows, or with the day it became
yours. A few months can look dear when a yearly bill is among them.

### Keep or replace the car

On what your car costs you, **Compare with another car** puts it next to up to
three others: what each would cost on average per month, over the years you choose.

- **The other car.** Type in its price, its age, what it uses per 100 km and what
  you would borrow, with a larger last payment if the loan has one. Insurance,
  garage and the rest start with what yours really cost. Type over what would be
  different.
- **What each one costs** is fuel or charging, insurance and the rest, the interest
  of its loan, the value it loses and what changing costs: taxes and fees, the fee
  for paying your loan off early, and what you lose when you get less for yours
  than it is worth. What you pay for a car is not a cost by itself, because you
  have it then.
- **When.** Now, or any month of the next ten years. A later month counts your car
  until then and the other one for the years you chose, and compares that with
  keeping yours for all of that time. Now and the day of your loan's larger last
  payment are always shown as well.
- **Handing it back.** On the day of the last payment you can also give the car
  back instead of paying, if your contract allows it. PriPerFin says whether it
  should be worth more or less than you still owe then.
- **What you need on the day** is the price with taxes and fees, less the new loan
  and what yours brings after paying its loan off. **Save for it** makes it a goal.
- **What is assumed.** Without a figure of yours, a car loses value by its age, as
  in the table the Spanish tax office uses for used cars. Yours is as old as the
  time you have had it. Petrol, diesel and electricity start with about what they
  cost in Spain in December 2026. Prices stay as they are today, and what your
  savings would earn is left out. An older car usually needs more repairs: add
  them under **What yours will cost**.

It needs to know [what your car costs you](#what-it-costs-you) and how much you
drive a year, from the odometer or typed in. Mark the category of your fuel as fuel,
so that it is not counted for the other car as well.

## Cash

What you take out of a cash machine goes into a wallet, where you can say what it
went on. The first time, press **Where does your cash go?** below your accounts in
**Settings**, or accept the suggestion. From then on, a line on **Expenses** opens
it.

- **Set up a wallet.** One per person works best: choose the accounts and cards
  whose withdrawals go into it, and since when. PriPerFin recognises them by the
  code that banks give to cash machines. If yours does not send it, find one
  withdrawal under **Is one missing?** and add it. Once most of a payee's
  payments are in, new ones follow by themselves.
- **No total changes by itself.** Until you say what a withdrawal went on, it counts
  as spending in the month you took it out, in the category it had. On **Expenses**
  it is called **Cash not explained yet**.
- **Paid in cash** is for when you pay: an amount and a category are enough. It is
  taken from the newest withdrawal that is not explained yet, so what you enter
  today does not change an old month.
- **Say where it went** divides a whole withdrawal over one or more categories. What
  you leave over stays not explained.
- **Count it** when you like. What is still in the wallet is not spent, so it stops
  counting as spending. What should be there and is not shows as **Missing when you
  counted**, and you can say what that went on too.
- **If you pay more than you took out**, for example with cash you were given,
  PriPerFin adds the difference to the wallet. It does not count as income.
- **Cash you pay into the bank** can go out of the wallet in the same way: look for it
  under **Is one missing?**.
- **Remove the wallet** and its withdrawals count as they did before you had it. What
  you said they went on is deleted.

What is in a wallet counts in your net worth and in the balance of all accounts. A
wallet has no bank check and no starting balance: only what you count.

## Shops and people

Banks write a shop in capitals, with card numbers, codes and towns. PriPerFin shows
a name instead. The bank's own text is never changed: it stays on each payment, and
[search](#search) finds both.

- **Without doing anything,** codes, numbers and the words that your bank puts on
  most payments are left out, and capitals become ordinary letters. Which words those
  are comes from your own payments, so it gets better with more of them. It is only
  how it looks. Switch it off under **Settings → Shops and people**.
- **Give it a name** on any payment in **Expenses**, or in the list under
  **Settings → Shops and people**. All its payments then show that name, and new ones
  too. The form says which words in the bank's text it goes by, and how many payments
  that is. Fewer words take in more: `super sol` is all its shops, `super sol toledo`
  only one of them.
- **People and companies you transfer to** are recognised by their bank account as
  well, when your bank sends it, whatever the text says.
- **The same name twice** puts them together: name another payment **Super Sol** and
  it goes with the first.
- **A category**, if you like. New payments get it by themselves, unless one of your
  rules says otherwise. Those that have none can get it at once, which you can undo.
- **Its page** opens from a payment, from Reports or from the list: what it came to in
  all, per month and per year, how often you go, what you usually pay, how the bank
  writes it and every payment.
- **Where you paid most:** in **Reports → This period**, switch from **Categories** to
  **Shops and people**. The total is the same as that of your categories.
- **Remove the name** and its payments are shown as before you gave it. They keep their
  categories.

The bank check, the preview of a CSV import and the rule editor show the bank's own
text, because that is what they work with.

## Splitting payments

One payment can belong to several categories: a bill for mobile and internet, or a
supermarket where you also buy cleaning products. Open it on **Expenses** and press
**Split**.

- **Type an amount and choose a category** for each part. What is left goes to the
  part you did not fill in, so the sum is always right. A part can also have a note
  and a cost object. **Make it whole again** takes the split back.
- **Always divide such payments like this** makes a rule of it. For each part you choose
  what it is from then on: always the same amount, a percentage of the total, or what
  is left. One part always takes what is left. PriPerFin proposes the words in the
  bank's text that it goes by, and you can change them.
- **New payments** are then divided when they arrive. Under **Rules** you can have a
  rule suggest it each time instead, change its parts, or switch it off. A rule that
  gives a category and one that divides can both apply to the same payment.
- **An unusual amount is never divided without asking.** With a fixed amount in the
  rule, that is more than one and a half times what such a payment usually is, or less
  than two thirds of it; with only percentages, more than three times or less than a
  third. The payment stays whole and appears under [Suggestions](#suggestions), where
  you divide it, change the parts or leave it whole. A size you accepted once is not
  asked about again.
- **Earlier payments** are shown after you make or change such a rule, with how each
  one would be divided. Tick the ones you want, or none. This changes the categories of
  past months, not their totals. What you divided by hand is never touched. Later you
  find them with **Apply Rule** under **Rules**.

## Exceptional payments

A new sofa or a big repair is not something you pay every year, but an average treats it
as if you did. Open the payment on **Expenses** and tick **Exceptional**. You can also
do it when you add a payment by hand.

- **It still counts where it happened:** in its month, in your budgets and in
  [what your home or car costs](#what-it-costs-you). A budget says how much of the
  spending was exceptional.
- **It is left out of what is usual:** the averages in
  [Reports over time](#reports-over-time), suggested budgets, the
  [safety cushion](#safety-cushion), what you save per month on
  [Goals](#whether-your-goals-will-be-ready-in-time) and the forecast of the Simulator.
  Each of these says how much it left out, and **Show them** lists the payments. The
  monthly average of **This period** in Reports still divides everything by the months.
- **Money coming in** can be exceptional too, such as an inheritance or something you
  sold.
- **Only a part of it?** [Split](#splitting-payments) the payment and tick the part,
  under **Notes and exceptional parts**.
- **Loan payments, transfers** and what the app keeps in a [wallet](#cash) by itself
  cannot be marked. Early repayments of a loan are not in the averages anyway.
- **For Goals**, a payment from one of your savings accounts is left out whole. If you paid
  it from another account, what you took out of your savings that month or the month
  before counts as meant for it, as far as it is more than you usually take out.

[Suggestions](#suggestions) offers the likely ones, and **Only exceptional** under
[Search](#search) lists all you marked.

## Search

Finds any transaction, in all your years at once, and adds up what you paid each
year: everything you ever paid to one garage, for example.

- **Open it** with the magnifying glass on **Expenses** on a phone. On a computer,
  type in the search box on **Expenses** and press Enter, or choose **Search all
  years**.
- **What to type:** a shop, a category, an amount, a year, a word from your notes or
  the other party's bank account. With several words, all of them have to be in the
  transaction, in any order. Accents and capitals make no difference.
- **The total** takes off money that came back, such as a refund. Choose a year to
  list only that one.
- **Transfers between your accounts** are listed but not added up. A loan payment
  counts whole here, although only its interest is spending in your reports; the
  search says how much of the total that is. The same goes for money put into an
  investment.
- **A split transaction** counts only with the parts that match, unless you search
  for the transaction itself.
- **Only exceptional** lists the payments you marked as
  [exceptional](#exceptional-payments), with or without something to search for.
- **Open a result** to see or change it on **Expenses**, in its own month.

## Suggestions

PriPerFin looks at what you did before and proposes what to do next. It works
this out on your own installation: no data leaves it and no AI service is used.
**Nothing changes until you accept it.**

The **Suggestions** screen lists all of them; open it from the line on the
Expenses screen. Each one also appears where it belongs: on the transaction in
Expenses, and in a line at the top of **Rules** and **Categories**.

- **Transactions without a category.** The category you chose for the same
  payee, account, words or kind of shop before, with how often you did. Accept a
  payee's transactions together, or open the list and leave some out.
- **Rules.** A new rule when you keep making the same choice. For the rules you
  have: make one automatic when you always accept it, change one whose
  transactions you keep moving, and switch off one that has matched nothing for
  over a year. When you [split](#splitting-payments) a payment the same way three
  times, a rule that does it for you; when you keep correcting one, its new parts.
- **Payments to divide.** What one of your rules would divide but asks you about
  first, because the amount is unusual or the rule only suggests.
- **Exceptional payments.** Those that look like [an exception](#exceptional-payments):
  far larger than usual, to someone you hardly ever pay, and not at the same time a
  year before. It needs six complete months.
- **Budgets.** One where you spend regularly without a budget, a higher or lower
  amount when yours has not matched your spending for months, and a yearly budget
  for something you pay a few times a year. You choose whether it applies from
  this month or the next.
- **Categories.** One for a kind of spending that has none, a subcategory for a
  shop that is a large part of a category, and merging a subcategory you hardly
  use into its group. A merge cannot be undone.
- **Shops and people.** One [name](#shops-and-people) for a shop that your bank writes
  in several ways.
- **Investments.** A payment that looks like one into an
  [investment](#reports-over-time) you added.
- **Loans.** Payments that look like those of a
  [loan](#loans-home-and-valuables) you added, and what an early repayment
  changed.
- **Cash.** A [wallet](#cash), when you take out cash regularly and have none.
- **Home and valuables.** The categories and bills that probably belong to your
  home or car, to see [what it costs you](#what-it-costs-you).
- **Savings goals.** How to divide new savings, when your total
  [follows your accounts](#savings-goals); a goal for the
  [last payment of a loan or a large bill](#saving-for-a-payment-you-know-is-coming);
  and whether your savings paid it, once it is made.

**No, thanks** turns a suggestion down for good; a budget may be suggested again
after six months.

When you choose a category for a transaction, PriPerFin offers to give it to the
others from the same payee that have none.

## Home Assistant integration

Besides running as an add-on, PriPerFin can feed **entities** into Home
Assistant: one device per profile with sensors for uncategorized transactions,
pending rule suggestions, this month's income, expenses and net, the total
balance, net worth and one balance sensor per account, categories over budget and
budget remaining, savings goals (saved, left, behind schedule), the last bank sync, a
"bank consent expired" problem sensor and the days until the earliest consent
expires. For [recurring payments](#recurring-payments) there are the next bill,
what is still due this month, the monthly cost, late bills and a calendar. It
also fires a `priperfin_import` event whenever an import or bank sync brings in
new transactions, and a `priperfin_bill` event when a bill needs attention, so
automations can react.

The integration is a custom component installed through
[HACS](https://hacs.xyz). It polls the PriPerFin server with a read-only API
token; it never needs your PIN.

### Install

1. In HACS, open **Integrations → ⋮ → Custom repositories**, add
   `https://github.com/jimartincorral/priperfin` with category **Integration**,
   then install **PriPerFin** and restart Home Assistant.
2. In PriPerFin, open **Settings → Home Assistant**. Note the **address for the
   integration** shown there (for the add-on it looks like
   `http://xxxxxxxx-priperfin:3000`, reachable only from Home Assistant itself)
   and create an **API token**. Copy the token: it is shown once.
3. In Home Assistant, **Settings → Devices & services → Add integration →
   PriPerFin**, enter the address and the token. The device is named after the
   profile; repeat for other profiles with their own tokens.

Options (⚙ on the integration): refresh interval (default 60 s) and a currency
code override for the money sensors, which otherwise follow PriPerFin's
currency setting.

Running PriPerFin in Docker or as the desktop app instead of the add-on? The
integration works against any address Home Assistant can reach, for example
`http://your-computer:3000`. The Docker setup binds the port to the computer
itself by default, so publish it on your network first (see the comment in
`docker-compose.yml`).

### Entities

| Entity | Meaning |
| --- | --- |
| `sensor.<profile>_uncategorized_transactions` | Transactions with no category, or split with a part that has none (transfers excluded) |
| `sensor.<profile>_pending_rule_suggestions` | Rule suggestions waiting for a decision |
| `sensor.<profile>_income_this_month`, `..._expenses_this_month`, `..._net_this_month` | Same rules as the reports: transfers excluded, refunds netted, and only the interest of loan payments |
| `sensor.<profile>_total_balance` | All accounts together, minus what is owed on credit cards |
| `sensor.<profile>_<account>_balance` | The balance of one account; for a credit card, what is owed on it |
| `sensor.<profile>_net_worth` | The total balance plus the investments and what you own, minus what you owe on loans, split in the attributes `accounts`, `cards` (negative), `investments`, `no_account`, `valuables` and `loans` (negative) |
| `sensor.<profile>_categories_over_budget`, `..._budget_remaining` | Against this month's budgets, with what was carried over; a parent category counts its children's spend. Yearly budgets count as over budget once the year's amount is spent, but are not part of what remains this month |
| `sensor.<profile>_goals_saved`, `..._left_to_reach_goals`, `..._goals_behind_schedule` | As the Goals screen shows them |
| `sensor.<profile>_last_bank_sync`, `..._bank_consent_days_left`, `binary_sensor.<profile>_bank_consent_expired` | Bank sync state; unavailable until a bank is connected |
| `sensor.<profile>_last_import` | When the last import or sync ran, with `new_count` and `uncategorized_count` attributes |
| `sensor.<profile>_next_bill` | The day the next recurring payment is due, with `bill` and `amount` attributes |
| `sensor.<profile>_bills_due_this_month`, `..._recurring_payments_per_month` | What is still to be paid this month (`paid` has what already was), and what all of them cost per month with yearly bills spread out |
| `sensor.<profile>_late_bills` | How many are late, with their names in `bills` |
| `calendar.<profile>_bills` | Recurring payments as all-day events, with the amount in the description; those already paid start with ✓ |

The bill entities need PriPerFin 1.34 or later and net worth needs 1.38, with
valuables and loans from 1.40. They appear by themselves once it is updated.

### Events

`priperfin_import` fires after each import that added transactions, with
`profile_id`, `profile_name`, `at`, `new_count` and `uncategorized_count`.
Values arrive within one refresh interval of the import. Example automation:

```yaml
automation:
  - alias: Categorize new transactions
    triggers:
      - trigger: event
        event_type: priperfin_import
    conditions:
      - condition: template
        value_template: "{{ trigger.event.data.uncategorized_count | int > 0 }}"
    actions:
      - action: notify.mobile_app_phone
        data:
          message: >
            {{ trigger.event.data.uncategorized_count }} new transactions in
            PriPerFin need a category.
```

`priperfin_bill` fires once for each thing to know about a recurring payment,
with `profile_id`, `profile_name`, `kind`, `name`, `amount`, `previous_amount`
and `date`. `kind` is one of:

| `kind` | When |
| --- | --- |
| `due_soon` | It is due within 3 days |
| `late` | It should have been paid by now and has not been seen |
| `price_change` | It cost `amount` instead of `previous_amount` |
| `charged_again` | It was charged after you marked it as ended |

One raised while Home Assistant was off is sent when it is back.

```yaml
automation:
  - alias: Bills that need a look
    triggers:
      - trigger: event
        event_type: priperfin_bill
    actions:
      - action: notify.mobile_app_phone
        data:
          title: "{{ trigger.event.data.name }}"
          message: >
            {% set bill = trigger.event.data %}
            {% if bill.kind == 'due_soon' %}{{ bill.amount }} due on {{ bill.date }}
            {% elif bill.kind == 'late' %}Expected on {{ bill.date }}, not paid yet
            {% elif bill.kind == 'price_change' %}Now {{ bill.amount }}, was {{ bill.previous_amount }}
            {% else %}Charged {{ bill.amount }} on {{ bill.date }} after you ended it{% endif %}
```

### Signing in from the Home Assistant sidebar

When you open the add-on from the sidebar, PriPerFin knows which Home
Assistant user you are. In **Settings → Home Assistant**, switch on
*Pre-select this profile* and the sign-in screen will start on your profile
every time. The PIN is still required; this only saves picking the profile.

### Security notes

- A token can read that profile's summary and its recurring payments, and
  nothing else. Revoke it in
  Settings if it leaks; the integration then asks for a new one.
- Those two endpoints are the only part of the API reachable from Home
  Assistant Core without going through Ingress, and they always require the
  token.
- Each profile only sees its own figures and the backups made from it.

## Bank sync (Enable Banking)

PriPerFin can pull transactions straight from a European bank account through
[Enable Banking](https://enablebanking.com), an Open Banking (PSD2) aggregator.
It is optional: nothing in the app depends on it, and the CSV and OFX importers
keep working either way. It is read-only. PriPerFin can see balances and
transactions; it cannot move money.

### What you need

- A bank that Enable Banking supports. Their site lists the banks by country.
- A free account at Enable Banking and an **application** registered in the mode
  they offer for personal use, which they call *restricted production*. It only
  reads the bank accounts you link to it. The next section goes through it step
  by step, and so does the app, under **Settings → Automatic Bank
  Synchronization → Set up**.

Who needs one? Whoever does not want to link their accounts to somebody else's
application. See [Several people](#several-people).

### Getting an application

1. Open the [control panel](https://enablebanking.com/cp/applications) and sign
   in with your email. There is no password: they send you a link.
2. Under **API applications**, add a new one. Choose **Production**, and leave
   the private key to be generated in the browser.
3. Give it any name, and enter the **redirect URL** that PriPerFin shows you
   under **Set up**. It must match character for character. See
   [Choosing the redirect URL](#choosing-the-redirect-url).
4. If the form asks for a contact email, use yours. If it asks for privacy and
   terms pages, enter complete addresses starting with `https://`.
5. Press **Register**. The browser downloads a `.pem` file, your **private key**.
   Its name is the **Application ID**. Keep it safe; Enable Banking does not
   store it.
6. In the new application, choose **Activate by linking accounts**, pick your
   bank and sign in with your own bank login. Select every account, and repeat
   for each bank. PriPerFin can only read the accounts linked here.

The names in their control panel may differ a little.

### Setting it up

1. Open **Settings** and scroll to **Automatic Bank Synchronization**.
2. Click **Set up**, choose the `.pem` file, and click **Save**. The Application
   ID is filled in from the name of the file; if you renamed it, enter the ID
   yourself. The key is never shown again; to replace it, choose a new file.
   With several profiles, say whether the application is for yours alone or for
   all of them.
3. Click **+ Connect Bank**, pick the country and the bank, and click
   **Proceed to Bank Authentication**. You are sent to your bank's own login
   and second-factor screen to approve access. Inside Home Assistant this opens
   in a new window, because banks refuse to load inside the Home Assistant
   frame.
4. After approving, the bank sends you to the redirect URL with a `code` in
   the address. If that URL is PriPerFin's own Settings page, the connection
   completes by itself. Otherwise the browser may say that the page cannot be
   opened, which is expected: copy the full address from the address bar, go
   back to Settings, click **Paste Callback**, and paste it.
5. The bank now appears under **Connected Banks**, with its logo and the
   accounts it exposed, each marked as a current account, savings or card. For
   each one, choose the PriPerFin account it should feed. Or pick **+ New
   account** to create one named after the bank account. A card becomes a
   credit-card account, so its balance counts as money owed. If you link a card
   to an existing account that isn't a credit-card account, PriPerFin reminds
   you to change its type.

### Choosing the redirect URL

Enable Banking requires an HTTPS address, and PriPerFin only recognises the
code automatically when that address is its own Settings page. So:

- **Home Assistant with an HTTPS address** (Nabu Casa, a reverse proxy, or
  your own certificate): use the add-on's Settings page. Open Settings in the
  add-on, copy the address from the browser, and register that. The address
  contains the add-on's ingress path; if Home Assistant ever changes it, update
  the URL in both places.
- **Desktop app or Docker** (served over plain HTTP on your machine): register
  `https://localhost/priperfin`, which PriPerFin suggests. No page answers
  there; only the address with the `code` matters. After approving at the bank,
  copy that address and use **Paste Callback**. If Enable Banking refuses it,
  register any HTTPS page you control, even one that shows an error, and enter
  the same one in PriPerFin. Do not use `/api/bank-sync/callback`: that endpoint
  only accepts the code from the app itself, not a browser visit.

### Several people

An application only reads the accounts linked to it, so when someone connects
their bank through yours, only the accounts you both have show up. There are
three ways to solve it:

- **Their own PriPerFin.** Best for people outside your home. They install
  PriPerFin on their computer, or in their own Home Assistant, and get their own
  application. Nothing of theirs passes through you.
- **Their own application in your PriPerFin.** They get one as described above,
  sign in to their profile, click **Change** (or **Set up**) and choose **Only my
  profile**. Your banks are not affected. Their key and their transactions are
  then kept in your PriPerFin, so whoever runs it could get at them.
- **Your application.** They link their accounts to it in the control panel, see
  [An account is missing after connecting](#an-account-is-missing-after-connecting).
  Enable Banking offers this mode for one's own accounts, so check their terms
  first.

A bank stays with the application it was connected with. After switching to
their own, they click **Re-authenticate** to move a bank to it; linked accounts
and history are kept. **Use the shared one** goes back: PriPerFin then withdraws
the access of the banks connected with their own, and they have to be connected
again.

### How syncing works

- **Sync Now** on a connected bank, or **Sync Bank** on the Expenses screen,
  pulls new transactions for every linked account.
- **Daily automatic sync** runs once a day at 06:00 server time for every
  profile that has a linked account. It is on by default once credentials are
  saved and can be switched off in the same section.
- The **first sync** of an account fetches the last 90 days by default; choose
  30 to 730 days under *Initial sync historical lookback* before linking. If
  the account already holds imported transactions, the sync starts a week
  before the newest one instead, so the two overlap rather than leave a gap.
- **Later syncs** fetch from five days before the previous sync, and anything
  already stored is skipped, so re-syncing never duplicates a transaction.
- **Pending transactions come in tagged *Pending*.** A card payment your bank
  hasn't booked yet can still change amount (tips, exchange rates) or be
  cancelled. Each sync updates it. Once the bank books it, the same row
  becomes an ordinary transaction with the final amount and date, keeping any
  category you set. If the bank drops it, it is removed. Pending transactions
  count in your totals like any other, and the bank balance shown for a
  current account includes them so the two compare like for like. They are
  never paired as transfers automatically until booked. Cancelled and
  rejected transactions are never imported.
- **Transfers between your own accounts are paired automatically.** The bank
  reports the other side's IBAN. When money leaves one linked account for the
  IBAN of another linked account, the two movements are linked as one
  transfer, even if the receiving bank books it up to five days later.
  Movements to or from anyone else's IBAN are never paired as a transfer, even
  when an equal amount happens to arrive on another account the same day.
  Accounts that aren't linked to a bank have no known IBAN, so for them
  pairing still goes by amount and date.
- Imported rows are described by the other party: the shop or person paid on
  money going out, the payer on money coming in. Any further detail goes in the
  notes, and your categorisation rules run on them like on any other import.
- **Card payments carry a merchant category code** when the bank sends one: a
  four-digit code for the kind of shop (5411 supermarkets, 5541 fuel, 5812
  restaurants). It shows on the transaction. Rules can match on it, exactly or
  as a range (5811 to 5814 covers every kind of restaurant). Once five or more
  transactions with the same code sit almost all in one category, the rule
  suggestions offer a rule for it. Codes spread over several categories, such
  as 5999 (miscellaneous shops), are never suggested.

### Bank check

Every sync also brings the balance your bank reports. PriPerFin keeps one per
day and compares it with its own. While they match you hear nothing. When they
do not, a line on the Expenses screen leads to the **Bank check** screen, which
you can also open from the bank sync section in Settings.

It shows how much an account is off and since when, and lists what would
explain the exact amount:

- **The starting balance** was never set, or looks wrong. One button corrects it.
- **A payment that may be here twice**, for example typed in and then synced.
- **A payment you typed in** that your bank does not have.
- **A payment in another account**, or in none, that is exactly the missing
  amount. One button moves it.

When nothing explains it, it says what to look for and between which days.
Nothing changes until you choose it. **Leave this difference** silences one you
are happy with; you only hear about that account again if the amount changes.

- A payment your bank is still processing makes the two differ for a day or so,
  so a difference has to show up on two days before you are told. An account
  that never had a starting balance is reported at once.
- Some banks report what a card can still spend instead of what you owe. If the
  figures of a card have never matched, it is shown as one that cannot be
  compared.
- The screen also shows a bank that stopped answering, or whose access has ended
  or is about to.

### Consent expiry

Bank access under PSD2 is granted for a limited time. PriPerFin asks for the
longest your bank allows: **180 days** at many banks, **90 days** at others,
and 90 days when the bank doesn't say. The connection card shows when it ends.
It shows *Active*, then *Expiring Soon* during the last 14 days, then
*Expired*. An expired connection stops syncing and the Expenses screen warns
you. If you withdraw access from your bank's own app or website, the next sync
notices and asks you to connect again. Click
**Re-authenticate** to go through the bank approval again. The accounts you
linked are moved to the renewed connection automatically, matched by bank
account, and their history is kept. Connecting a second login at the same
bank (a joint or business account) adds a separate connection and leaves the
first one alone.
**Disconnect** withdraws PriPerFin's access at the bank and removes the
connection. The PriPerFin accounts and the transactions already imported stay.

### Where the credentials live, and what is not backed up

- The Application ID and the private key are stored in PriPerFin's database.
  The key is stored as you pasted it. Protect the database file as you would
  the key itself; on the desktop app it sits in the data folder listed under
  [Where your data lives](#where-your-data-lives).
- The credentials are shared by every profile on the same installation, except
  by those that entered their own. Nobody can see anyone else's in the app.
  Deleting a profile deletes its own. Bank connections and linked accounts
  belong to the profile that created them.
- **Backups do not include** the Enable Banking credentials or the bank
  connections. After restoring a backup on a new machine, enter the
  credentials and connect the banks again. The transactions themselves are in
  the backup.
- A profile with a connected bank can only ever read its own accounts.
- Banks limit how often PriPerFin may read an account while you're away
  (typically four times a day). The daily sync is one of those reads.
  **Sync Now** and **Sync Bank** send the bank your browser's address and
  name so the bank knows you started them. That way they don't count as reads
  while you're away. Some banks still count them, or reject the details and
  get a plain request instead, so there's no point clicking repeatedly.

### An account is missing after connecting

PriPerFin keeps every account the bank hands over; the list under **Connected
Banks** is exactly what Enable Banking returned. When one is missing, it was
left out before reaching PriPerFin:

- **Restricted production only reaches linked accounts.** An application in
  Enable Banking's personal-use mode can only read the accounts linked to it in
  the Enable Banking Control Panel, the ones you authorised there to activate
  it. Accounts of anyone else, or accounts you didn't tick at the time, are
  silently left out, even when the bank login can see them. This is typical
  in a household sharing one application: a partner's own accounts are
  missing while the joint ones, already linked, show up. Fix it in the
  Control Panel: open the application, link more accounts, and sign in at the
  bank with the login that owns them (for a partner, their own bank login),
  selecting every account. Then click **Re-authenticate** (or **+ Connect
  Bank** again) in PriPerFin so a new session picks them up. A partner can also
  use [an application of their own](#several-people).
- **The bank's own consent screen** may ask which accounts to share. Select
  them all.
- **Cards and savings** are separate products at some banks and may need to be
  ticked separately, in the bank's screen and in the Control Panel.

## Forgotten PIN

A PIN cannot be recovered: PriPerFin only stores a one-way hash of it. It can
be reset, though, by whoever runs PriPerFin, without losing any data:

- **Home Assistant add-on**: in the add-on's **Configuration** tab, enter the
  profile's name under **Reset PIN of profile** (`reset_pin_profile`), save
  and restart the add-on. The field empties itself once applied.
- **Desktop app**: **File → Reset a Profile's PIN…** (on macOS, in the
  **PriPerFin** menu), then pick the profile.
- **Docker**: set `PRIPERFIN_RESET_PIN_PROFILE` to the profile's name and
  restart the container. A value is applied once: while it stays set, later
  restarts leave the new PIN alone. Remove it afterwards, so that the same
  profile can be reset again some day.

The profile's old PIN stops working and anyone signed in to it is signed out.
The next time someone picks that profile on the sign-in screen, they are asked
to choose a new PIN, and are then signed in. Everything else stays as it was:
data, bank connections, Home Assistant API tokens and the Home Assistant user
link. Until the new PIN is chosen, anyone who can open the sign-in screen can
choose it, so finish the reset straight away. The name is matched ignoring
upper and lower case; the add-on log says which profile was reset, or lists
the profile names if none matched.

## Backups

PriPerFin makes a backup of each profile once a day while it is running, and
keeps the last fourteen of them. If it was off all day, it makes one soon after
it starts. They are in the backup folder next to the ones you make yourself,
which are never deleted.

In **Settings**, in the backup section, you can restore or download one, or switch
them off. The ones already there stay when you do.

Automatic backups are encrypted only if `backup_encryption_key` is set. They are
on the same computer as your data, so copy one elsewhere now and then, or include
the backup folder in what you already back up.

## Configuration

### Options

- **database_path**: Path to the SQLite database file (default: `file:/data/priperfin.db`)
- **backup_dir**: Directory for storing backups (default: `/backup/priperfin`)
- **backup_encryption_key**: 32-character key for encrypting backups (optional)
- **reset_pin_profile**: name of a profile whose forgotten PIN to reset at the
  next start (optional; empties itself). See [Forgotten PIN](#forgotten-pin)

### Example Configuration

```yaml
database_path: "file:/data/priperfin.db"
backup_dir: "/backup/priperfin"
backup_encryption_key: "YourSuperSecretKeyForBackup12398"
```

## Development

### Prerequisites

- Node.js 20+
- pnpm

### Running Locally (Simplified)

We provide helper scripts to automatically install, build, and run the application locally without needing to manually run multiple commands.

**Linux / macOS:**
```bash
./start-local.sh
```

**Windows:**
```cmd
start-local.bat
```

This will start the application at `http://localhost:3000`.

### Running Locally (Manual)

1. Clone the repository
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Initialize the database (SQLite):
   - Ensure `apps/api/.env` exists (copy from `.env.example`):
     ```bash
     cp apps/api/.env.example apps/api/.env
     ```
   - Run push:
     ```bash
     pnpm db:push
     ```
4. Start the development server:
   ```bash
   pnpm dev
   ```
   - Web App: http://localhost:5173
   - API: http://localhost:3000

## Support

For issues and feature requests, please visit the GitHub repository.

## License

This project is licensed under the Apache License, Version 2.0. See the [LICENSE](LICENSE) file for details.
