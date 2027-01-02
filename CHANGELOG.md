# Changelog

## v1.54.0 - 2027-01-02

Safer inside, and long lists are quick.

- **A year on one screen opens at once.** On a computer, **Expenses** now only draws the payments you can see and follows as you scroll. That makes the biggest difference for **All time**. In lists of more than 200 payments, search with **Search transactions**: your browser's own page search only finds what is drawn.
- **Your notes and payments stay out of the add-on log.** They could end up there when you saved or imported something, or when something went wrong.
- **Libraries updated.** Those that handle backups, uploads and requests had known security problems. Backups you already have can still be restored, also those with a password.
- **Clearer messages.** When something you enter isn't right, such as a month that doesn't exist, the app says so instead of “Internal server error”.
- **Emojis come with the app.** The list to pick an icon for a category came from another server and stayed empty without internet.

## v1.53.0 - 2027-01-01

Editing is instant, and the app opens without waiting for the internet.

- **Edits show right away.** Pick a category, delete a payment or change several at once, and **Expenses** shows it immediately and saves it in the background. If it can't be saved, it goes back to what it was and tells you. Suggestions and the side panels follow once you pause for three seconds.
- **The list stays where it is** after you add, split or import something, instead of disappearing until it has loaded again.
- **Fonts and icons come with the app.** They used to come from Google, and the screen stayed blank until Google answered. Now nothing is loaded from there, and the icons are about an eighth of the size.
- **Goals, Reports, the Simulator and what your home and car cost** open faster when nothing has changed since last time.
- **Long lists are lighter.** A year of transactions is about a quarter of the size it was.
- **Corrected:** after you changed an amount in **Expenses**, the balance only followed once you opened the screen again.
- **Corrected:** the add-on log no longer contains the details of each request for a file, which could include session cookies.

## v1.52.1 - 2027-01-01

PriPerFin is fast again. The last updates had made it slow, most of all on a small Home Assistant device and with years of transactions.

- **Expenses opens right away.** Your transactions come first. Suggestions, upcoming payments and the rest follow, and no longer keep them waiting.
- **The Home Assistant integration no longer slows the app down.** Every minute it had everything worked out again. Now that only happens when something changed.
- **Split payments no longer slow everything down.** The more of them you had, the slower it got.
- **Corrected:** under **Reports**, **Shops and people** did not work for a whole year. Now it does.

## v1.52.0 - 2026-12-29

A new sofa no longer looks like something you buy every year. Mark a payment as **exceptional** and it still counts in its month, but not in your averages.

- **Tick Exceptional** on a payment under **Expenses**, or when you add one. It works for money coming in too, such as an inheritance. In a split payment you mark only the part it is about.
- **Left out of what is usual:** the averages under **Reports → Over time**, suggested budgets, the safety cushion, what you save per month on **Goals**, and the forecast of the **Simulator**. Each of them says how much it left out and shows you which payments those are.
- **Still in what really happened:** the month itself, your budgets and what your home and car cost. A budget says how much of the spending was exceptional.
- **In the chart of your spending**, the exceptional part of a month is an outline on top of the rest.
- **PriPerFin suggests the likely ones:** payments far larger than usual, to someone you hardly ever pay, that don't come back every year. Nothing is marked until you accept.
- **Under Search**, **Only exceptional** lists them all, with what they came to.
- **Mac installer:** it is now built separately and added to the release by itself, because GitHub often has no Mac free. The release says so until it is there.

## v1.51.0 - 2026-12-29

Payments that divide themselves. A bill that is part mobile and part internet no longer has to be split by hand each month.

- **Always divide such payments like this.** Tick it when you split a payment. Each part is a fixed amount, a percentage or what is left, for example mobile always 30 and internet the rest, or 20 % cleaning and the rest food. One part always takes the rest, so the sum is always right.
- **Unusual amounts wait for you.** When a payment is far from what that rule usually divides, or its fixed amounts leave nothing for the rest, it stays whole. Under **Suggestions** you divide it, change the parts, or leave it whole.
- **Earlier payments, if you want.** You see how each one would be divided and tick the ones you want. The totals of past months stay the same, only the categories change. What you divided by hand is never touched, and you can undo it.
- **PriPerFin notices** when you keep splitting a payment the same way and offers a rule, or offers to change the rule when you keep correcting it.
- **Under Rules**, a rule can now give a category or divide over several. It can do so by itself or suggest it each time, like any other rule.
- **A clearer split window.** You type amounts without a minus sign, and what is left goes to the other part by itself. **Make it whole again** undoes a split.
- **Corrected:** choosing a category on **Expenses** now also finds split payments with a part in it, and split payments no longer count as uncategorised when all their parts have a category.

## v1.50.1 - 2026-12-29

- **Corrected in the desktop app:** **Set balance from here**, on a transaction in **Expenses**, did nothing. It now opens a small window of its own, everywhere, which says which transaction it is about and what is worked out from the balance you type in.

## v1.50.0 - 2026-12-29

Names you can read. Banks write a shop in capitals, with codes and towns. PriPerFin now shows its name.

- **Tidier from the start.** Codes, card numbers and the words your bank puts on most payments are left out: “COMPRA TARJ. 4821XXXX SUPER SOL 0231” reads **Super Sol**. It is only how it looks. The bank's own text stays on every payment, search finds both, and you can switch it off under **Settings → Shops and people**.
- **Give it a name once.** Press **Give it a name** on any payment in **Expenses**. You see that name everywhere, also for new payments. It works for shops, companies and people. When your bank sends the other party's account number, they are recognised by it, whatever the text says.
- **PriPerFin suggests names** when the same shop is written in several ways, for example in two towns. Nothing changes until you accept.
- **A category with the name**, if you like. New payments there get it by themselves, and it is offered for the ones that have none. Your own rules still come first.
- **A page for each.** Press a shop, or **All from …** on a payment: what you paid per month and year, how often you go, what you usually pay, and every payment.
- **Where you paid most.** In **Reports**, switch from **Categories** to **Shops and people** to see it for any period.
- **Corrected on phones:** the field for the name of a suggested category was too small to read.

## v1.49.0 - 2026-12-29

Everyone can now connect their own banks, each with their own Enable Banking application.

- **An application for each profile.** Until now all profiles shared one, which only reads the bank accounts linked to it. That is why, when someone else connected their bank, only your joint accounts appeared. Now they can enter their own: in their profile, open **Settings → Bank sync**, press **Change** and choose **Only my profile**. Your banks are not affected.
- **How to get one, step by step**, right where you enter it, in English and Spanish. Choose the key file you downloaded and PriPerFin fills in the Application ID by itself.
- **No web page needed.** When PriPerFin is not opened over HTTPS, as in the desktop app, it suggests an address you can register. Copy it back when your bank has finished.
- **Is an account missing?** Below your connected banks you can now read why, and what to do.
- **Corrected in the desktop app:** **Paste Callback** did nothing, so no bank could be connected.

## v1.48.0 - 2026-12-29

Where does your cash go? What you take out of a cash machine is no longer one expense that nobody can explain.

- **A wallet for each of you.** Accept the suggestion, or press **Where does your cash go?** below your accounts in **Settings**, and say which accounts and cards fill each wallet. PriPerFin finds the withdrawals it already has. Accept once, and new ones go in by themselves. You can take any of them out again.
- **No total changes by itself.** Cash counts as spending in the month you took it out, as before, under **Cash not explained yet**. When you say what it went on, that part moves to its category.
- **When you pay:** press **Paid in cash** on **Expenses**, type the amount and choose the category. What you pay often is one tap away.
- **Or now and then:** press **Say where it went** on a withdrawal and divide it, for example into market and cleaning. **Same as last time** fills in what you chose before.
- **What is still in your pocket is not spent.** Count your wallet when you like. What is left in it stops counting as spending, and what is missing shows as not explained.
- **See where it went:** the cash of the last twelve months by category, and how much nobody explained.
- To have your bank's withdrawals counted as before, remove the wallet: everything goes back to how it was.

## v1.47.0 - 2026-12-29

Keep your car, or replace it? PriPerFin now compares what each choice would really cost you.

- **Your car next to up to three others.** Open **See what it costs you** on your car and press **Compare with another car**. For each one you see what it costs a month: fuel or charging, insurance and the rest, interest, the value it loses and the costs of changing. PriPerFin says which costs least, and after how many years.
- **Your own figures to start with.** What yours really cost you is already filled in for the other car too. You type in its price, its loan and what it uses, and change what would be different, for example with a quote for the insurance. Each figure that PriPerFin fills in says where it comes from.
- **Now, or in any month of the next ten years.** You always see what replacing it now would cost, and what waiting until the larger last payment of its loan would. For that day you can also choose to hand the car back, if your contract allows it.
- **What you need on the day**, after selling yours and paying off its loan. **Save for it** makes that a goal with its amount and date.
- **It remembers the cars you compare**, and they are part of your backups. Your own car's figures stay up to date, so the comparison is still right weeks later.

## v1.46.0 - 2026-12-29

What do your home and your car really cost you? PriPerFin now adds it all up.

- **The cost of each, a month and a year.** Under **Reports → Over time → Home and valuables**, press **See what it costs you**. It adds up what you spent on it over the last twelve complete months, the interest of its loan and the value it lost, and shows what the total consists of and how each year compares.
- **You say once what belongs to it.** Tick whole categories, such as fuel, or a single bill, such as the car's insurance when it shares a category with the home's. PriPerFin suggests the likely ones, also under **Suggestions**, and nothing counts until you accept.
- **One payment can be different.** On **Expenses**, **A cost of** says for that payment alone what it belongs to, or that it belongs to nothing you own. PriPerFin asks about large payments from around the day you bought it, because what was part of the price is not a cost.
- **What it loses in value counts, what it gains does not.** A gain is shown apart, because you only have it if you sell.
- **Of the loan, only the interest is a cost.** What really leaves your accounts each month, with the whole loan payment in it, is shown next to it.
- **What each kilometre costs**, if you like. Type in what the odometer says now and then. With two readings a month or more apart you see the cost per kilometre, all in and for fuel alone.
- **Corrected on narrow phones:** the **Save** button of a transaction no longer sticks out of the screen.

## v1.45.0 - 2026-12-29

How long would your savings last if no more money came in? Reports now says so, and can turn it into a goal.

- **Safety cushion**, in **Reports → Over time**: how many months your savings cover, living as you do now. It uses what you really spent on average over the last twelve months, so yearly bills are in it. It needs three complete months.
- **With only the essentials.** Press **Choose the essentials** and tick what you would still pay, such as your home, food and insurance. You then see both figures side by side.
- **How it changed**, month by month, when your savings total follows your accounts. With a total you type in, you see today's figure.
- **Loan payments count whole**, not only their interest, because the bank asks for all of it. Early repayments and money you save or invest do not count.
- **Make it a goal.** Choose how many months to cover, of everything you spend or only the essentials. The amount then goes up and down with your spending. It can be a new goal or one you already have. **Stop following** on the goal keeps the amount it has.

## v1.44.0 - 2026-12-29

Goals now says whether you will be ready in time, from what you really save.

- **How much you really save.** When your savings total follows your accounts, **Goals** shows the average of what stayed in them over the last six complete months. Press **Month by month** to see each one. It needs three complete months.
- **When each goal will be full** at that pace, and how many months late. For the last payment of a loan or a bill, it says how much will be missing on the day.
- **How much would be enough.** When a goal will not be ready in time, PriPerFin says how much a month would be enough for all of them, filling the nearest date first.
- **Paying for a goal does not count as saving less**, and neither does moving money between your savings accounts.
- **Already covered?** A goal that your undivided savings can fill says so.
- This only informs. If you type your savings total in yourself, nothing changes: choose **Follow my savings accounts** on **Goals** to use it.

## v1.43.0 - 2026-12-29

Search all your years at once, and see what each one came to.

- **Search every year.** Type a shop, a category, an amount or a year, for example everything you ever paid to one garage. On a phone, tap the magnifying glass on **Expenses**. On a computer, type in the search box there and press Enter, or choose **Search all years**.
- **The total, and a total per year.** Money that came back, such as a refund, is taken off. Choose a year to list only that one.
- **Several words narrow it down.** All of them have to be in the transaction, in any order: "garage 2024" finds what you paid the garage in 2024. Accents and capitals make no difference.
- **Open a result** to see or change it on **Expenses**, in its own month. Going back returns you to the search.
- **Transfers between your accounts** are listed but not added up. When part of the total paid off a loan or went into an investment, the search says how much.
- **Changed on phones:** the magnifying glass used to search only the period on screen. It now searches everything.

## v1.42.0 - 2026-12-29

Savings goals for payments you know are coming: the last payment of a car, or a large yearly bill.

- **Save for the larger last payment of a loan.** Press **Save for the last payment** on the loan, or accept it under **Suggestions**. The goal takes its amount and date from the loan and moves with it, for example when an early repayment makes the loan end sooner.
- **Save for a yearly or half-yearly bill**, such as insurance or property tax. Open it under **Recurring** and press **Save for it**. The larger ones are suggested. After each payment the goal starts again for the next one.
- **When the payment is made, PriPerFin asks** whether these savings paid it. If so, the amount leaves the goal. If not, the savings are free for other goals, or stay for the next bill. Nothing changes until you answer, and you can undo it.
- **Paid goals stay on record.** They move to **Paid**, folded at the bottom of **Goals**, with the date and the amount.
- They share new savings like any other goal, the nearest date first. To set the amount or the date yourself, choose **Stop following** on the goal.
- **Corrected on phones:** a goal opened with its top out of view when you had scrolled down the list. It now opens at the top, and going back returns you to where you were.

## v1.41.0 - 2026-12-29

Early repayments that PriPerFin recognises by itself, loans with a larger last payment, and a home you can correct.

- **Early repayments of a loan are recognised.** PriPerFin finds them among the payments of a loan and among those not in it yet, and asks what each one changed: **the payment goes down** or **the loan ends sooner**. It shows what the payment and the end date would be, and says which one fits what you have paid since. You find the question on **Expenses**, on the loan and under **Suggestions**.
- **Early repayments you already added are asked about too.** Until now they were treated as ordinary payments, so the monthly payment never changed. What you owe, the interest and your spending are worked out again when you update, so past figures may change a little.
- **Changed your mind?** Under **What has changed**, each early repayment can be switched between a lower payment and ending sooner. When you type one in by hand, you now have to choose; before, ending sooner was already filled in.
- **A larger last payment**, common for cars. Say how much it is when you add or edit a loan, and the monthly payment, the interest and what you owe take it into account.
- **Correct your home and valuables.** **Edit** now also changes since when it is yours and what you paid. Under **Details**, the pencil corrects any value or its day.
- **Corrected:** a second payment in the same month could move the later payments of a loan one month along.

## v1.40.1 - 2026-12-28

Corrects a problem in the Windows and macOS app. Nothing changes in Home Assistant or Docker.

- **Corrected: "PriPerFin could not start"** when opening the desktop app for the first time on a computer. If you saw it, install this version over the one you have.
- **Corrected in the guide:** where the desktop app keeps your data and backups. The folder is called `desktop`; your data has not moved. **Open Data Folder** in the app's menu takes you there.

## v1.40.0 - 2026-12-28

Your home, your mortgage and what else you own, and a backup every day.

- **Loans.** Add your mortgage, or any loan with a monthly payment, under **Reports → Over time**. You see what you still owe, when it ends, the interest paid and still to pay, and how it goes down year by year. Fixed, variable and mixed rates all work, and PriPerFin reminds you two weeks before a rate is reviewed.
- **Only the interest is spending.** PriPerFin recognises the payments of a loan and suggests adding them. Once you accept, the part that pays off your debt no longer counts in your spending and budgets, also in past months. Your balances do not change, and you can take a payment out again.
- **What if you repay early?** Once, every month, or up to a fixed sum a month: see what you save with a shorter loan or with a lower payment, from what you owe today and after your bank's fee.
- **Buying a home.** What you need to have saved, with the usual taxes of each Spanish region and the other costs, and what the loan would cost.
- **Home and valuables.** Type in what your home, car or anything else is worth now and then, or let it go up or down by a percentage each year.
- **Net worth is now complete.** It includes what you own and what you owe on loans. **Money only** on the chart leaves both out. In Home Assistant, the net worth sensor has them in its attributes; update the integration in HACS too.
- **A backup every day**, made by itself. The last fourteen are kept, and those you make yourself are never deleted. Restore, download or switch them off in **Settings**.
- **Corrected:** the desktop app did not let you choose a backup made without a password when restoring. On a phone, the buttons in **Settings** have their shape back.

## v1.39.0 - 2026-12-28

Savings goals that follow your real savings.

- **Your savings total keeps itself up to date.** On **Goals**, choose which accounts are savings. Their balance becomes your savings total, so you no longer type it in. Investments can count too; they are off until you tick them. With nothing ticked, everything stays as it was.
- **New savings, divided.** When money arrives that belongs to no goal yet, PriPerFin suggests how to divide it: the goal with the nearest date is filled first, then the next one. Change the amounts if you like. Nothing changes until you choose **Divide**, and you can undo it.
- **Also under Suggestions**, where you can accept it as it is. **Not now** puts it off until more money arrives, or for a month.
- **When you take money out of savings**, Goals says how much more your goals hold than you have saved. It leaves the goals alone: you decide which one to lower.

## v1.38.0 - 2026-12-28

See how things go over time: spending, net worth and your investments.

- **Reports, over time.** A switch at the top of **Reports** goes from **This period** to **Over time**: what you spend each month, on everything or on one category, with its average and its budget, over 12 months, 24 months or everything.
- **Net worth.** All your accounts and investments, minus what you owe on cards, month by month, with what it is made of today.
- **Investments that no bank sync reaches**, such as a fund at your bank's broker. Type in what it is worth now and then, and PriPerFin shows what you put in and what it gained or lost. It reminds you when the value is more than five weeks old.
- **Buying more of a fund is not spending.** PriPerFin recognises the payments that go into an investment and suggests adding them, there and on the **Suggestions** screen. Once you accept, they no longer count in your spending and budgets. On **Expenses** they say where they went, and can be taken out again.
- **In Home Assistant**, a new **Net worth** sensor, with accounts, cards and investments in its attributes. Update the integration in HACS too.
- **Corrected in Home Assistant: Total balance.** It added what you owe on credit cards instead of subtracting it, and did not take monthly starting balances into account. It now agrees with Expenses and the Simulator, so the figure may change after this update.

## v1.37.0 - 2026-12-28

PriPerFin now checks itself against your bank, and helps you find what is off.

- **Bank check.** After every sync, each linked account is compared with the balance your bank reports. When they differ, PriPerFin says by how much and since when. Open it from **Expenses** when there is something to see, or from **Settings** at any time.
- **What would explain it.** It looks for a starting balance that was never set, a payment that is here twice, one you typed in that your bank does not have, or one that sits in another account. Some can be put right with one button. Nothing changes until you choose it.
- **No false alarms.** A payment your bank is still processing makes the two differ for a day or so. PriPerFin waits until a difference stays before it tells you. If a difference is fine as it is, choose **Leave this difference**.
- **Syncs that fail are no longer silent.** Expenses shows when a bank stopped answering and since when, and warns before its access ends.
- **Good to know:** the check starts with the first sync after this update, and usually needs a second day before it is sure. Some banks report what a card can still spend instead of what you owe. Such a card is shown as one that cannot be compared.

## v1.36.2 - 2026-12-27

Error messages that say what went wrong, in your language.

- **Reasons in Spanish.** When PriPerFin refuses something, the reason after the message is now in Spanish too, for example when a PIN is too common or a transaction already belongs to a transfer. What your bank answers is shown as the bank sent it.
- **Restoring a backup tells you what is wrong.** A wrong password, or a file that is not a backup, used to say only "Internal server error".
- **When the server cannot be reached**, PriPerFin says so, instead of "Failed to fetch".

## v1.36.1 - 2026-12-27

PriPerFin in Spanish, all the way through.

- **No more English on Spanish screens.** Error messages, confirmations, hints and the whole **Split transaction** window are now translated, as is the comparison shown when an import matches a transaction you added by hand. **Uncategorized** and **Unassigned** are translated in Reports and the Simulator too. A few bank sync texts that were always in Spanish now follow your language.
- **Categories and Rules** are fully translated, including dates such as "2 weeks ago". Missing accents and mixed terms in other Spanish texts are corrected.
- **When an import matches one of your transactions**, the comparison now shows the category's name instead of an internal code.
- **In the Split transaction window**, the amount box no longer runs into the category next to it.
- **Behind the scenes**, the server part and the chart library of the Sankey chart, which left Reports a while ago, are gone.

## v1.36.0 - 2026-12-27

PriPerFin now suggests categories, rules and budgets, and leaves the decision to you.

- **Suggestions.** A new screen, opened from a line on **Expenses**, lists what PriPerFin would do and why, based on what you did before. It is worked out on your own installation, and nothing changes until you accept it. **No, thanks** turns one down for good, and a budget for six months.
- **Categories for transactions without one**, from the same payee, account, words or kind of shop. Accept them one by one, per payee or all at once, with **Undo**. Until now only a rule could suggest a category.
- **Better rules.** It proposes a rule when you keep making the same choice, and points out rules to make automatic, to change, or to switch off because nothing matches them any more. This replaces **Detect patterns** on the Rules screen; suggestions you rejected there stay rejected.
- **Budgets that fit.** It proposes a budget where you spend regularly without one, a higher or lower amount when yours has not matched for months, and a yearly budget for what you pay a few times a year.
- **Tidier categories.** It proposes a category for a kind of spending that has none, a subcategory for a shop that is a large part of a category, and merging a subcategory you hardly use.
- **Fewer interruptions.** Choosing a category no longer opens questions about similar transactions and rules. A short message offers to give the same category to the others from that payee, whatever reference number the bank adds.
- **In Home Assistant**, **Pending rule suggestions** now counts these rule suggestions.

## v1.35.0 - 2026-12-27

Budgets that roll over, yearly budgets, and past months that keep their own figures.

- **Roll over what is left.** Switch it on for a category under **Categories**, and what you do not spend is added to next month, while overspending is taken off. It keeps running until you choose **Start again from zero**. It is off until you switch it on.
- **Yearly budgets.** Give insurance or holidays an amount for the whole year. Every month then shows what you have spent so far this year against it, so one large bill does not look like an overspent month.
- **Changing a budget no longer rewrites the past.** PriPerFin asks whether the new amount applies from this month, from next month, or to all months. Months before this update use the budget you have today.
- **The same figures everywhere.** Expenses, Reports, Categories and Home Assistant now share one calculation. In Reports, a group's budget counts the spending of its subcategories. In Expenses, split transactions count on each of their parts and refunds are taken off. Totals no longer count a subcategory's budget again when its group has one, so **Budgeted** and Home Assistant's **Budget remaining** can be lower than before.
- **Fixed in Categories:** removing a budget, moving a subcategory back to the top level, and choosing a colour were not saved.

## v1.34.0 - 2026-12-27

Recurring payments, and profiles that are properly separate from each other.

- **Recurring payments.** A new **Recurring** screen finds the bills and subscriptions in your transactions, from weekly to yearly. Track the ones you want and it shows what is due next, what is still to be paid this month and what they all cost per month. It tells you when one is late, when its price changes, and when one you cancelled is charged again. A payment is only called late once your transactions reach past its due date, so a bank that has not been synced raises no false alarms.
- **On the Expenses screen**, a new **Upcoming payments** panel (one line on a phone) shows the next ones, and those that need a decision first. Open any expense and choose **Mark as recurring** to track it.
- **In the Simulator**, **Cancel a payment** shows what you would save by dropping one of them.
- **In Home Assistant**, the integration adds a calendar of bills, sensors for the next bill, what is still due this month, the monthly cost and late bills, and a `priperfin_bill` event for automations. Update the integration in HACS to get them. API tokens can now read recurring payments as well as the summary.
- **Security: each profile is now kept to itself.** Someone signed in to one profile could use the API to reset another profile's PIN and to list and download its backups. Neither is possible any more. If several people use your PriPerFin with their own profiles, update soon.
- **The savings pot and the all-accounts starting balance are now per profile.** They were shared by all profiles by mistake. After updating, every profile starts with the values you have today; check them if you use more than one profile.
- **Backups made before this version are no longer listed**, because they do not say which profile they belong to. The files are still in the backup folder, and you can restore one by uploading it.

## v1.33.2 - 2026-12-04

Adding a transaction by hand works again.

- **Manual income and expenses save again.** Saving one from **Add transaction** failed with "transferAccountId must be a UUID". Imported and bank-synced transactions were not affected, and nothing already saved was changed.

## v1.33.1 - 2026-12-02

Settings on wide screens: adding accounts and cost objects works again.

- **Add account works on wide screens and in the desktop app.** The button did nothing, so with no accounts yet the first one could only be created from a phone. It now opens a **New account** form at the top of the list; once saved, the account shows its current balance straight away.
- **Add Cost Object, and editing one, work on wide screens too.** Adding opens the form at the top of the list; the pencil opens it under that cost object.
- Saving an account that fails no longer closes the account you were editing, and an empty opening balance counts as 0.

## v1.33.0 - 2026-11-30

Forgotten PINs can be reset, and goals can be duplicated.

- **Reset a forgotten PIN without losing anything.** A PIN cannot be recovered, but whoever runs PriPerFin can now reset it. In Home Assistant, enter the profile's name in the add-on's new **Reset PIN of profile** option and restart the add-on; the field empties itself afterwards. In the desktop app, use **File → Reset a Profile's PIN…** (the **PriPerFin** menu on macOS). In Docker, set `PRIPERFIN_RESET_PIN_PROFILE`. The old PIN stops working, and the next time that profile is picked on the sign-in screen it asks for a new PIN. Data, bank connections and Home Assistant tokens are kept. Choose the new PIN straight away: until then, anyone who can open PriPerFin can choose it. The sign-in screen explains this under **Forgot your PIN?**.
- **Duplicate a goal.** Open a goal and choose **Duplicate** to start a new goal filled in from it, named “… (copy)”. The copy starts with nothing saved, so the same money is not assigned twice.
- The **New goal** form on wide screens opens as a dialog again, instead of at the bottom of the page.
- **Missing bank accounts, explained.** Enable Banking's personal-use mode only returns accounts linked to your application in its Control Panel, so a partner's own accounts stay hidden until they are linked there with their bank login. The README's bank sync guide says how.

## v1.32.1 - 2026-11-27

Bank sync: renew access from the bank list on wide screens.

- **Re-authenticate is back on wide screens and in the desktop app.** Only the phone layout had it. Each connected bank now has its own button, filled when access has expired or is about to, and Sync Now is hidden while a bank is expired.
- **Connect a bank sits next to Paste Callback** under the bank list, as well as at the top of the panel.
- **Paste Callback shows as soon as your credentials are saved**, so a first connection can be finished on a wide screen too.

## v1.32.0 - 2026-11-27

Bank sync: pending transactions, transfers between your own accounts, merchant codes, and longer bank access.

- **Pending card payments show up straight away, tagged *Pending*.** Each sync keeps them up to date. When the bank books one, the same transaction takes the final amount and date and keeps the category you gave it. If the bank cancels it, it disappears. Pending transactions count in totals, reports and budgets, and the bank balance shown for a current account includes them, so the two still agree.
- **Transfers between your own accounts are paired by IBAN.** The bank reports where money went or came from. When that is another of your linked accounts, both sides are linked as one transfer, even if the other bank books it a few days later. Money to or from anyone else is no longer mistaken for a transfer because an equal amount arrived elsewhere the same day.
- **Rules can use the merchant category code** that card payments carry (5411 supermarkets, 5812 restaurants), exactly or as a range. Rule suggestions offer such a rule once a code reliably lands in one category. The code shows on the transaction.
- **Bank access lasts as long as your bank allows**, 180 days at many banks instead of always 90.
- **Manual syncs no longer use up the daily limit** banks put on background access, at banks that honour it, because PriPerFin now tells the bank you started them.
- **Incoming payments are named after the payer**, not after you.
- **Connected banks show their logo**, and each bank account is marked as a current account, savings or card. **+ New account** creates and links an account for a bank account in one step; a card becomes a credit-card account.
- **Disconnecting a bank also withdraws access at the bank.** If you withdraw access from your bank's own app, the next sync says so instead of failing.
- Connecting a second login at the same bank (a joint or business account) no longer replaces the first connection.
- The balance read from the bank prefers the booked balance; bank-sync messages are translated.

## v1.31.3 - 2026-11-25

Home Assistant: the Finance panel opens on Expenses again.

- **No more blank screen when you open the panel.** Opening PriPerFin from the Home Assistant sidebar showed only the menu, and you had to click a tab before anything appeared. The add-on now opens straight on Expenses.
- Links with a doubled slash in the address (for example an old bookmark) open the right page instead of a blank one.

## v1.31.2 - 2026-11-10

Expenses: the calculated balance starts from your real balance again.

- **The calculated balance no longer starts from zero.** On the Expenses screen, a month with no starting balance set (common with "All accounts") showed only that month's income minus spending as the calculated balance, so it often read negative. Each period now opens from the balance worked out from your starting balances, or from each account's initial balance, plus every transaction since. This is the same rule the Simulator uses, so both screens show the same figure.
- **Years and custom ranges** open from their first day, instead of from the month that happened to be selected.
- If the opening balance cannot be worked out, the screen shows "—" instead of a wrong figure.
- If the calculated balance still differs from your bank, an account's initial or starting balance is missing. Set it once with "Set balance from here".

## v1.31.1 - 2026-11-09

Simulator: balances add up when you pick several accounts, and credit cards are tracked as debt.

- **The accounts you pick add up.** With every account, "Balance today" came from the all-accounts starting balance on the Expenses screen; with only some, from each account's own balance. The two rarely matched, so leaving one account out could move the total by far more than that account holds. The total is now always the sum of the accounts shown, and leaving one out takes away exactly its balance.
- **New "No account" entry.** Transactions recorded without an account, and whatever the all-accounts starting balance holds beyond the sum of your accounts, now show as their own entry next to your accounts. You can leave it out like an account. With everything picked, the total is still the Expenses screen's all-accounts balance. To make the entry go away, assign those transactions to an account and set each account's starting balance. Transactions without an account used to count in the average month but not in today's balance.
- **Credit cards are tracked as debt.** A card's monthly starting balance is now what is owed on it, like its initial balance. On the Expenses screen, "Set balance from here" on a card asks what is owed after that movement, and the amount owed goes up with purchases and down with payments. If you set a card's balance before this version, set it again once with "Set balance from here", typing what is owed.
- The starting balance the Expenses screen suggests for a month without one no longer adds the previous month's spending instead of subtracting it.
- Switching an account off and back on quickly no longer leaves the figures of the wrong accounts on screen. Deleting a scenario limited to some accounts goes back to all of them. A scenario that names an account deleted since no longer shows every account as left out.

## v1.31.0 - 2026-10-28

Simulator: changes can now target a subcategory.

- **Subcategories in scenarios.** "Spend more or less" and the "Replaces" option of "New regular payment" list each category's subcategories under it (for example Housing › Utilities), with what each costs a month. Changing or replacing a subcategory moves its category by the same amount.
- The "A typical month" table shows each subcategory a scenario changes under its category.
- A new payment that replaces a whole category still overrides any change to its subcategories, and the change says so.

## v1.30.0 - 2026-10-28

Simulator: a full review of the calculations, and every change is now entered in euros.

- **Every change is money.** "Income changes" now asks for your new monthly income and "Spend more or less" for the new monthly spending on that category, both pre-filled with today's figure, instead of a signed amount and a percentage. Amounts are always positive numbers. Scenarios you saved before keep working and open in the new form.
- **Savings-goal money adds up.** Money paid into savings-goal categories is now its own "Savings goals" line instead of disappearing from spending, and the goals panel counts it as available to your goals.
- **Running out of money comes first.** If the balance would go below zero, the summary says so and the scenario is rated "Not sustainable", even when a one-off purchase causes it.
- **Savings goals** are funded together, so the others catch up once one is done; deadlines are counted as on the Goals screen; goals due more than ten years out are followed; and a goal due later this month is no longer shown as overdue.
- **Changes that already started** keep their real dates: a loan runs only for the payments it has left, and a one-off that already happened is not applied again.
- **Balance today** with all accounts uses your all-accounts starting balance from the Expenses screen when you set one.
- Two new payments replacing the same category no longer remove it twice, spending can no longer go below zero, and a change that started within the months being averaged is flagged, as it may already be in your history and count twice.

## v1.29.4 - 2026-10-28

Simulator: "Balance today" now matches the Expenses screen.

- **Balance today** was each account's initial balance plus every transaction ever recorded. If you set a starting balance per month instead (Monthly Balances), or your history does not go back to the beginning, it could be far off from what the Expenses screen shows. It now uses the same rule as the Expenses screen: the latest monthly starting balance up to this month, plus the account's transactions since then. Accounts without a monthly starting balance still use the initial balance plus all transactions.
- A credit card's amount owed now counts as negative money in the Simulator, instead of being added as if it were money you have.
- The Home Assistant balance sensors are unchanged.

## v1.29.3 - 2026-10-28

Simulator: money received on an expense category is no longer lost.

- **Income was too low for some accounts.** When more money came in on an expense category than went out (for example payments or reimbursements received and booked to an expense category), the Simulator counted that money nowhere, so the starting point could show far less income than the Expenses screen. It now counts as income, and the Simulator's income minus spending matches the money that actually came in and went out.
- Reports and the Home Assistant summary are unchanged.

## v1.29.2 - 2026-10-27

Simulator: corrected calculations.

- **Months with no transactions no longer count as zero.** Months before you started tracking, or never imported, were averaged in as no income and no spending, which lowered the average month. They are now left out and marked "No data".
- **"Left over each month" shows a typical month.** A one-off in the last projected month (for example a down payment) used to show as the monthly figure, and in the summary and the scenario rating. One-offs are now left out of that figure.
- **Changes that already started keep their dates.** A loan taken out months ago no longer restarts with all its payments, and a one-off that already happened is not paid again when you reopen an older scenario.
- **The rest of this month is included.** What the current month still has to bring, such as a salary not yet paid, is now added to the projection instead of being dropped.
- **Overdue savings goals** are shown as "Past due" and no longer make the other goals look late.
- A spending change on a category that a new payment replaces is no longer applied twice, and a transfer to an account that is not tracked now counts as money out whether or not you filter by account.

## v1.29.1 - 2026-10-27

Simulator: choose which accounts to simulate.

- **Account filter.** The Simulator's starting point now lists your accounts with their balances. Leave one out (for example a savings account) and the average month and today's balance are worked out from the remaining accounts only. The choice is saved with each scenario.
- **Transfers count when they cross the line.** Transfers between the accounts you keep stay invisible, as before. Money moved to or from an account you left out is real money in or out of the rest: it shows as income, or as spending under "Transfers out".
- Savings goals belong to the profile, not to an account, so they always show.

## v1.29.0 - 2026-10-27

New: a what-if Simulator for exploring how a change would affect your money.

- **Simulator.** A new Simulator screen in the navigation shows how a change would affect your money, compared with carrying on as you are. Build a scenario from changes: a new regular payment (a mortgage or new rent, which can replace an existing expense such as your current rent), a payment for a set number of months (a loan), a one-off amount in or out, a change in income, or spending more or less in a category. Each change has a start month and can be switched off to see the difference.
- **Your own starting point.** The simulator starts from your average month over the last 3, 6 or 12 complete months and today's balance across your accounts. You can leave individual months out of the average, for example a month with a bonus; months with unusually high income are tagged so they are easy to spot.
- **Results.** Over 12, 24 or 36 months: a short summary, what is left over each month, your balance at the end, your lowest balance and how many months of spending it would cover, a balance chart against your current path, a typical month line by line, and whether each savings goal with a target date stays on track, runs late or pauses.
- **Save and compare.** Scenarios can be saved and compared side by side. Saved scenarios are included in backups.
- On phones, the bottom navigation bar now fits seven destinations.

## v1.28.0 - 2026-10-09

Home Assistant integration: entities, an import event, and profile pre-selection from the sidebar.

- **Entities in Home Assistant.** A new companion integration, installed through HACS from this same repository, turns each profile into a device with sensors: uncategorized transactions, pending rule suggestions, this month's income, expenses and net, total balance and one balance per account, categories over budget and budget remaining, goals saved, left and behind schedule, last bank sync, bank consent days left and a "bank consent expired" problem sensor. It fires a `priperfin_import` event whenever an import or bank sync adds transactions. See the README section "Home Assistant integration".
- **API tokens.** Settings → Home Assistant creates long-lived, read-only tokens for the integration (shown once, revocable). A token can only read that profile's summary; every other endpoint still needs the PIN session.
- **Profile pre-selection from the sidebar.** When the add-on is opened from Home Assistant, the sign-in screen can start on the profile mapped to the Home Assistant user. Switch it on under Settings → Home Assistant. The PIN is still required.
- **Currency** is now also stored on the server so the money sensors carry the right unit.
- The add-on is unchanged for anyone who does not install the integration; the new endpoints are off the Ingress path and require a token.

## v1.27.1 - 2026-10-09

Documentation for bank synchronization. No functional changes.

- **Bank sync is now documented.** The README has a full guide to the optional Enable Banking integration: what to register, how to choose the redirect URL for Home Assistant, the desktop app and Docker, how syncing and the 90-day consent work, and what is and is not included in backups. The add-on documentation has a shorter version.
- The redirect URL field in Settings no longer suggests an address that only the app itself can use; it now points at the Settings page and explains the Paste Callback alternative.

## v1.27.0 - 2026-10-08

Structural fixes from the pre-release review: data model, transfers, performance and housekeeping.

- **Import dedup key is now per profile.** Two profiles importing the same joint-account statement used to fail with "Internal server error" on the second import, because the key that detects re-imported rows was unique across the whole database. It is now unique within each profile. This is a schema change: the add-on applies it on start as usual; the desktop app, which refuses schema changes that could lose data, now recognises that adding a unique constraint drops nothing and applies it too. Any other kind of change still stops with an error as before.
- **Transfer linking is validated.** Linking two transactions as a transfer now requires equal and opposite amounts, and refuses a transaction that is already part of a transfer (which would have orphaned its old partner). Moving one leg of a transfer to another account updates the partner's counterpart account, and moving it onto the partner's own account is refused.
- **Faster on large ledgers.** On a 30,000-transaction ledger the all-time category and cash-flow reports went from about 1.2 to 1.5 seconds to 0.3 seconds, the yearly report from 0.27 to 0.07 seconds, and the all-time transaction list from 35 MB to 1.1 MB on the wire (responses are now compressed) and 30 percent faster to produce. A new index covers per-profile date ranges.
- **Housekeeping.** All API lint warnings are fixed, two broken developer scripts and an unused web component are removed, and the docs no longer list armv7 (the add-on builds for amd64 and aarch64).

## v1.26.2 - 2026-10-08

Polish from the pre-release review. No new features.

- **No more pop-up dialogs on desktop.** Saves, errors and sync results used to open the browser's native alert box. They now appear as a toast in the bottom-right corner, with an action button where one applies, the same way the mobile layout already did.
- **Currency symbol follows your setting.** GBP, JPY, CAD and AUD showed `$` everywhere; the duplicate-merge step of the CSV import and the split dialog showed `$` even for EUR. Every amount now uses the symbol of the currency chosen in Settings.
- **Light theme renders native controls in light.** The page forced dark `color-scheme`, so date pickers, drop-downs and scrollbars stayed dark in the light theme. The CSV import wizard, the rules list and the split dialog also used fixed light colours that read badly in dark mode; they use the theme palette now.
- **Spanish login and setup.** The login and setup screens, the profile picker's filter box and the wrong-PIN and rate-limit messages are translated. The session token is no longer written to the browser console.
- **Reports agree on what counts as spending.** A negative amount on an income category (a clawback) and an outflow to a savings goal are no longer counted as "Uncategorized" spending in the category breakdown; the cash-flow diagram treats them the same way, reducing the income source and leaving goal contributions in the Savings remainder.

## v1.26.1 - 2026-10-08

Fixes found in a pre-release review. No new features.

- **Docker local server works.** Running `docker compose up` outside Home Assistant answered every request with a 403 "Direct access not allowed" page, because the browser's connection arrives from the Docker bridge rather than from Ingress or loopback. The container now allows direct access when it starts without Home Assistant, and the published port is bound to the host's loopback address so the app is still not exposed to the network by default.
- **Wrong PIN no longer reloads the page.** A mistyped PIN on the login screen, in Change PIN or when deleting a profile was treated as an expired session, which cleared the session and reloaded the login page. The error message is now shown in place.
- **Dates are handled in UTC end to end.** In time zones east of UTC (Spain and the rest of Europe) the From/To date filter was ignored and editing a transaction's date on desktop saved nothing; OFX imports were stored one day early. West of UTC (the Americas) transactions dated the 1st of a month showed up in the previous month in the list and in every report, and the mobile list showed dates a day early. Month, year and custom ranges on the server, the custom-range stepper, and the mobile date labels now all use the same UTC convention as the stored dates.
- **Missing translations.** Six labels showed their raw key instead of text: the "Saved" notice after unlinking a transfer, the Close button on the mobile transaction sheet, the delete-category dialog title and warning, the amount validation message and the account fallback in the delete-transfer dialog.
- **Profile isolation on the API.** The rule test, apply-rule, reorder, suggestion accept/reject and suggestion-for-transaction endpoints, and the bulk-import merge step, were not restricted to the logged-in profile. A transaction can also no longer be moved to another profile through an edit request.
- **Bank credentials no longer reach the browser.** The generic settings endpoint returned the Enable Banking application id and private key verbatim; those keys are now excluded.
- **Login attempts are rate limited again.** The limiter was configured but its guard was never registered, so the PIN could be tried without limit. The guard is now active with a single limiter, so the five-attempts-per-minute rule applies to login only and nothing else is throttled in normal use.
- **Identical same-day transactions import.** Two legitimate rows with the same date, amount and description (two coffees) used to fail the whole CSV or bulk import on a unique-key error that the UI reported as "Internal server error". Repeats within one import now get a distinct key, and re-importing the same file still skips every row as a duplicate.
- **Account-based rules fire during import.** Rules with an "account" condition never matched on CSV import because the account was stripped before evaluation.
- **Server start on IPv4-only hosts.** The server bound explicitly to `::` since v1.25.0, which fails where IPv6 is disabled; it now lets Node pick the address and fall back to IPv4.
- **Backup restore uploads go to the system temp folder** instead of the server's working directory, which in the desktop app is inside the application bundle.
- **Developer setup:** `pnpm dev` and the `start-local` scripts failed on a fresh checkout with "Cannot find module @prisma/client-runtime-utils"; it is now a direct dependency.
- README: the add-on is reachable through Ingress only, not on port 3000.

## v1.26.0 - 2026-10-08

Shows how much money is still missing to reach all your savings goals.

- The Goals screen now has a **Left to reach goals** total: in the summary strip on desktop, and as a tile on mobile.
- It adds up what each goal still needs (target minus saved). A goal that is already over its target counts as zero, so its surplus never hides a gap on another goal.

## v1.25.0 - 2026-10-04

Adds standalone desktop installers for Windows and macOS, so PriPerFin can run on a laptop without Home Assistant.

- **Windows**: an installer (`PriPerFin-Setup-1.25.0.exe`) is now attached to every release. It installs per-user, so there is no administrator prompt.
- **macOS (Apple silicon)**: a disk image (`PriPerFin-1.25.0-arm64.dmg`). Intel Macs are not covered by this release.
- The desktop app keeps its database and backups in the standard per-user application data folder, and the app menu has shortcuts to open the data, backups and logs folders.
- The installers are not code-signed, so both systems ask you to confirm before the first launch. On Windows, SmartScreen needs one click-through; PCs with **Smart App Control** switched on can only run the app with it switched off. On macOS, approve it once per downloaded version under **System Settings → Privacy & Security**. The **Desktop App** section of the README has the exact steps.
- **The Home Assistant add-on is unchanged.** If that is how you run PriPerFin, this release brings no functional changes and nothing needs to be done.

## v1.24.1 - 2026-09-14

Makes the desktop Goals cards more compact so more goals fit on screen at once.

- Tighter card density on the desktop Goals screen: reduced row padding, smaller gaps between and within cards, and a step-down in card text sizes (name, amounts, tags, captions). No information was removed, and the mobile layout is unchanged.

## v1.24.0 - 2026-09-14

Changes the default pagination on the Expenses screen so all transactions are visible at once.

- The **Rows per page** control now defaults to the total number of transactions in the current view, so every filtered row shows on a single page by default across all period modes (Month, Year, Custom, All time) — previously this only happened in All time.
- Picking a specific size (20/50/100/200) from the menu still sticks for the session; the total remains available as an option.

## v1.23.1 - 2026-09-13

Closes two mobile-only gaps where the phone layout could not reach something the desktop layout could.

- **Bank sync on mobile**: the *Sync Bank* action existed in the desktop toolbar and in the mobile empty state only, so once a single transaction was listed for the period there was no way to trigger a sync from a phone. It now sits in the mobile Expenses title row beside search and filter, disabled and spinning while a sync is in flight.
- **Editable savings pot on mobile**: the Goals savings pot is an inline field in the desktop strip, but the mobile *Saved so far* tile rendered it as a read-only figure. The tile is now a tap target that opens a bottom sheet editor, matching the sheets the rest of the mobile Goals screen already uses. Unassigned recalculates on save, and both layouts write through one shared path.

## v1.23.0 - 2026-09-13

Adds budget comparison to the "Where it went" panel on the desktop Expenses screen.

- Each category row now shows its spend against that category's monthly budget, with over-budget rows called out in red, alongside a panel summary of total budgeted spend and a count of the categories over.
- A **Categories / Subcategories** toggle switches the grouping level, so a parent that looks fine in aggregate can be drilled into — a group may sit inside its budget while one of its subcategories is well over. The choice is remembered per device.
- Within budget, the bar fills to spend against budget. Over budget, the track spans the spend and a tick marks the budget line, so the overspend is drawn to scale rather than a bar pinned at full width.
- Budgets are monthly amounts, so the comparison applies to Month periods directly and Year periods scaled by 12. Custom and All time keep the previous share-of-spend bars and say why the comparison is unavailable.
- Categories with no budget offer a **Set budget** link that opens Settings → Categories with the search already narrowed to that category.

## v1.22.0 - 2026-09-13

Adds OFX/QFX bank statement import alongside CSV.

- The import wizard now accepts `.ofx`/`.qfx` files in addition to CSV, parsing both SGML-style (OFX 1.x) and XML-style (OFX 2.x) exports client-side, with charset-aware decoding for non-UTF-8 bank files.
- OFX files skip the column-mapping step entirely, going straight to the review screen, since OFX fields are already unambiguous.
- Each transaction's bank-assigned FITID is used for duplicate detection, reusing the same review/merge flow as CSV imports.

## v1.21.0 - 2026-09-09

Introduces first-class account transfers with two-legged matching across accounts.

- **Account Transfers**: Record money movements between accounts (e.g. Checking → Savings) as linked two-legged transfers sharing a transfer ID, keeping balances accurate across both accounts.
- **Double-Counting Protection**: Transfers are excluded from expense totals, income totals, category breakdowns, Sankey diagrams, and cost object reports, ensuring money moving between accounts is never misclassified as household spend or income.
- **Paired Editing & Deletion**: Updating the amount or date on either leg automatically updates the counterpart leg in the other account. Deleting one leg cleans up both legs with a confirmation prompt.
- **Automatic & Manual Matching**: Open Banking bank sync automatically pairs opposite matching transactions across accounts within ±3 days. Transactions can also be manually linked or unlinked at any time.
- **Desktop & Mobile UI**:
  - Add Transaction modal and mobile sheet include a switcher for Expense, Income, and Transfer with source and destination account selectors.
  - Transactions display transfer badges and counterpart account names (`🔄 Transfer to {Account}` / `🔄 Transfer from {Account}`) instead of category selectors.
  - Expandable rows and mobile sheets offer 1-tap transfer unlinking and counterpart account details.
  - Filter by Type (All / Expenses / Income / Transfers) in both desktop and mobile views.
  - Full English and Spanish localization support.

## v1.20.2 - 2026-09-07

Fixes sorting on the Goals screen, which ordered amounts as text.

- Sorting by target amount or by saved amount put 10000 before 200 and 2500 before 300. Both columns are decimals, which arrive from the API as strings, and the comparator compared them as strings instead of numbers.
- Sorting by target date now places evergreen goals by the date they are working towards (start plus target months) rather than leaving them wherever the previous sort had them — they have no target date, so the old comparison against an empty value never ordered them.

## v1.20.1 - 2026-09-07

Restores the Redistribute All button on the Goals screen, lost in the v1.19.0 desktop rebuild.

- The desktop rebuild kept the "Distribute Unassigned" path but dropped the second button beside it, so nothing in the app could reach the redistribute-all code — resetting every goal and splitting the whole savings pot again was unreachable from either layout.
- Desktop: a *Redistribute All* button sits next to *Preview split* in the assign panel, using the selected fill mode. It stays enabled when nothing is unassigned, which is exactly when it is needed.
- Mobile: the distribute sheet gains an Unassigned / Whole pot switch, and the *Assign* link no longer disappears once everything is allocated — it opens straight into the whole-pot scope.
- The confirmation prompt before resetting saved amounts is unchanged.

## v1.20.0 - 2026-09-06

The Expenses balance card now adapts to whether the selected account is linked to a bank, because Open Banking sync had quietly invalidated what it was claiming.

- Bank-linked accounts show the bank balance as a read-only figure with the timestamp of the last sync, instead of an editable field that sync silently overwrote on every run.
- The discrepancy and the Balanced / Review badge are gone for bank-linked accounts. The bank figure is the current closing balance while the calculated figure is scoped to the selected period, so the two were never comparable and the badge read *Review* permanently on any past month.
- On desktop, the *Reconciled* cell becomes *Synced with bank* with the sync time; on mobile, the *Bank differs by* alert becomes a plain bank balance.
- Fixed the "All accounts" view, which compared a stale hand-typed figure against a live aggregate because sync only ever writes per-account balances. It now sums the linked accounts and states how many are covered.
- Manual and cash accounts keep the editable balance, the discrepancy and the badge unchanged — there the typed figure is still the only way to catch a missed entry.

## v1.19.0 - 2026-09-04

Desktop redesign. Expenses, Reports, Goals, Categories and Settings now have desktop layouts built in the same language as the phone ones; the mobile layout below 600px is unchanged.

- **Expenses** replace the three stacked summary cards and the wall of filter selects with a single summary strip and removable filter chips, so the first row of the table is visible without scrolling. Rows expand in place to edit category, date, amount and notes, and a side column ranks where the money went across the filtered set. Row density can be toggled between comfortable and compact.
- **Reports** move from four stacked full-width charts to a 2×2 grid: the category breakdown with drill-down to the transactions behind it, a composition doughnut, budget vs actual, and funding sources. Hiding a category now drops it from the total that every percentage is based on. The Sankey chart is dropped.
- **Goals** replace the nine-column table with a card per goal and a marker on the progress bar showing where the goal should be by now, so being behind is visible instead of calculated. The distribute sheet becomes a persistent panel, and over-allocated savings are shown as negative rather than absolute.
- **Categories** merge the two stacked tables into one tree with an Expense / Goal switch, and each row shows spend against its budget as a bar — grey where there is no budget, so unplanned spend reads as unplanned. The Goal tab drops the budget columns, which goal categories do not have.
- **Settings** replace the single long scroll with a persistent section index beside one section at a time, with a chip row taking over on narrow windows. Preferences use inline segmented controls instead of picker dialogs.
- Add / edit forms are dialogs instead of cards that pushed the page down, and side columns are removed at narrow widths rather than squeezed.
- Every screen follows the theme, dark mode included, and the accounts list now shows each account's current balance next to its opening balance.

## v1.18.0 - 2026-09-04

Mobile redesign. Every screen now has a phone layout below 600px; the desktop layout above that width is unchanged.

- **Reports** lead with "where did my money go" as a ranked bar list instead of the doughnut chart, with one report per screen via Breakdown / Budget / Funding tabs. Tapping a parent category expands its children inline and drills down to the transactions behind it. The Sankey chart is dropped on phones.
- **Expenses** replace the horizontally scrolling table with date-grouped rows showing date, amount and category. Suggested categories can be accepted with one tap; tapping a row opens a full-screen category sheet. Search, filters, reconciliation and bulk selection all moved into sheets, and rows now append on scroll instead of paginating.
- **Goals** lead with progress at a glance and an on-track / behind badge based on the target date, plus goal detail and new-goal screens.
- **Categories, Rules and Settings** were reworked in the same language: category tabs with parent/child rows, rule cards with mode badges, and a grouped navigation list for Settings instead of one long scroll.
- A month stepper replaces the control row that used to run off the side of the screen, and every tap target is now at least 44px.
- Native `alert()` and `confirm()` dialogs are replaced on phones by an inline snackbar and confirmation sheets; form validation shows errors under the field.
- Status pills use new translucent colours that meet contrast requirements on the dark theme.
- Fixed manual transaction creation, which the API rejected when the category or funding source was left empty.

## v1.17.17 - 2026-09-01

- Configured `home-assistant/builder` to use architecture-matched builder images (`image: ${{ matrix.arch }}`) on native runners.

## v1.17.16 - 2026-09-01

- Enabled native ARM64 GitHub Actions runners (`ubuntu-24.04-arm`) for `aarch64` container builds, eliminating QEMU CPU emulation and speeding up builds from 15m to ~3m.

## v1.17.15 - 2026-09-01

- Prioritized bank `value_date` (*Fecha valor*) over `booking_date` (*Fecha contable*) during Open Banking sync so transactions match the operation date shown in online banking apps.

## v1.17.14 - 2026-08-31

- Fixed container startup crash by keeping `prisma` and `@prisma/config` in production dependencies for `run.sh` database schema synchronization (`prisma db push`).

## v1.17.13 - 2026-08-31

- Updated `CHANGELOG.md` with complete historical release notes so they are visible during Home Assistant add-on updates.
- Added changelog maintenance requirement to developer and release workflows.

## v1.17.12 - 2026-08-31

- Pruned Prisma CLI and dev-only type definitions from production container dependencies, lightening the runtime image.
- Streamlined `Dockerfile` builder stage by removing unnecessary C++ build tools from the TypeScript compilation step.
- Added GitHub Actions workflow concurrency control (`cancel-in-progress: true`) to automatically cancel superseded runs.
- Upgraded `softprops/action-gh-release` to v2 to eliminate GitHub runner Node deprecation warnings.

## v1.17.11 - 2026-08-31

- Parallelized multi-architecture container builds (`aarch64` and `amd64`) across concurrent runners using GitHub Actions matrix strategy.
- Accelerated Docker build stage using host-native TypeScript compilation via `BUILDPLATFORM`.
- Enabled Docker layer caching (`--self-cache`) in Home Assistant builder.

## v1.17.10 - 2026-08-31

- Fixed calculation of Income, Expenses, and Movement net in the Expenses view.
- Corrected inflow handling so positive amounts and income-category movements are properly counted towards Income regardless of category defaults.
- Fixed split transactions calculation so uncategorized split lines are fully included and never dropped.
- Extracted and thoroughly unit-tested `calculateMonthlyStats`.

## v1.17.9 - 2026-08-31

- Stripped CRLF line endings from container startup entrypoint (`run.sh`) to ensure reliable Docker container execution on all host platforms.

## v1.17.8 - 2026-08-31

- Set explicit container entrypoint to `/run.sh` to resolve local container execution permissions.

## v1.17.7 - 2026-08-31

- Removed deprecated `armv7` architecture to significantly accelerate build and deployment times.

## v1.17.6 - 2026-08-31

- Implemented full pagination loop in Open Banking (PSD2) synchronization to retrieve all pages of historical bank movements.

## v1.17.5 - 2026-08-31

- Prevented querying older than the bank lookback window to protect bank SCA (Strong Customer Authentication) session validity.

## v1.17.4 - 2026-08-31

- Added automatic bank account relinking upon re-authentication and automated clearing of session-expired alerts.

## v1.17.3 - 2026-08-31

- Added configurable initial historical lookback window setting for bank synchronization.

## v1.17.2 - 2026-08-31

- Resolved ESLint issues and optimized multi-architecture builder.

## v1.17.1 - 2026-08-31

- Fixed bank OAuth authentication flow by breaking out of the Home Assistant Ingress iframe.

## v1.17.0 - 2026-08-31

- Added automatic bank synchronization via Enable Banking Open Banking (PSD2) API.
- Implemented background daily auto-sync for connected bank accounts.
- Added multi-layer transaction deduplication.

## v1.16.3 - 2026-08-31

- Enabled SQLite WAL (Write-Ahead Logging) mode for enhanced database performance and concurrency.
- Added container health check endpoint and Docker healthcheck configuration.

## v1.16.2 - 2026-08-31

- Configured GitHub Container Registry (GHCR) multi-architecture publishing workflow.
- Implemented route-level code splitting and lazy loading for faster frontend loading times.

## v1.16.1 - 2026-08-31

- Slimmed production Docker image by purging build toolchain, intermediate compiler caches, and adding `.dockerignore`.

## v1.15.0 - 2026-08-31

- Added category refund netting against spend in financial reports.

## v1.14.0 - 2026-08-31

- Major reports overhaul: added Budget vs. Actual charts, Sankey cash flow diagrams, Cost Object spending breakdown, and Monthly Average view.

## v1.13.17 - 2026-08-31

- Fixed login trailing slash redirection loop on Home Assistant Ingress.

## v1.13.16 - 2026-08-31

- Balance precision and database integrity fixes.

## v1.13.14 - 2026-03-09

- Fixed backup/restore to include reconciliation-related settings (anchored starting balances, verified balances per account, and profile PIN length metadata).
- Fixed verified bank balance persistence so each account keeps its own independent value (no cross-account carryover).
- Improved login PIN UX/security with a single line-style input (instead of segmented boxes) and profile-specific auto-submit behavior based on stored PIN length.
- Added backend persistence for PIN length per profile and wired profile list responses to include `pinLength`.
- Refined expenses pagination behavior so `Todo el tiempo` suggests/selects total rows and non-`Todo el tiempo` modes reset to 20 rows per page.

## v1.13.13 - 2026-03-09

- Improved expenses reconciliation UX with clearer sections for reconciliation status and period breakdown.
- Added anchor-based balance workflow (`Fijar saldo desde aqui`) to set balances from a selected movement and auto-recalculate forward months.
- Updated key labels/tooltips in Spanish/English for clarity (`Descuadre`, `Neto`, actions tooltips, filters text, etc.).
- Moved the table columns button next to rows-per-page and improved pagination options with dynamic total rows option.
- Fixed date filter input behavior and calendar usability while keeping ISO-style (`yyyy-mm-dd`) workflow.
- Improved action buttons layout in the table to avoid icon overlap.
- Added defensive handling for invalid pagination/column config states to prevent empty table rendering.
- Improved i18n behavior to use browser locale when no saved language is present.
