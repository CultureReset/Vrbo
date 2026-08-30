# 03 — Traveler frontend

Every screen a guest sees, section by section: what it shows, where the data
comes from, and what each control does.

Source: [`apps/web/src/app/`](../apps/web/src/app/)

## Route map

| Route | File | Rendering | Purpose |
|---|---|---|---|
| `/` | `page.tsx` | Server, 60s cache | Home — search entry, destinations, featured |
| `/search` | `search/page.tsx` + `results.tsx` | Server shell, client interaction | Results, filters, map |
| `/stays/[id]` | `stays/[id]/page.tsx` | Server | Listing detail |
| `/book/[id]` | `book/[id]/page.tsx` | Client | Checkout |
| `/trips` | `trips/page.tsx` | Client | Trip list |
| `/trips/[id]` | `trips/[id]/page.tsx` | Client | Trip detail, cancel, review |
| `/saved` | `saved/page.tsx` | Client | Wishlists |
| `/inbox`, `/inbox/[id]` | `inbox/…` | Client | Messages |
| `/account` | `account/page.tsx` | Client | Profile, password, accounts |
| `/login`, `/signup` | | Client | Auth |

**Why the split:** public pages that need to be crawlable and shareable render on
the server, so a pasted search URL or listing link arrives with content already in
the HTML. Everything behind a login renders on the client, where SSR would buy
nothing and complicate cookie handling.

---

## Shared chrome

### Header — `components/chrome.tsx`
Logo, contextual nav, and either sign-in buttons or an avatar that opens the
account sheet. Nav links are hidden on phones (the tab bar covers them) and
hidden in the host area (the sidebar covers them).

### Bottom tab bar — same file
**The primary navigation below 768px.** Five destinations, each a 60px target.
The set changes by context: a host in `/host/…` gets Today · Calendar · Bookings ·
Inbox · Earnings instead of the traveler's Explore · Saved · Trips · Inbox ·
Account. Unread counts render as a badge.

It hides itself on screens that own the bottom edge — listing detail, checkout,
and message threads — because stacking a booking bar on top of it would burn
120px of a phone screen and bury the primary action under secondary navigation.

### Session — `components/session.tsx`
One `/auth/me` call on mount, shared by everything. Supplies the user, their
partner accounts, the active account, and unread badge counts. `refresh()` is
called after any action that changes those.

---

## `/` — Home

| Section | What it does | Data |
|---|---|---|
| **Hero + search bar** | The single entry point to search | — |
| **Trust row** | Three propositions: whole homes, real reviews, confident booking | static |
| **Popular destinations** | Horizontal snap rail of cities with a "from" price | `GET /destinations` |
| **Guest favourites** | Six top-rated listings as cards | `GET /search?sort=rating_desc` |
| **Host CTA** | Route into partner onboarding | — |

### The search bar — `components/search-bar.tsx`

Two renderings of one piece of state.

**On a phone:** a single tap target showing the current selection. Tapping opens
a sheet that asks one question at a time — where, then when, then who — with a
Next button chaining them. Cramming three inputs into a 390px row makes each too
small to hit reliably; this is the fix.

**From 768px:** the familiar inline three-part bar with a search button.

Both write the same query string: `q`, `checkIn`, `checkOut`, `adults`,
`children`, `infants`, `pets`.

---

## `/search` — Results

`search/page.tsx` fetches on the server so the URL is shareable and crawlable,
then hands off to `results.tsx` for all interaction.

### Filter rail
Horizontally scrollable chips. Never wraps, so it costs one row at any width.

| Control | Effect |
|---|---|
| **Filters** | Opens the full filter sheet; badge shows how many are active |
| **Sort** | Recommended · price ↑ · price ↓ · top rated · newest |
| **Instant Book** | Toggles immediately |
| **Pet friendly** | Toggles immediately |
| Pool / Hot tub / Waterfront / Ski-in / Beach | Amenity toggles |

Every change is written to the URL with `router.replace`, so results are
shareable and the back button steps through refinements.

### Filter sheet
Draft state — nothing applies until **Show results**, so a half-set filter never
triggers a fetch.

| Section | Notes |
|---|---|
| Price per night | Min/max, with a live histogram from the facet data |
| Bedrooms | 1+ … 6+ |
| Property type | Chips with facet counts from the current result set |
| Amenities | Every filterable amenity |
| Guest rating | 4+ / 4.5+ / 4.8+ |

Facets describe the **filtered** set, so the counts a user sees are the counts
they get by applying that filter.

### Result cards — `components/listing-card.tsx`
Each card is a horizontal snap rail of up to six photos with dot indicators —
swiping through photos without leaving the results list is the biggest single
difference between a usable mobile marketplace and a frustrating one.

The card shows location, rating, title, `type · beds · baths · sleeps`, and
price. **With dates in the query the price is a real quote** — average nightly
and stay total from the pricing engine, not the advertised base rate.

The heart is optimistic: it flips instantly and reverts on failure. Signed-out
users are sent to sign-in with a `next` parameter back to the listing.

### Map view
A toggle, not a split pane — a 390px screen cannot show both usefully.

Pins are priced and tappable; tapping one shows that listing's card beneath the
map. The projection is schematic (no tile provider, no API key) and still does
the job a map does here: relative position, and a route into the listing.

### Availability filtering
When the query carries dates, unavailable listings are **removed** rather than
shown greyed out. A result page full of "not available" cards is worse than a
shorter honest one.

---

## `/stays/[id]` — Listing detail

Server-rendered with `generateMetadata`, so shared links get a real title,
description and preview image.

### Gallery — `stays/[id]/gallery.tsx`
**Phone:** full-bleed horizontal snap rail with an `n / total` counter. Swiping
is the gesture people already use for photos, and it costs no vertical space.
**Tablet+:** hero-plus-grid mosaic with a "Show all" button.
Both open the same full-screen viewer (arrow keys, Escape, captions).

### Sections in order

| Section | Contents |
|---|---|
| **Header** | Title, rating, location, Instant Book badge, headline |
| **Facts row** | Guests · bedrooms/beds · baths · size |
| **Host card** | Display name, account type, listing count, verification |
| **About** | Description, paragraph-split |
| **Where you'll sleep** | Card per bedroom with its bed configuration |
| **What this place offers** | Amenities grouped by category, popular first |
| **Reviews** | Average, six category bars, recent reviews with host responses |
| **Where you'll be** | City-level map. Exact address released after confirmation |
| **Things to know** | House rules and the cancellation ladder with refund percentages |
| **More from this host** | Other listings on the same account |

### The booking panel — `stays/[id]/booking-panel.tsx`

One piece of state, rendered twice.

**Below 1024px — sticky bottom bar:** price, a summary line, and one action.
That is all that fits at 390px without shrinking the tap target below 44px.
Everything else happens in the sheets it opens.

**Above 1024px — sticky side card:** price, dates, guests, the full breakdown and
the action, following the reader down the page.

| Control | Behaviour |
|---|---|
| **Dates** | Opens the date picker with real unavailable nights from `GET /properties/:id/availability` |
| **Guests** | Steppers. Infants are labelled "not counted toward occupancy". Pets appear only if house rules allow them |
| **Reserve / Request** | Label follows `instantBook`. Signed-out users get sign-in with a return path |
| **Price breakdown** | Every line with its explanation; a sheet shows the full ladder |

The quote refetches whenever dates or guests change, and comes from the same
engine that will bill the booking. If the stay is unbookable, the reason appears
in place — "This stay requires at least 5 nights" — rather than as a failure.

### The date picker — `components/date-picker.tsx`

A vertically scrolling list of months, not a paged calendar. Scrolling is the
gesture people already use, and it removes the "next month" tap that a paged
picker demands for almost every real booking.

- First tap sets check-in, second sets check-out.
- Tapping a date **before** the current check-in restarts the selection rather
  than refusing it — that is what people expect.
- Unavailable nights are struck through and unselectable.
- A range is only offered if **every** night in it is free, so the picker can
  never propose a range that straddles a booked night.
- A booked night is still selectable as a **check-out**, because departure
  morning is not an occupied night.
- Minimum stay is enforced as you drag.

The picker allows exactly what the server accepts. There is no way to select a
range and then be told no.

---

## `/book/[id]` — Checkout

One screen, not a wizard.

| Section | Notes |
|---|---|
| **Trip summary** | Photo, title, host, dates, nights, guests |
| **Lead guest** | Pre-filled from the signed-in profile |
| **Message to host** | Optional on instant-book, required on request-to-book |
| **Payment** | Schedule shown explicitly. Simulated in this build |
| **Cancellation** | The policy being agreed to |
| **Sticky bar** | Total, a breakdown link, and Confirm |

**The quote is re-fetched here**, not carried through the URL. A price shown at
checkout must be one the server will honour, not one the client remembers.

On success: `POST /bookings`, then redirect to `/trips/:id?new=1` for the
confirmation state.

---

## `/trips` and `/trips/[id]`

The list segments into Upcoming · Past · Cancelled.

Trip detail is ordered by what a guest needs **standing outside the door**:

1. **Your stay** — dates, check-in window, guests, confirmation code
2. **Address** — released only once confirmed; before that, an explanatory notice
3. **Host** — contact and a route into the message thread
4. **Payment** — the frozen breakdown and every payment with its status
5. **Actions** — review (if completed), or cancel

### Cancellation
The refund is shown **before** the button: what comes back, what does not, and
the tier that produced it, from `previewRefund`. A refund figure discovered after
the fact is the fastest route to a support ticket.

### Review
Star picker, optional title, body. The sheet explains the double-blind rule so
the delay in publication is not a surprise.

---

## `/saved`

Multiple named lists, segmented control when there is more than one. Each list
renders full listing cards. The heart on any card toggles membership of the
default list without making the user choose one first.

---

## `/inbox` and `/inbox/[id]`

`components/messaging.tsx` — **one implementation serves both sides** of the
marketplace. Only the endpoint prefix differs (`/inbox` vs `/partner/inbox`); the
API decides which side the caller is on and returns the right counterparty and
unread counter.

The thread shows the property and, when there is one, a link to the reservation.
Guest and host messages are chat bubbles; lifecycle events render as centred
system cards. The composer is sticky above the safe-area inset.

---

## `/account`

Profile summary with member-since and verification, partner accounts (or a route
into onboarding), editable personal details, and a password change that signs out
every other device.

---

## Patterns worth reusing

**Sheets over modals.** `components/ui.tsx` `Sheet` slides up from the bottom on
phones and becomes a centred dialog from 768px. Everything that would be a modal
is a sheet, so it is always within thumb reach.

**Optimistic where it's safe.** The save heart flips instantly. Booking and
cancellation never do — money must not appear to have moved before it has.

**Draft state before commit.** Filters and calendar edits collect into a draft
and apply on an explicit button, so a half-set state never fires a request.

**Errors in place.** `ApiError.fields` maps to inputs, so validation renders
inline rather than as a banner the user has to correlate.
