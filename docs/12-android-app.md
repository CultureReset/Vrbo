# 12 — The Android app

The whole platform on a phone: traveler and host, explore through checkout,
dashboard through housekeeping.

This document is the **complete UI/UX map**. Every screen, every control, what
each one does, and why it is the way it is. If you are looking for a specific
button, use the index at the bottom.

---

## What is here, and what is not

| | |
|---|---|
| `android/shared` | Kotlin/JVM. Models, JSON, HTTP, repositories, screen logic. **Compiles and tests here — 113 tests pass.** |
| `android/app` | Android + Compose. 25 files, ~9,000 lines, every screen. **Written but not compiled** — see below. |

**The Compose module has not been built.** There is no Android SDK in the
environment this was written in, so `:app` needs Android Studio or a CI runner
with the SDK. Cross-module references were verified statically instead. That
is not the same as a compile, and expect a first build to surface a handful of
ordinary import and signature fixes.

`:shared` is a different matter: it builds with nothing but a JDK, and 25 of
its tests run against a **live API server** rather than a mock, because a
field renamed on the server passes every mock and breaks every phone.

```bash
npm run api &                                              # the real server
gradle -p android :shared:test -Dvrbo.api=http://localhost:4000
# 113 tests, all passing

gradle -p android :shared:test                             # offline
# 88 tests; the 25 contract tests skip themselves
```

---

## Running it

```bash
npm run setup && npm run api      # API on :4000, seeded

# then, in Android Studio
open android/            # Run ▸ app
```

The emulator reaches the host machine's localhost at **10.0.2.2**, which is
what `BuildConfig.API_BASE_URL` points at in debug. A physical device needs
the machine's LAN IP instead — change it in `app/build.gradle.kts`.

Sign in as `jordan@example.com` (traveler) or `ops@coastalescapes.example`
(host). Password `Password123!` for both. The demo credentials are printed on
the sign-in screen, because a demo you cannot get into is a bad demo.

---

## The shape of the app

```
                          ┌─────────────────┐
                          │   MainActivity  │  one Activity, all Compose
                          └────────┬────────┘
                                   │
                          ┌────────▼────────┐
                          │   VrboNavHost   │
                          └────────┬────────┘
                     ┌─────────────┴─────────────┐
                     │                           │
          ┌──────────▼──────────┐     ┌──────────▼──────────┐
          │   TRAVELER TABS     │     │     HOST TABS       │
          │  Explore  Saved     │     │  Today  Calendar    │
          │  Trips  Inbox       │     │  Bookings  Cleaning │
          │  Account            │     │  More               │
          └─────────────────────┘     └─────────────────────┘
                     │                           │
                     └──────── Account ──────────┘
                            (the only door)
```

**The bar swaps rather than grows.** Five traveler tabs; inside the host area
those five become host tabs. Ten items in one bar is unreadable, and a
permanent Host tab is dead weight for the majority of users who are not hosts.

**Tab switches do not stack.** Tapping Trips from Explore pops to the graph's
start rather than pushing, so Back from a tab exits the app rather than
walking a history of taps nobody remembers making. Each tab keeps its own
scroll position and loaded data.

**The bar hides where a screen owns the bottom edge** — checkout, a message
thread, the full-bleed gallery, a housekeeping task. Two bars stacked is how a
Confirm button ends up under a tab label.

---

# Part 1 — Traveler

## 1.1 Explore *(tab 1)*

The first screen, and the one that has to work with zero input. Someone opening
the app usually does not have a destination yet, so this is **browsing rather
than searching**.

| Control | Does |
|---|---|
| **Search bar** | Opens Search. It is a *button*, not a text field — a live field here means the keyboard covers the content the moment anyone touches it. Announced as a button so a screen reader does not promise an editable box that is not there. |
| **Destination card** ×8 | Runs a search for that city |
| **"Places people are booking" rail** | Horizontal; a card opens the listing |
| **See all** | Opens Search with no filters |

Destination tiles put a vertical gradient scrim under their text, because white
type on an arbitrary photograph is unreadable about a third of the time.

## 1.2 Search

Driven entirely by one `SearchFilters` value, which is the loader's key. Every
control — the query, a chip, the sort, the dates — re-runs the search by the
same path. There is no "apply" plumbing and no way for the chip row to
disagree with what was actually searched.

| Control | Does |
|---|---|
| **← Back** | Returns |
| **Search field** | Runs **on submit**, not per keystroke — a request per character is a request per character |
| **✕ in field** | Clears the query and re-searches |
| **Dates pill** | Opens the calendar sheet |
| **Guests pill** | Opens the guest sheet |
| **Filters pill** | Opens the filter sheet; badge shows the active count |
| **Active chips** | Each ✕ removes exactly its own filter, leaving the others |
| **Sort** | Recommended · Price ↑ · Price ↓ · Top rated · Newest |
| **Result card** | Opens the listing, carrying the dates and guests forward |
| **♥ on a card** | Saves; toggles in place |

The filter badge deliberately **excludes** destination, dates and guests. They
live in the search bar and are always visible, so counting them makes the badge
say "3" on a search with no filters at all.

### The card

Photos swipe inside it, with dots. A pager inside a scrolling list is the one
place nested gestures are worth the trouble: a traveler scanning results wants
to see the place, not tap in and back out. The image box is a fixed 4:3 so the
list does not reflow as photos arrive.

The price line changes with what it knows:

* no dates → **"$275 night"** — the number you compare
* dates → **"$1,810 total · 4 nights"** — the number you decide on

A total quoted for dates the traveler did not choose is a lie they discover at
checkout, so it only appears once they have chosen.

The whole card is one accessibility node, spoken as a sentence.

### Filter sheet

Edits a **copy**. Cancel discards it by not assigning, Apply assigns — which is
why there is no undo logic anywhere in the file.

Price · Bedrooms · Property type · Instant Book · Pets · 24 amenities ·
**Clear all**.

### Guest sheet

Adults · Children · Infants · Pets, each a −/+ stepper. Both buttons stay in
the layout when disabled rather than disappearing; a control that vanishes at
zero makes the row jump and the next tap land on the wrong thing.

Infants are labelled **"Under 2 — don't count toward the limit"**. A family
with a sleeping baby being told the place sleeps one fewer than it does is
exactly the kind of thing that loses a booking.

## 1.3 Listing

One request — `GET /properties/:id` with dates returns the listing, the host,
the reviews, the policies *and* a priced quote. So the sticky bar shows a real
total on first paint instead of flashing a placeholder.

| Section | Controls |
|---|---|
| Photos | Swipe · counter · tap → full gallery |
| Header | Title, location, ★ rating → all reviews |
| Host | Name, listing count, response time |
| About | 6 lines + **Read more** → sheet |
| Where you'll sleep | Horizontal bedroom cards |
| Amenities | 8 + **Show all N** → sheet, grouped by category |
| Reviews | Average, six category bars, **Read all N** |
| Things to know | Check-in/out, pets, smoking, events, minimum stay |
| Cancellation | Summary + **See the full policy** → tier sheet |

Top bar: **← Back**, **♥ Save**.

**The pinned price bar** is the reason the page exists:

* dates set and bookable → total, nights, **Book now** / **Request to book**
* no dates → nightly rate, "Add dates for a total", **Check availability**
* quote returned with errors → the first error in a warning banner, and the
  button does not book

It carries the navigation-bar inset, so the button is never under the gesture
pill.

## 1.4 Checkout

A **wizard**, not a long form. One decision per screen, Back always meaning
back a step, progress bar so the end is visible from the start. A seven-field
scroll on a phone loses people at the third field.

```
  DATES ──▶ GUESTS ──▶ REVIEW ──▶ PAY ──▶ CONFIRMED
    │         │          │         │          │
    └── Back ─┴── Back ──┴── Back ─┘      (no back)
```

Arriving from a listing that already had dates skips straight to Review —
re-asking for what was just chosen is insulting.

**Step 1 · Dates.** The full calendar, with the listing's own rules applied.
The strip above shows the range and nights; **Clear** resets it.

**Step 2 · Guests.** The four steppers, with two refusals computed live: over
occupancy ("This place sleeps 8") and pets where they are not allowed. Both
are tested in the shared module.

**Step 3 · Review.** The place, the stay, and **every line the server sent**,
in its order, with its own caption. No re-derivation, no rounding, no
"miscellaneous fees". Then the payment schedule if there is one, the security
deposit stated as *held, not charged*, the cancellation policy, and a message
box for the host.

**Step 4 · Pay.** Due today in large type, the balance and its date if there
is one, and an honest banner: *"This build uses the simulated payment
processor — no card is charged."* A demo that pretends to take a card is worse
than one that admits it does not. With `STRIPE_SECRET_KEY` set the server
reports `live: true` and this is where the card sheet goes.

Request-to-book listings say instead: *"The host has 24 hours to accept.
Nothing is charged until they do."*

**Step 5 · Confirmed.** ✓, the confirmation code in large selectable type —
it is what a guest reads out on the phone — and **View your trip**, which pops
the whole flow so Back cannot walk into a payment screen.

Two rules hold throughout:

* **The quote is re-fetched, never recomputed.** The server owns pricing and
  re-prices from scratch on submit. A quote that went stale in a pocket cannot
  become a booking at yesterday's price; the client sends what it *showed* so
  the server can say the price moved rather than silently charging more.
* **A double tap cannot double-book.** The submit action refuses a second call
  while the first is in flight, and the button says "Confirming…".

## 1.5 The date picker

The most intricate component in the app, and where a booking flow is won or
lost.

Scrolls vertically through 14 months rather than paging one at a time. A stay
that crosses a month boundary — most of them, once you include a long weekend
at the end of March — is one continuous gesture rather than "select the 30th,
page forward, select the 2nd, hope it took".

Every cell's state is decided **before a finger touches it**:

| State | Renders |
|---|---|
| Selectable | Normal |
| Start / End | Filled circle |
| In range | Band between the endpoints |
| Booked | Struck through |
| Blocked by a rule | Struck through — min-stay not met, wrong arrival day |
| Unavailable | Faded — past, outside the booking window |

Struck-through rather than merely faded, because "unavailable" and "dim
because it's far away" must not look alike.

The band is drawn as a square fill behind circular endpoints, clipped only at
the ends, so a selected span reads as continuous rather than as a row of
separate pills.

**Tapping**, as a two-state machine:

* nothing chosen → this is the check-in
* check-in chosen, later date → this is the check-out
* check-in chosen, earlier date → **restart** from here, not a negative stay
* both chosen → **restart** from here

That last one is what a traveler means by tapping a third date, and what every
good picker does.

**A booked night can still be a check-out.** Someone arrives on the 15th; a
stay ending that morning is fine. Nothing *past* it is reachable.

All of this is `dayState()` and `validateSelection()` in the shared module,
with 20 tests. The screen only draws.

## 1.6 Trips *(tab 3)*

Upcoming · Past · Cancelled. The **next** stay gets a large card with a photo
and a countdown, because "what's happening soon" is the only question anyone
opens this tab to answer.

### Trip detail

| Section | Controls |
|---|---|
| Hero | Photo → the listing |
| Status | Chip |
| Confirmation code | Large, selectable |
| Your stay | Dates, guests, check-in/out, **address** |
| Payment | Total, paid, still to pay, refunded, each instalment |
| Your host | Name, phone |
| Actions | **Write a review** · **View the listing** · **Cancel this trip** |

The address shows *"Shared once the booking is confirmed"* rather than nothing
— the server enforces the rule, and explaining the gap is better than leaving
one.

**The cancel dialog leads with the refund**, not with a warning:

> **$906.94 would be refunded**
> Cancelled 52 days before check-in. 50% refund 30–59 days before check-in.

Computed by the server against the frozen quote and the tier that applies
today. Putting that number in front of the decision is the difference between
a dialog and a support ticket.

### Writing a review

Overall stars → six category rows → title → body. Asking for prose before a
rating gets fewer reviews and worse ones; a tap is cheap and the typing follows
the commitment. The 10-character minimum is stated up front, not enforced on
submit.

## 1.7 Inbox *(tab 4)*

**One screen serves both sides.** The server resolves each row's title,
subtitle and photo per audience — a traveler sees the host, a host sees the
guest — so the only difference between the two inboxes is which endpoint is
called. Two near-identical screens would drift apart within a month.

Unread rows are **bolder**, not a different colour: weight survives a
colour-blind eye and dark mode both.

### Thread

Newest at the bottom, composer pinned above the keyboard, list jumps to the end
when a message arrives. The reservation is in the header and tappable — a host
answering "can we check in early?" needs the dates without leaving.

The squared corner of a bubble points at its sender: the cheapest possible
"who said this". System notes are centred and quiet, so they read as a record
rather than as something someone said. "Mine" flips with the audience, which is
exactly why one screen can serve both sides.

The composer grows to four lines then scrolls; one that eats the screen hides
the thread.

## 1.8 Saved *(tab 2)*

A two-column grid of cover photos, because a wishlist is remembered visually —
"the one with the blue door" — and a list of names is how people lose track.

**+** creates one. Opening a wishlist reuses the search card, so a saved
listing looks the same everywhere it appears, ♥ included — which un-saves in
place rather than sending anyone back to the listing.

## 1.9 Account *(tab 5)*

Also the door to the host area and to a cleaner's job list. Neither gets a
permanent tab.

| Row | Goes to |
|---|---|
| Profile header | Personal details |
| Reviews to write | Each → the review form |
| Host dashboard *or* List your place | Host area / onboarding |
| My cleaning jobs *(hosts)* | The cleaner's list |
| Personal details | Name, phone, currency |
| Settings | Payments, API, sign out |

Reviews you owe are **offered here, not nagged for elsewhere**. A prompt on the
home screen is an interruption; a card on the account screen is a to-do list
you chose to look at.

Email is shown disabled with *"Contact support to change this"* — changing an
email is an identity change with a verification flow behind it, not a text
field.

Sign-out clears the local token **whether or not the call reaches the server**,
because otherwise sign-out fails exactly when someone most wants it to work.

---

# Part 2 — Host

## 2.1 Today *(host tab 1)*

A host opens this between other things — in a car park, mid-conversation. So it
answers "is anything wrong, and what do I do next" in the first screenful and
puts the analytics below the fold.

**Requests come first**, because one left unanswered for 24 hours expires and
the booking is lost. They are decidable **inline**:

| Control | Does |
|---|---|
| **Accept** | Confirms, right there |
| **Decline** | Declines |
| Card body | Opens the reservation |

Accept is primary and Decline is a plain text button — not because declining is
discouraged, but because accepting is far more common and the two must not be
equally easy to hit by accident. The 24-hour expiry is on the card.

Below: three tappable counts (Arriving · Unread · Occupancy), a plain
**"Nothing needs you right now"** when there is nothing, arrivals, revenue with
year-on-year pacing, a twelve-bar chart, and per-listing occupancy.

The chart is drawn with boxes. A charting library for twelve bars is 400 KB
and a theming problem, and a month with revenue always shows at least a sliver
so "small" and "none" look different.

**Traveling** in the top bar switches back.

## 2.2 Calendar *(host tab 2)*

The hardest screen to fit on a phone and the one hosts open most.

A desktop PMS draws properties × days; 393dp will not hold that legibly. So
this is a **vertical timeline per listing** — each property a horizontally
scrolling strip of days, the strips scrolling together vertically. Each strip
scrolls on its own: syncing them looks tidier and makes one-handed use worse,
because the strip under the thumb is the one being read.

A cell says four things in 48 × 64dp:

| | |
|---|---|
| Fill | available · booked · held · blocked |
| Number | Day of month, bold on a check-in |
| Second line | Rate, or the guest's name |
| Dot | The rate came from a rule, not the base |

`isCheckIn`/`isCheckOut` **notch the ends** of a booking bar, which is what
makes a back-to-back visible instead of looking like one long stay.

Status is carried by fill **and** by text, never by colour alone — roughly one
host in twelve cannot reliably separate the green from the red. A key sits at
the top.

**Tapping a day**: a booked one opens the reservation (moving a guest is a
reservation action, not a calendar one); anything else opens the edit sheet —
rate, minimum stay, an "apply through" date, and **Block / Unblock**. One call
for all three, because they are one decision: splitting it would let two
succeed and one fail, leaving the calendar in a state nobody asked for.

## 2.3 Bookings *(host tab 3)*

Status chips (All · Requests · Confirmed · Completed · Cancelled) and a search
by guest name or reference — the two things a host has when someone rings up.

### Reservation detail

| Section | |
|---|---|
| Guest | Name, email, phone, party · **Message this guest** |
| Stay | Dates, nights, booked-on, source |
| Money | Guest pays → commission → **you receive**, and every instalment |
| Actions | **Accept** · **Decline** · **Cancel** · **Charge now** |

Money is shown as arithmetic rather than as a figure to be taken on trust. An
outstanding balance gets a **Charge now** button next to it.

Declining requires a reason, because the guest sees it and a bare decline is
the worst version of a no. Cancelling says *"host cancellations affect your
standing"* before the tap rather than after — that is fairer.

## 2.4 Cleaning *(host tab 4)*

See §3.

## 2.5 More *(host tab 5)*

Listings · Guest messages · Earnings · Reviews · Cleaners & staff · Switch to
traveling. All daily-ish rather than hourly, so they live one tap down and the
bar keeps its five slots for what a host opens between tasks.

### Listings

Each row carries **upcoming** and **pending** counts, so a host with twelve
listings can see which one to open without opening any of them.

### Listing editor

A **hub**, not one long form. The four fields changed often — title, headline,
base rate, cleaning fee — are inline; everything else is a labelled row:
Calendar · Pricing rules · Photos · Amenities · House rules · Stay rules ·
Fees & taxes · Channels. Plus **Publish / Unpublish** and **Preview** (opens
the listing exactly as a guest sees it).

Rate fields are in dollars and multiply by 100 exactly once on the way out.
Money is minor units everywhere else.

### Pricing rules

The rules that layer over the base rate, **in priority order** — because that
order is *why* a given night costs what it does, and a host debugging a price
needs the stack rather than the result.

### Earnings

Next payout leads: gross → commission → adjustments → **you receive**, shown
as arithmetic. **Run this payout now**. Then the monthly chart and the payout
history with references.

### Reviews

Responding is **inline**. A host who has to open a second screen to answer a
three-star review usually does not, and an unanswered three-star review costs
more than the review itself. The reply field says *"Everyone sees this, not
just the reviewer."*

---

# Part 3 — Housekeeping

## 3.1 The board

Grouped **by day**, because "what has to happen on Thursday" is the actual
question — a flat list sorted by anything else answers a question nobody asked.

Three counts sit above the schedule because they are the three ways
housekeeping fails:

| | |
|---|---|
| **Unassigned** | A job with nobody on it |
| **Same-day** | A turnover with no slack |
| **Overdue** | Past its date, unfinished |

**↻ Generate turnovers** is idempotent server-side — enforced by a partial
unique index, not an application check that could race — so it is safe to press
as often as anyone likes and needs no confirmation. It reports back: *"Created
7 jobs"* or *"Everything already has a turnover."*

A job card carries everything needed to decide without opening it: property,
assignee, window, progress bar, cost, and the **next arrival**. A same-day
turnover is flagged in red rather than being something you work out from two
dates.

## 3.2 My jobs

A cleaner's own list. The most constrained screen in the app: used one-handed,
outdoors, on a cracked screen, sometimes with gloves. Big rows, big targets, no
filters, no tabs — just what you are doing, soonest first.

## 3.3 A job

The checklist **is** the screen. 56dp rows, not 48, because it is tapped with a
gloved thumb. Each tap posts immediately rather than batching: a cleaner who
loses signal halfway through must not lose the ticks.

| Section | |
|---|---|
| Header | Status, same-day flag, property, date, window, blocked reason |
| Context | Guest leaving · **next arrival** · assignee · cost |
| Checklist | Tap a row to tick it. Optional items are labelled; required is the default |
| Actions | **Assign / Reassign** · **Can't do this job** |
| History | Every event, in a sentence |

The primary button changes with the state:

```
unassigned  → Assign someone
assigned    → Start this job
in_progress → Mark it done      ← disabled while required items are outstanding
done        → Verify and sign off
```

**Complete is disabled with the reason named** — *"2 required items are still
outstanding"* — stated *above* the disabled button so it never reads as "this
is broken". The server refuses it too, and that is the real rule; this just
means the refusal never arrives as a surprise.

The assign sheet filters to cleaners who cover this property, using the same
rule the server enforces, so a name that cannot be assigned is never offered.

Blocking takes free text rather than a list, because the real reasons are
always specific: *"no key in the lockbox"*, *"guest still there"*.

## 3.4 Cleaners & staff

Name, role, phone, coverage, rate. An empty property list shows as **"all
listings"** rather than as a blank. Removing someone **deactivates** rather
than deletes — the person who cleaned that property in March is still the
person who cleaned it.

---

# Part 4 — How it is built

## The state model

```kotlin
sealed interface UiState<out T> {
    data object Loading
    data class Content<T>(val value: T, val refreshing: Boolean = false)
    data class Empty(val title: String, val body: String?)
    data class Failure(val message: String, val retryable: Boolean, val fields: Map<String, String>)
}
```

Every loading screen renders from a `when` over this, which is how the
impossible combinations stop existing: there is no way to be loading *and*
showing an error, or to have data *and* an empty state. That family of bug — a
spinner over stale content, an error toast behind a loaded list — is a
state-modelling bug, and this is the fix.

`Empty` is deliberately separate from `Failure`. "No trips yet" is a
successful load, and offering **Try again** on it teaches people the button
does nothing.

Errors carry the API's **per-field bag**, so a signup form puts "That email is
already registered" under the email box rather than in a snackbar the user has
to map back to an input.

## No ViewModels

Every screen does the same thing: call one repository function on a background
thread, hold the result, offer a retry. That is three lines of real logic and
about thirty of ceremony, so the ceremony lives once in `Loader`:

```kotlin
val trips = rememberLoader(
    emptyWhen = { it.isEmpty },
    emptyTitle = "No trips yet",
) { Services.bookings.trips() }
```

`refresh()` reloads **under** the current content rather than replacing it with
a spinner. Replacing a loaded list because someone tapped a heart is how a
screen loses its scroll position for no reason.

`Action` handles mutations: tracks `busy` so a button can show a spinner and
**refuse a second tap**, and holds the error next to the control that caused
it.

When a screen needs more than load/show/retry — the booking flow, the search
filters — it holds its own state explicitly instead. This is not a
state-management framework.

## No dependency-injection framework

Nine singletons with no configuration. A DI framework would add a compiler
plugin, a scope vocabulary and a class of build-time error to wire them up.
When the graph grows a real shape, that trade changes. It has not yet.

## No third-party dependencies in `:shared`

JSON is parsed by hand — ~250 lines, no annotation processor, no proguard rule
to remember, no KSP version to keep in step with Kotlin, and no "no serializer
found" failure that a compiler never catches.

Decoding assumes **a missing field is a gap, not a crash**. A phone outlives
the server build it was compiled against; someone is always running last
month's APK. `str("title")` on an absent key returns `""` and the screen
renders with a hole instead of a stack trace.

## The transport seam

`java.net.http` **does not exist on Android**. A shared module using it
directly would compile on the JVM and crash on a phone. So `:shared` defines
`HttpEngine`, ships a JDK implementation for tests, and `:app` supplies one
over `HttpURLConnection` — ~60 lines, works on every supported API level,
versus 900 KB of OkHttp for plain JSON to one host.

A third implementation falls out for free: a fake, which is what lets every
repository be tested without a server.

## Accessibility

Not a pass at the end; a constraint throughout.

* **Nothing tappable is under 48dp.** Chips look 36 and are padded to 48. A
  chip row is the densest set of targets in the app and the easiest to mis-tap.
* **Nothing icon-only is unlabelled.** A booking flow that cannot be completed
  with TalkBack is not a finished booking flow.
* **Composite content is one node.** A search card is spoken as a sentence, not
  as nine fragments. A rating is "Rated 4.75 out of 5, from 4 reviews", never
  "star, four point seven five, four".
* **Decorative images are removed from the tree**, not given empty labels.
* **Status is never colour alone.** Unread is bolder. Unavailable is struck
  through. A booked calendar night says so in text.
* **Dynamic type is respected** — every size is `sp`, every container grows.

## Theming

The web app's palette, scale and spacing, duplicated rather than shared —
there is no sane way to share a CSS custom property with a Compose theme, and
drift is caught by looking at the two side by side.

Dark mode is tuned rather than inverted: surfaces sit lighter than pure black,
because a screen of listing photography against #000 makes every image look
like it is floating, and OLED smearing on scroll is worse than the battery
saving.

**Not Material You.** A booking app's brand is not a suggestion, and a listing
photo beside a wallpaper-derived accent reads as a bug rather than as
personalisation.

Semantic colours Material3 has no slot for — success, warning, danger, info,
muted, star — come through `VrboTheme.colors`, and the shared module's `tone`
strings map onto them, so a "confirmed" chip looks the same everywhere.

---

# Part 5 — Shipping to Google Play

## Build

```bash
gradle -p android :app:bundleRelease   # → app/build/outputs/bundle/release/
```

Play needs an **App Bundle**, not an APK. Language, density and ABI splits are
enabled, which is what makes the download smaller than the universal APK it
replaces.

## Signing

`keystore.properties` at `android/` — **gitignored**, and never commit it or
the keystore:

```properties
storeFile=../release.keystore
storePassword=…
keyAlias=vrbo
keyPassword=…
```

When absent, the release build falls back to the debug key. A fresh clone
produces an APK to look at but not one Play will accept, which is the correct
failure mode.

Enrol in **Play App Signing**: Google holds the app signing key and you hold
only the upload key, so a lost laptop is a key rotation rather than a dead app.

## Before the first upload

- [ ] `applicationId` — `com.vrbo.app` is a placeholder and cannot ship as-is
- [ ] `versionCode` increments on **every** upload, no exceptions
- [ ] Privacy policy URL — required, and Play checks that it resolves
- [ ] **Data safety form** — declare what is collected. This app: email, name,
      phone, booking history. Not shared with third parties. The session token
      is excluded from cloud backup and device transfer.
- [ ] Content rating questionnaire
- [ ] Target audience — 18+, since it takes payments
- [ ] Store listing: icon 512×512, feature graphic 1024×500, at least two phone
      screenshots
- [ ] `assetlinks.json` at `https://<domain>/.well-known/` so the App Links
      verify rather than showing a chooser
- [ ] `API_BASE_URL` points at production HTTPS — it does in the release build
- [ ] Test the **release** build, not just debug: R8 is on, and a proguard
      problem only appears there

## What the app declares

| | |
|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | Required |
| `POST_NOTIFICATIONS` | Runtime on 33+; the app works without it |
| `CAMERA` | Proof-of-clean photos. `required="false"` — a phone without one still runs everything else |
| `ACCESS_COARSE_LOCATION` | Map and "near me". Optional |

minSdk 24 covers ~98% of active devices. targetSdk 35 is Play's current
requirement.

Cleartext HTTP is confined to the **debug** manifest and to
10.0.2.2/localhost, so the release build cannot gain it by accident.

---

# Index of every screen

| Screen | Route | File |
|---|---|---|
| Explore | `home` | `feature/home/HomeScreen.kt` |
| Search | `search?q=` | `feature/search/SearchScreen.kt` |
| Listing | `listing/{id}` | `feature/listing/ListingScreen.kt` |
| Gallery | `listing/{id}/photos` | `feature/listing/GalleryScreen.kt` |
| Reviews | `listing/{id}/reviews` | `feature/listing/GalleryScreen.kt` |
| Checkout | `book/{id}` | `feature/booking/BookingScreen.kt` |
| Trips | `trips` | `feature/trips/TripsScreen.kt` |
| Trip detail | `trip/{id}` | `feature/trips/TripsScreen.kt` |
| Write a review | `review/{id}` | `feature/trips/TripsScreen.kt` |
| Inbox | `inbox` | `feature/inbox/InboxScreen.kt` |
| Thread | `thread/{id}` | `feature/inbox/InboxScreen.kt` |
| Saved | `saved` | `feature/saved/SavedScreen.kt` |
| Wishlist | `wishlist/{id}` | `feature/saved/SavedScreen.kt` |
| Account | `account` | `feature/account/AccountScreen.kt` |
| Personal details | `account/profile` | `feature/account/AccountScreen.kt` |
| Settings | `account/settings` | `feature/account/AccountScreen.kt` |
| Sign in | `signin` | `feature/auth/AuthScreens.kt` |
| Sign up | `signup` | `feature/auth/AuthScreens.kt` |
| Today | `host` | `feature/host/HostDashboardScreen.kt` |
| Host calendar | `host/calendar` | `feature/host/HostCalendarScreen.kt` |
| Bookings | `host/reservations` | `feature/host/HostReservationScreens.kt` |
| Reservation | `host/reservation/{id}` | `feature/host/HostReservationScreens.kt` |
| Listings | `host/listings` | `feature/host/HostListingScreens.kt` |
| Listing editor | `host/listing/{id}` | `feature/host/HostListingScreens.kt` |
| Pricing rules | `host/listing/{id}/rates` | `feature/host/HostListingScreens.kt` |
| Earnings | `host/earnings` | `feature/host/HostMoreScreens.kt` |
| Host reviews | `host/reviews` | `feature/host/HostMoreScreens.kt` |
| More | `host/settings` | `feature/host/HostMoreScreens.kt` |
| Cleaning board | `host/housekeeping` | `feature/housekeeping/HousekeepingScreens.kt` |
| My jobs | `jobs` | `feature/housekeeping/HousekeepingScreens.kt` |
| A job | `task/{id}` | `feature/housekeeping/HousekeepingScreens.kt` |
| Cleaners & staff | `host/housekeeping/staff` | `feature/housekeeping/HousekeepingScreens.kt` |

## Deep links

Both `https://vrbo-replica.example/…` and `vrbo://…`:

```
/stays/{id}?checkIn=&checkOut=&adults=   → the listing, dates applied
/trips/{id}                              → a trip
/search?destination=                     → a search
/inbox/{id}                              → a thread
/host, /host/calendar, /host/housekeeping
/task/{id}, /jobs
```

Anything unrecognised opens the app normally. A deep link that fails should
never be a dead end.
