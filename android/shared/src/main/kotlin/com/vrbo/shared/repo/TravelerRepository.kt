package com.vrbo.shared.repo

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.asArray
import com.vrbo.shared.json.get
import com.vrbo.shared.json.jsonOf
import com.vrbo.shared.json.list
import com.vrbo.shared.json.str
import com.vrbo.shared.model.AuthResult
import com.vrbo.shared.model.Booking
import com.vrbo.shared.model.BookingDetail
import com.vrbo.shared.model.Destination
import com.vrbo.shared.model.Guests
import com.vrbo.shared.model.InboxEntry
import com.vrbo.shared.model.PendingReview
import com.vrbo.shared.model.PropertyDetail
import com.vrbo.shared.model.PropertySummary
import com.vrbo.shared.model.Quote
import com.vrbo.shared.model.Review
import com.vrbo.shared.model.ReviewSummary
import com.vrbo.shared.model.SavedSearch
import com.vrbo.shared.model.SearchPage
import com.vrbo.shared.model.Session
import com.vrbo.shared.model.Thread
import com.vrbo.shared.model.Trips
import com.vrbo.shared.model.Wishlist
import com.vrbo.shared.net.ApiClient
import com.vrbo.shared.state.SearchFilters

/**
 * Everything a traveler does.
 *
 * These are thin by design — build the request, decode the response, return a
 * model. No caching, no threading, no state. A repository that also decides
 * *when* to fetch is a repository you cannot test, and the screens above have
 * a real state holder for that.
 */

class AuthRepository(private val api: ApiClient) {

    fun session(): Session =
        runCatching { Session.from(api.get("/api/auth/me")) }.getOrDefault(Session.signedOut)

    fun signIn(email: String, password: String): AuthResult {
        val result = AuthResult.from(api.post("/api/auth/login", jsonOf("email" to email, "password" to password)))
        api.setToken(result.token)
        return result
    }

    fun signUp(
        firstName: String,
        lastName: String,
        email: String,
        password: String,
        phone: String? = null,
    ): AuthResult {
        val result = AuthResult.from(
            api.post(
                "/api/auth/signup",
                jsonOf(
                    "firstName" to firstName,
                    "lastName" to lastName,
                    "email" to email,
                    "password" to password,
                    "phone" to phone,
                ),
            ),
        )
        api.setToken(result.token)
        return result
    }

    fun signOut() {
        // Best-effort: a failed logout call must still clear the local session,
        // or the user is stuck signed in to a device they wanted to leave.
        runCatching { api.post("/api/auth/logout") }
        api.setToken(null)
    }

    fun updateProfile(
        firstName: String? = null,
        lastName: String? = null,
        phone: String? = null,
        locale: String? = null,
        currency: String? = null,
    ): Session = Session.from(
        api.patch(
            "/api/auth/me",
            jsonOf(
                "firstName" to firstName,
                "lastName" to lastName,
                "phone" to phone,
                "locale" to locale,
                "currency" to currency,
            ),
        ),
    )

    fun changePassword(current: String, next: String) {
        api.post("/api/auth/password", jsonOf("currentPassword" to current, "newPassword" to next))
    }
}

class SearchRepository(private val api: ApiClient) {

    /** The search screen's one call. [SearchFilters] owns the query shape. */
    fun search(filters: SearchFilters, offset: Int = 0, limit: Int = 20): SearchPage =
        SearchPage.from(api.get("/api/search", filters.toQuery() + mapOf("offset" to offset, "limit" to limit)))

    fun destinations(): List<Destination> =
        api.get("/api/destinations").asArray().map { Destination.from(it) }

    /** The amenity catalogue, for the filter sheet. */
    fun amenities(): List<Pair<String, String>> =
        api.get("/api/amenities").asArray().map { it.str("code") to it.str("label") }

    fun savedSearches(): List<SavedSearch> =
        api.get("/api/saved-searches").asArray().map { SavedSearch.from(it) }

    fun saveSearch(name: String, filters: SearchFilters): SavedSearch =
        SavedSearch.from(
            api.post(
                "/api/saved-searches",
                jsonOf("name" to name, "query" to filters.toQuery().mapValues { it.value.toString() }),
            ),
        )

    fun deleteSavedSearch(id: String) {
        api.delete("/api/saved-searches/$id")
    }
}

class ListingRepository(private val api: ApiClient) {

    /**
     * The listing page.
     *
     * Passing dates gets the quote back in the same response, which is what
     * lets the sticky booking bar show a real total on first paint instead of
     * flashing a placeholder.
     */
    fun detail(
        propertyId: String,
        checkIn: String? = null,
        checkOut: String? = null,
        guests: Guests? = null,
    ): PropertyDetail = PropertyDetail.from(
        api.get(
            "/api/properties/$propertyId",
            buildMap {
                put("checkIn", checkIn)
                put("checkOut", checkOut)
                guests?.toQuery()?.forEach { (k, v) -> put(k, v) }
            },
        ),
    )

    fun quote(propertyId: String, checkIn: String, checkOut: String, guests: Guests): Quote =
        Quote.from(
            api.get(
                "/api/properties/$propertyId/quote",
                mapOf("checkIn" to checkIn, "checkOut" to checkOut) + guests.toQuery(),
            ),
        )

    /**
     * Which nights are taken, for the date picker.
     *
     * Returned as a set because that is the only question the picker asks, and
     * a set answers it in constant time per cell.
     */
    fun unavailableNights(propertyId: String, from: String, to: String): Set<String> =
        api.get("/api/properties/$propertyId/availability", mapOf("from" to from, "to" to to))
            .let { json ->
                json.list("nights") { it }
                    .filter { it.str("status") != "available" }
                    .map { it.str("date") }
                    .toSet()
            }

    /** Checkout dates that are legal given a chosen check-in — arrival rules and all. */
    fun validCheckouts(propertyId: String, checkIn: String): List<String> =
        api.get("/api/properties/$propertyId/checkouts", mapOf("checkIn" to checkIn))
            .let { json -> json.list("dates") { it }.mapNotNull { (it as? JsonValue.Str)?.value } }

    fun reviews(propertyId: String, offset: Int = 0, limit: Int = 20): Pair<ReviewSummary, List<Review>> {
        val json = api.get("/api/properties/$propertyId/reviews", mapOf("offset" to offset, "limit" to limit))
        return ReviewSummary.from(json["summary"]) to json.list("reviews") { Review.from(it) }
            .ifEmpty { ReviewSummary.from(json["summary"]).recent }
    }

    fun related(propertyId: String): List<PropertySummary> =
        api.get("/api/properties/$propertyId/related").asArray().map { PropertySummary.from(it) }

    /** Sends an enquiry without booking. Returns the conversation it opened. */
    fun inquire(propertyId: String, message: String, checkIn: String?, checkOut: String?, guests: Guests): String =
        api.post(
            "/api/properties/$propertyId/inquire",
            jsonOf(
                "message" to message,
                "checkIn" to checkIn,
                "checkOut" to checkOut,
                "guests" to guests.toQuery().mapValues { it.value.toInt() },
            ),
        ).str("conversationId")
}

class BookingRepository(private val api: ApiClient) {

    fun trips(): Trips = Trips.from(api.get("/api/bookings"))

    fun detail(bookingId: String): BookingDetail = BookingDetail.from(api.get("/api/bookings/$bookingId"))

    /**
     * Books a stay.
     *
     * The server re-prices from scratch and refuses if anything moved, so a
     * quote that went stale in the user's pocket cannot become a booking at
     * yesterday's price. The client sends what it *showed* so the server can
     * say so explicitly rather than silently charging something else.
     */
    fun create(
        propertyId: String,
        checkIn: String,
        checkOut: String,
        guests: Guests,
        message: String? = null,
        expectedTotal: Int? = null,
    ): Booking = Booking.from(
        api.post(
            "/api/bookings",
            jsonOf(
                "propertyId" to propertyId,
                "checkIn" to checkIn,
                "checkOut" to checkOut,
                "guests" to mapOf(
                    "adults" to guests.adults,
                    "children" to guests.children,
                    "infants" to guests.infants,
                    "pets" to guests.pets,
                ),
                "guestMessage" to message,
                "expectedTotal" to expectedTotal,
            ),
        )["booking"].let { if (it is JsonValue.Obj) it else JsonValue.Obj(emptyMap()) },
    )

    fun cancel(bookingId: String, reason: String?): BookingDetail =
        BookingDetail.from(api.post("/api/bookings/$bookingId/cancel", jsonOf("reason" to reason)))
}

class MessagingRepository(private val api: ApiClient) {

    fun inbox(): List<InboxEntry> = api.get("/api/inbox").asArray().map { InboxEntry.from(it) }

    fun thread(conversationId: String): Thread = Thread.from(api.get("/api/conversations/$conversationId"))

    fun send(conversationId: String, body: String): Thread =
        Thread.from(api.post("/api/conversations/$conversationId/messages", jsonOf("body" to body)))

    // The host inbox is the same shape behind a different path, which is why
    // one screen serves both.
    fun hostInbox(): List<InboxEntry> = api.get("/api/partner/inbox").asArray().map { InboxEntry.from(it) }

    fun hostThread(conversationId: String): Thread =
        Thread.from(api.get("/api/partner/conversations/$conversationId"))

    fun hostSend(conversationId: String, body: String): Thread =
        Thread.from(api.post("/api/partner/conversations/$conversationId/messages", jsonOf("body" to body)))
}

class WishlistRepository(private val api: ApiClient) {

    fun all(): List<Wishlist> = api.get("/api/wishlists").asArray().map { Wishlist.from(it) }

    fun create(name: String): Wishlist = Wishlist.from(api.post("/api/wishlists", jsonOf("name" to name)))

    fun rename(id: String, name: String): Wishlist =
        Wishlist.from(api.patch("/api/wishlists/$id", jsonOf("name" to name)))

    fun delete(id: String) {
        api.delete("/api/wishlists/$id")
    }

    /**
     * The heart button.
     *
     * One endpoint for both directions, because the client should not have to
     * know whether a listing is currently saved in order to un-save it — and
     * two rapid taps must not produce two saves.
     */
    fun toggle(propertyId: String, wishlistId: String? = null): Boolean =
        api.post("/api/wishlists/toggle", jsonOf("propertyId" to propertyId, "wishlistId" to wishlistId))
            .let { it["saved"] == JsonValue.Bool(true) }
}

class ReviewRepository(private val api: ApiClient) {

    fun pending(): List<PendingReview> =
        api.get("/api/reviews/pending").asArray().map { PendingReview.from(it) }

    fun submit(
        bookingId: String,
        overall: Int,
        categories: Map<String, Int>,
        title: String,
        body: String,
    ): Review = Review.from(
        api.post(
            "/api/reviews",
            jsonOf(
                "bookingId" to bookingId,
                "overall" to overall,
                "categories" to categories,
                "title" to title,
                "body" to body,
            ),
        ),
    )
}
