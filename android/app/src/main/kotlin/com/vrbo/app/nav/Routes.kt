package com.vrbo.app.nav

import android.net.Uri

/**
 * Every destination in the app, in one place.
 *
 * Routes are built through functions rather than string-interpolated at call
 * sites, so an id containing a slash cannot silently produce a route that
 * matches nothing — the failure mode is a screen that never opens and no error
 * anywhere.
 */
object Routes {

    // --- Traveler tabs -----------------------------------------------------

    const val HOME = "home"
    const val SEARCH = "search"
    const val TRIPS = "trips"
    const val INBOX = "inbox"
    const val SAVED = "saved"
    const val ACCOUNT = "account"

    // --- Traveler stack ----------------------------------------------------

    const val LISTING = "listing/{propertyId}?checkIn={checkIn}&checkOut={checkOut}&adults={adults}"
    fun listing(propertyId: String, checkIn: String? = null, checkOut: String? = null, adults: Int = 2) =
        "listing/${enc(propertyId)}?checkIn=${enc(checkIn)}&checkOut=${enc(checkOut)}&adults=$adults"

    const val GALLERY = "listing/{propertyId}/photos"
    fun gallery(propertyId: String) = "listing/${enc(propertyId)}/photos"

    const val LISTING_REVIEWS = "listing/{propertyId}/reviews"
    fun listingReviews(propertyId: String) = "listing/${enc(propertyId)}/reviews"

    const val BOOK = "book/{propertyId}?checkIn={checkIn}&checkOut={checkOut}&adults={adults}"
    fun book(propertyId: String, checkIn: String? = null, checkOut: String? = null, adults: Int = 2) =
        "book/${enc(propertyId)}?checkIn=${enc(checkIn)}&checkOut=${enc(checkOut)}&adults=$adults"

    const val TRIP = "trip/{bookingId}"
    fun trip(bookingId: String) = "trip/${enc(bookingId)}"

    const val THREAD = "thread/{conversationId}?host={host}"
    fun thread(conversationId: String, host: Boolean = false) = "thread/${enc(conversationId)}?host=$host"

    const val WISHLIST = "wishlist/{wishlistId}"
    fun wishlist(wishlistId: String) = "wishlist/${enc(wishlistId)}"

    const val WRITE_REVIEW = "review/{bookingId}"
    fun writeReview(bookingId: String) = "review/${enc(bookingId)}"

    const val SIGN_IN = "signin?next={next}"
    fun signIn(next: String? = null) = "signin?next=${enc(next)}"

    const val SIGN_UP = "signup"
    const val EDIT_PROFILE = "account/profile"
    const val SETTINGS = "account/settings"

    // --- Host --------------------------------------------------------------

    const val HOST_DASHBOARD = "host"
    const val HOST_CALENDAR = "host/calendar"
    const val HOST_RESERVATIONS = "host/reservations"
    const val HOST_LISTINGS = "host/listings"
    const val HOST_INBOX = "host/inbox"
    const val HOST_EARNINGS = "host/earnings"
    const val HOST_REVIEWS = "host/reviews"
    const val HOST_PERFORMANCE = "host/performance"
    const val HOST_SETTINGS = "host/settings"
    const val HOST_ONBOARDING = "host/onboarding"

    const val HOST_RESERVATION = "host/reservation/{bookingId}"
    fun hostReservation(bookingId: String) = "host/reservation/${enc(bookingId)}"

    const val HOST_LISTING = "host/listing/{propertyId}"
    fun hostListing(propertyId: String) = "host/listing/${enc(propertyId)}"

    const val HOST_LISTING_CALENDAR = "host/listing/{propertyId}/calendar"
    fun hostListingCalendar(propertyId: String) = "host/listing/${enc(propertyId)}/calendar"

    const val HOST_LISTING_RATES = "host/listing/{propertyId}/rates"
    fun hostListingRates(propertyId: String) = "host/listing/${enc(propertyId)}/rates"

    // --- Housekeeping ------------------------------------------------------

    const val HOUSEKEEPING = "host/housekeeping"
    const val MY_JOBS = "jobs"

    const val TASK = "task/{taskId}"
    fun task(taskId: String) = "task/${enc(taskId)}"

    const val HK_STAFF = "host/housekeeping/staff"
    const val HK_TEMPLATES = "host/housekeeping/templates"

    private fun enc(value: String?): String = Uri.encode(value.orEmpty())
}

/**
 * The bottom bar.
 *
 * Five items, which is the maximum before the labels stop being readable — and
 * the fifth is Account rather than a sixth feature for exactly that reason.
 * The host area is reached from Account, not from a sixth tab, because most
 * users are not hosts and a permanently-there tab they can never use is worse
 * than one extra tap for the ones who can.
 */
enum class TravelerTab(val route: String, val label: String) {
    HOME(Routes.HOME, "Explore"),
    SAVED(Routes.SAVED, "Saved"),
    TRIPS(Routes.TRIPS, "Trips"),
    INBOX(Routes.INBOX, "Inbox"),
    ACCOUNT(Routes.ACCOUNT, "Account"),
}

/**
 * The host's own bar, shown while anywhere under `host/`.
 *
 * Swapping the whole bar rather than adding tabs is what keeps both modes to
 * five: a host managing a property is doing a different job from a traveler
 * booking one, and the navigation should say so.
 */
enum class HostTab(val route: String, val label: String) {
    DASHBOARD(Routes.HOST_DASHBOARD, "Today"),
    CALENDAR(Routes.HOST_CALENDAR, "Calendar"),
    RESERVATIONS(Routes.HOST_RESERVATIONS, "Bookings"),
    HOUSEKEEPING(Routes.HOUSEKEEPING, "Cleaning"),
    MORE(Routes.HOST_SETTINGS, "More"),
}

/** True while the given route belongs to the host area. */
fun isHostRoute(route: String?): Boolean =
    route != null && (route.startsWith("host") || route.startsWith("task/") || route == Routes.MY_JOBS)

/** Whether the bottom bar should be shown at all on this route. */
fun showsBottomBar(route: String?): Boolean = when {
    route == null -> false
    // Screens that own the bottom edge: a booking bar, a message composer, a
    // full-bleed gallery. Two bars stacked is how a Confirm button ends up
    // under a tab label.
    route.startsWith("book/") -> false
    route.startsWith("thread/") -> false
    route.startsWith("listing/") && route.endsWith("/photos") -> false
    route.startsWith("signin") || route == Routes.SIGN_UP -> false
    route.startsWith("review/") -> false
    route.startsWith("task/") -> false
    else -> true
}
