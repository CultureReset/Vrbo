# 07 — Mobile & Android UX

The interaction model in detail: what the phone experience is, why each decision
was made, and how it maps to a native Android app if you build one.

## What was built, and what wasn't

This platform ships a **mobile-first responsive web app** that is installable as
a PWA. On an Android phone it runs in Chrome, and "Add to home screen" gives it
an icon, a splash screen, and a standalone window with no browser chrome — it
looks and behaves like an app.

**There is no native Android (Kotlin/Compose) app in this repository.** That was
a deliberate scoping call: a second native client would have doubled the
surface without changing any of the platform mechanics you asked to understand,
and it cannot be exercised in this environment. What is here instead is:

- a genuinely mobile-first UI, designed at 390px first and widened out — not a
  desktop layout squeezed down;
- the complete interaction model specified below, which is what a native app
  would implement;
- a REST API that a native client consumes unchanged — token auth via
  `Authorization: Bearer` is already supported alongside cookies precisely so a
  native client needs no server work.

The last section maps every pattern here onto its Android equivalent.

---

## The target

| | |
|---|---|
| Primary viewport | **390 × 844** (iPhone 14/15, Pixel 7/8 class) |
| Design order | phone → tablet (768px) → desktop (1128px) |
| Minimum touch target | **44 × 44 px**, tab bar targets are 60px tall |
| Thumb zone | Primary actions live in the bottom third; destructive ones never do |
| Safe areas | `env(safe-area-inset-*)` on all fixed chrome |
| Form font size | **16px** — anything smaller makes iOS Safari zoom on focus |

---

## Navigation

### The bottom tab bar
Five destinations, always reachable, always in thumb range.

**Traveler:** Explore · Saved · Trips · Inbox · Account
**Host:** Today · Calendar · Bookings · Inbox · Earnings

The set switches on the `/host` prefix, because a host's primary job is not
searching for stays. Unread counts render as a badge on the Inbox tab.

**It hides itself on three screens** — listing detail, checkout, and message
threads. Those own the bottom edge with a booking bar or a composer, and
stacking two bars would burn 120px of a 844px screen while burying the primary
action under secondary navigation.

### Above 768px
The tab bar disappears entirely and the header takes over. The host area gains a
persistent sidebar; below 900px that becomes a horizontally scrolling segmented
control, so nine sections cost one row instead of a hamburger and a hidden menu.

---

## Sheets, not modals

Every dialog is a bottom sheet on a phone (`components/ui.tsx` → `Sheet`) and the
same component becomes a centred dialog from 768px. Nothing that uses it knows
which.

Why sheets: a centred modal on a 390px screen puts its buttons in the middle of
the display, which is the hardest place to reach one-handed. A sheet's actions
are at the bottom edge, where the thumb already is.

Each sheet has a grip handle, an optional header with a close button, a scrolling
body, and a sticky footer for actions. Escape closes; the body is frozen behind
it; focus moves into the panel on open.

---

## The five interactions that matter

### 1. Search — one question at a time

Tapping the search bar opens a sheet asking **Where**, then **When**, then
**Who**, chained with a Next button.

Cramming three inputs into a 390px row makes each too small to hit reliably, and
a date picker inside a cramped popover is worse. One decision per screen, each
with the full width, is the fix. From 768px the same state renders as the
familiar inline three-part bar.

### 2. Dates — a scrolling list of months

`components/date-picker.tsx`. Not a paged calendar.

Scrolling is the gesture people already use, and it removes the "next month" tap
that a paged picker demands for almost every real booking — bookings are rarely
in the current month.

| Behaviour | Detail |
|---|---|
| First tap | Sets check-in |
| Second tap | Sets check-out |
| Tap before check-in | **Restarts** the selection rather than refusing — that is what people expect |
| Unavailable nights | Struck through, unselectable |
| Ranges | Only offered when **every** night in the range is free, so the picker can never propose a range straddling a booked night |
| Check-out on a booked night | **Allowed** — departure morning is not an occupied night |
| Minimum stay | Enforced live as you drag |
| Cells | 44px minimum, hover preview of the range |

The picker allows exactly what the server accepts. There is no way to select a
range and then be told no.

### 3. Photos — swipe, don't tap

Both the search card and the listing gallery are horizontal snap rails.

**On result cards**, this is the single biggest difference between a usable
mobile marketplace and a frustrating one: you can flick through six photos of
each listing without leaving the results list. Dot indicators track position.

**On the listing page**, a full-bleed rail with an `n / total` counter. Full
bleed costs no vertical space and matches the gesture people already use for
photos. Tapping opens a full-screen viewer with arrow-key and Escape support.

From 768px the gallery becomes the familiar hero-plus-grid mosaic.

### 4. The sticky booking bar

The most important control on the platform.

Below 1024px it is fixed to the bottom edge: **price, a summary line, and one
action**. That is all that fits at 390px without shrinking the tap target below
44px. Dates, guests and the full price breakdown each open a sheet.

Above 1024px the same state becomes a sticky side card that follows the reader
down the page.

The action label follows the listing: **Reserve** for instant-book, **Request**
otherwise, with "The host has 24 hours to respond. You won't be charged yet."
underneath — the ambiguity between those two is a real source of abandoned
bookings.

### 5. The PMS calendar

The hardest thing to get right on a phone, and the reason for two modes.

**Month mode** — a 7-column grid, one property, 44px cells, each showing the
resolved nightly rate. Colour encodes status (white available, blue booked, amber
held, grey blocked). Tap a start date, tap an end date, and the range editor
sheet opens. Nights occupied by a reservation are not selectable.

**Rows mode** — every listing as a row, 30 nights across, scrolling horizontally
with a **frozen name column**. This is the view a manager scans for gaps, and it
is the one layout here that genuinely needs horizontal scroll.

---

## Responsive strategy

Content adapts by **changing form**, not by shrinking.

| Content | Phone | Desktop |
|---|---|---|
| Reservations, payouts | Cards | Tables |
| Search filters | Full-height sheet | Same sheet as a dialog |
| Host navigation | Scrolling segmented control | Persistent sidebar |
| Booking control | Fixed bottom bar | Sticky side card |
| Gallery | Snap rail | Hero mosaic |
| Search bar | One target + sheets | Inline three-part bar |

The utilities that drive this are worth calling out, because getting them wrong
is subtle:

```css
@media (max-width: 767.98px) { .hide-mobile  { display: none !important; } }
@media (min-width: 768px)    { .hide-desktop { display: none !important; } }
```

Each **only ever hides**, inside the breakpoint where it applies. An earlier
version tried to restore visibility with `display: revert`, which returns an
element to its *browser default* (`block`, `inline`) rather than the display its
own component class set — silently destroying any flex or grid it was using. The
host segmented control rendered as a vertical stack filling the screen until this
was fixed.

Related: flex and grid children default to `min-width: auto`, which lets a
horizontal scroller inside one push its whole track wider than the viewport. The
listing page had a 596px-wide document on a 393px screen until `min-width: 0` was
set on the relevant containers. **Both bugs were caught by measuring
`documentElement.scrollWidth` against `clientWidth` in a real browser** — worth
adding to any layout check you run.

---

## Performance

| Technique | Where |
|---|---|
| Server rendering | Home, search, listing detail — content is in the HTML on arrival |
| `loading="lazy"` | Every image except the first in a rail |
| Aspect-ratio boxes | All media, so nothing reflows as images arrive |
| Skeletons | Search results, matching the final card shape |
| Optimistic UI | The save heart flips instantly, reverts on failure |
| Request cancellation | `useResource` discards stale responses by request id, so switching account never shows the wrong data |
| One-call pages | `/properties/:id` and `/partner/dashboard` return everything their screen needs |

---

## Accessibility

- Zoom is **not disabled** (`maximumScale: 5`). Disabling it is an accessibility
  failure; the 16px form fields already stop iOS auto-zoom on focus.
- Every interactive element is a real `<button>` or `<a>`.
- `aria-current="page"` on active nav, `aria-pressed` on toggle chips,
  `aria-selected` on tabs, `role="dialog"` + `aria-modal` on sheets.
- Visible focus rings via `:focus-visible`.
- `prefers-reduced-motion` disables every animation.
- Colour is never the only signal — calendar cells carry text, badges carry
  labels.
- Text contrast meets WCAG AA against its background.

---

## PWA

`public/manifest.webmanifest` — standalone display, portrait-primary, theme
colour matching the header, maskable icon. On Android, Chrome offers "Add to home
screen"; the result launches without browser chrome.

What a PWA does **not** give you on Android: reliable background push (needs
setup and is unreliable across OEM battery managers), deep OS integration
(share targets, contacts), or app-store distribution.

---

## If you build the native Android app

The API needs no changes. `Authorization: Bearer <token>` is already supported
alongside cookies for exactly this. `POST /auth/login` returns the token.

| This app | Android equivalent |
|---|---|
| Bottom tab bar | `NavigationBar` with `NavHost` per tab |
| Bottom sheet | `ModalBottomSheet` |
| Snap rail | `HorizontalPager` |
| Month-list date picker | `LazyColumn` of month grids |
| Sticky booking bar | `Scaffold(bottomBar = …)` |
| PMS calendar grid | `LazyVerticalGrid`, span 7 |
| PMS rows | `LazyRow` inside `LazyColumn`, sticky first column |
| Optimistic heart | Local state + rollback on failure |
| `useResource` | `Flow` + `collectAsStateWithLifecycle` |
| Session context | Repository + `DataStore` for the token |

Recommended shape: Kotlin, Jetpack Compose, Retrofit + kotlinx.serialization,
Coil for images, DataStore for the session token, and a repository layer mirroring
`apps/web/src/lib/api.ts`. The domain types in `packages/shared/src/types.ts` are
the contract to model against.

Three things that would need real work beyond a port:

1. **Push notifications** — FCM for booking requests, messages and arrivals. The
   server-side hooks are the system messages already emitted by the booking
   service.
2. **Offline trips** — cache the confirmed reservation so address and check-in
   details survive no signal at the door. This is the single highest-value native
   feature for a travel app.
3. **Photo upload** — a real pipeline (camera, gallery, resize, direct upload)
   replacing the URL field this build uses.

---

## Verified

The mobile UI was checked in a real Chromium at 390 × 844:

- every page renders with `scrollWidth == clientWidth` (no horizontal overflow)
- no console errors or page errors on any route
- traveler flow: home → search → listing → booking bar
- host flow: dashboard → calendar → reservations → listings → earnings, signed in

Screenshots and the check script are reproducible with the browser Playwright
config in this environment; the two layout bugs described above were both found
this way rather than by eye.
