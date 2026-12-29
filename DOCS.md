# Configuration

## Database Path

The `database_path` option specifies where the SQLite database file is stored. The default location is `/data/priperfin.db`, which persists across add-on restarts.

**Default**: `file:/data/priperfin.db`

## Backup Directory

The `backup_dir` option specifies where backup files are stored. PriPerFin makes one a day for each profile and keeps the last fourteen; you can also create them through the web interface.

**Default**: `/backup/priperfin`

**Note**: Make sure this directory is mapped to a persistent location in your Home Assistant setup.

## Backup Encryption Key

The `backup_encryption_key` is an optional 32-character string used to encrypt your backups. If not provided, backups will be stored unencrypted.

**Important**: 
- The key must be exactly 32 characters long
- Keep this key safe - you'll need it to restore encrypted backups
- If you lose the key, encrypted backups cannot be restored

**Example**: `YourSuperSecretKeyForBackup12398`

## Reset PIN of profile

`reset_pin_profile` is for a forgotten PIN, which cannot be recovered. Enter
the profile's name (upper or lower case does not matter), save and restart the
add-on. The profile's old PIN stops working and anyone signed in to it is
signed out. The next person to pick that profile on the sign-in screen chooses
a new PIN. Its data, bank connections and Home Assistant tokens are kept. The
option empties itself once applied; the log says which profile was reset, or
lists the profile names if none matched. Choose the new PIN straight away:
until then, anyone who can open PriPerFin can choose it.

---

# Usage

## Accessing the Web Interface

Once the add-on is running, click the "Open Web UI" button in the Home Assistant add-on page or access it via the sidebar if you enabled the "Show in sidebar" option.

**Note:** Direct port access (port 3000) is disabled for security reasons. You must use the Home Assistant Ingress interface.

## Managing Transactions

### Adding Expenses
1. Navigate to the "Expenses" tab
2. Click "Add Transaction"
3. Fill in the date, amount, description, and category
4. Optionally add notes
5. Click "Save"

### Finding a Transaction

On a phone, tap the magnifying glass on **Expenses**. On a computer, type in the
search box there and press Enter, or choose **Search all years**. It looks in all
your years at once, by shop, category, amount, year or note, and shows the total
of each year.

### Giving a Shop or Person a Name

PriPerFin leaves out the codes and card numbers your bank puts around a name. To
choose the name yourself, open a payment on **Expenses** and press **Give it a name**.
All its payments show it from then on, also new ones, and the bank's own text stays on
each payment. All names are under **Settings → Shops and people**, where you can also
switch the tidying off. In **Reports**, **Shops and people** shows where you paid most.
Full guide in the [README](https://github.com/jimartincorral/priperfin#shops-and-people).

### Where Your Cash Went

Press **Where does your cash go?** below your accounts in **Settings** and set up a
wallet for each person, with the accounts and cards that fill it. From then on, a
line on **Expenses** opens it. What you take out goes in by itself and still counts
as spending in that month. Say what it went on with **Paid in cash**
when you pay, or with **Say where it went** for a whole withdrawal. Count your wallet
now and then: what is still in it does not count as spending. Full guide in the
[README](https://github.com/jimartincorral/priperfin#cash).

### Importing from CSV
1. Go to the "Expenses" tab
2. Click "Import CSV"
3. Select your CSV file (format: date, amount, description)
4. Review and confirm the import

## Setting Savings Goals

1. Navigate to the "Goals" tab
2. Click "Add Goal"
3. Enter the goal name, target amount, and target date
4. Optionally set a start date
5. Track progress as you save

To keep your savings total up to date by itself, choose "Follow my savings
accounts" and tick the accounts you save in. When new money arrives, PriPerFin
suggests how to divide it between your goals; nothing changes until you accept.
It also shows how much you really save per month, and whether each goal will be
ready in time if you go on like that.

A goal can also follow the larger last payment of a loan, or a yearly bill: press
"Save for the last payment" on the loan or "Save for it" on the bill. When it is
paid, PriPerFin asks whether these savings paid it.

## Viewing Reports

The "Reports" tab provides:
- **Breakdown**: where the money went, per category, down to the transactions behind it
- **Budget**: what each category has spent against its budget
- **Funding**: credit-card spending by who it belongs to (cost objects)

Pick a month, a year, a range of dates or everything, and switch on the monthly
average to compare periods of different length.

**Over time**, at the top, shows how things go from month to month instead: the
spending of any category with its average and budget, your net worth, and
investments that bank sync cannot reach. For those you type in the value now and
then, and the money you put in stops counting as spending.

The **safety cushion**, below net worth, says how many months your savings would
last if no more money came in, living as you do now and with only the essentials.
You can make it a goal whose amount follows what you spend.

Below them you can add your **loans**, such as a mortgage, and your **home and
valuables**. Net worth then counts both. Of each loan payment you add, only the
interest counts as spending, because the rest pays off your debt. For each loan
you see what you still owe, when it ends and what repaying early would save.
PriPerFin recognises an early repayment and asks whether it lowered the payment or
the time left. **Buying a home** works out what you need to have saved.

For your home and your car, **See what it costs you** adds up everything you spend
on it, the interest of its loan and the value it loses, per month and per year.
You choose once which categories and bills belong to it; the likely ones are
suggested. For a car you can also type in the kilometres now and then to see what
each one costs. **Compare with another car** then says what keeping yours would
cost next to up to three others, now or in a later month. Full guide in the
[README](https://github.com/jimartincorral/priperfin#loans-home-and-valuables).

## Splitting payments

**Split** on a transaction divides it over several categories. Tick **Always divide
such payments like this** and new ones are divided by themselves: each part is a
fixed amount, a percentage or what is left. An unusual amount is never divided
without asking you; it waits under **Suggestions**. Full guide in the
[README](https://github.com/jimartincorral/priperfin#splitting-payments).

## Exceptional payments

Tick **Exceptional** on a payment such as a new sofa or a big repair. It still counts
in its month and its budget, but your averages, suggested budgets, safety cushion,
savings per month and the Simulator leave it out, and say how much that is. The likely
ones are suggested. Full guide in the
[README](https://github.com/jimartincorral/priperfin#exceptional-payments).

## Home Assistant entities (optional)

A companion integration, installed through HACS, turns each PriPerFin profile
into a Home Assistant device with sensors (uncategorized transactions, this
month's totals, balances, net worth, budgets, goals, bank sync state) and fires a
`priperfin_import` event when an import adds transactions. In the add-on, open
**Settings → Home Assistant** to see the address to enter and to create the
API token the integration uses. The same page lets you pre-select your profile
on the sign-in screen when you open the add-on from the sidebar; the PIN is
still required. Full guide in the
[README](https://github.com/jimartincorral/priperfin#home-assistant-integration).

## Bank Synchronization (optional)

PriPerFin can import transactions directly from a European bank through
[Enable Banking](https://enablebanking.com), an Open Banking (PSD2) service.
Access is read-only: the add-on can see balances and transactions, never move
money.

You need a free Enable Banking account with an application registered in their
personal-use ("restricted production") mode. In the add-on, open **Settings →
Automatic Bank Synchronization → Set up**: it explains how to get one step by
step, and is where you enter it. Then use **+ Connect Bank** to approve access at
your bank (this opens in a new window, as banks refuse to load inside the Home
Assistant frame) and link each discovered account to a PriPerFin account.

The redirect URL must be HTTPS. If your Home Assistant is reachable over HTTPS,
register the add-on's own Settings page: the connection then completes by
itself when the bank sends you back. Otherwise register the address PriPerFin
suggests, `https://localhost/priperfin`, and use **Paste Callback** in Settings
with the address the bank returned you to.

An application only reads the bank accounts linked to it. All profiles share
one, and a profile can also have its own, for people who do not share yours:
sign in to that profile, click **Change** and choose **Only my profile**.

Bank access is granted for 90 days; the connection card shows when it is
expiring and **Re-authenticate** renews it. A daily sync runs at 06:00 and
**Sync Now** fetches on demand; transactions already stored are never
duplicated. The credentials are kept in the add-on's database and are **not**
part of backups, so after a restore they must be entered again and the banks
reconnected.

After each sync PriPerFin compares every linked account with the balance your
bank reports. If one does not match, or a bank stops answering, the Expenses
screen says so and leads to **Bank check**, which shows how much is off, since
when and what would explain it.

The full guide, including how to choose the redirect URL for each way of
running PriPerFin, is in the
[README](https://github.com/jimartincorral/priperfin#bank-sync-enable-banking).

## Backup and Restore

### Automatic backups
PriPerFin makes a backup of each profile once a day and keeps the last fourteen.
Restore or download one, or switch them off, in Settings. Backups you make
yourself are never deleted.

### Creating a Backup
1. Go to Settings
2. Click "Create Backup"
3. The backup file will be saved to your configured backup directory

### Restoring from Backup
1. Go to Settings
2. Click "Restore from Backup"
3. Select the backup file
4. Confirm the restoration (this will overwrite current data)

---

# Troubleshooting

## Forgotten PIN

Use the `reset_pin_profile` option described under Configuration.

## A bank account is missing after connecting

Enable Banking's personal-use ("restricted production") mode only returns
accounts linked to the application in the Enable Banking Control Panel. A
partner's own accounts, for instance, are missing until they are linked there
with that person's bank login. Link them, then **Re-authenticate** the bank in
PriPerFin. Or let that person set up an application of their own, from their
profile. The README's bank sync guide has the details.

## Add-on won't start

- Check the add-on logs for error messages
- Verify the `database_path` is writable
- Ensure the `backup_encryption_key` is exactly 32 characters (if provided)

## Cannot access web interface

- Verify the add-on is running
- Check that port 3000 is not being used by another service
- Try accessing via IP address instead of hostname

## Backup fails

- Verify the `backup_dir` exists and is writable
- Check available disk space
- Review add-on logs for specific error messages

## Database errors

- The database file may be corrupted
- Try restoring from a backup
- As a last resort, delete the database file (data will be lost) and restart the add-on

---

# Security

This add-on uses Home Assistant Ingress for secure access. Ingress provides:

- **Authentication**: Access is restricted to logged-in Home Assistant users
- **Encryption**: Traffic is encrypted when using HTTPS with Home Assistant
- **Network Isolation**: The add-on only accepts connections from the Home Assistant Ingress gateway

**Important**: Direct port access has been disabled for security. Always access the add-on through the Home Assistant UI via the sidebar panel or "Open Web UI" button.

## AppArmor

This add-on includes a custom AppArmor profile that restricts:
- File system access (only /data and /backup directories)
- Network capabilities (HTTP server only)
- System resource access

The AppArmor profile provides defense-in-depth security. You can view the profile in the `apparmor.txt` file in the add-on repository.

## Backup Encryption

Backups can optionally be encrypted with AES-256-CBC encryption. To enable:

1. Generate a strong random key (32+ characters recommended)
2. Add the key to the "Backup Encryption Key" configuration option
3. **Keep this key safe!** You'll need it to restore encrypted backups

Without the encryption key, encrypted backups cannot be restored.

---

# License

This add-on is licensed under the Apache License 2.0. See the [LICENSE](https://github.com/jimartincorral/priperfin/blob/master/LICENSE) file for details.

Copyright 2025 PriPerFin Contributors

---

# Support

For issues, questions, or feature requests:

- **GitHub Issues**: [https://github.com/jimartincorral/priperfin/issues](https://github.com/jimartincorral/priperfin/issues)
- **Discussions**: [https://github.com/jimartincorral/priperfin/discussions](https://github.com/jimartincorral/priperfin/discussions)

When reporting issues, please include:
- Add-on version (check the Info tab)
- Home Assistant version
- Architecture (amd64, aarch64)
- Relevant log entries (check the Log tab)
