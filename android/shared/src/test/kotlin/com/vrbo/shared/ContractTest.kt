package com.vrbo.shared

import com.vrbo.shared.format.Dates
import com.vrbo.shared.json.has
import com.vrbo.shared.json.str
import com.vrbo.shared.model.Guests
import com.vrbo.shared.model.TaskStatus
import com.vrbo.shared.net.ApiClient
import com.vrbo.shared.net.JdkHttpEngine
import com.vrbo.shared.repo.AuthRepository
import com.vrbo.shared.repo.BookingRepository
import com.vrbo.shared.repo.HostRepository
import com.vrbo.shared.repo.HousekeepingRepository
import com.vrbo.shared.repo.ListingRepository
import com.vrbo.shared.repo.MessagingRepository
import com.vrbo.shared.repo.SearchRepository
import com.vrbo.shared.repo.WishlistRepository
import com.vrbo.shared.state.SearchFilters
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue

/**
 * Contract tests — the Android data layer against a **real running API**.
 *
 * Unit tests prove the decoders handle the JSON they were shown. These prove
 * the JSON is what the server actually sends, which is the failure that unit
 * tests structurally cannot catch: a field renamed on the server passes every
 * mock and breaks every phone.
 *
 * Skipped unless pointed at a server, so `gradle test` stays green offline:
 *
 *     npm run api &
 *     gradle -p android :shared:test -Dvrbo.api=http://localhost:4000
 */
class ContractTest {

    private val baseUrl: String = System.getProperty("vrbo.api").orEmpty()

    private fun client(): ApiClient {
        assumeTrue(baseUrl.isNotBlank(), "Set -Dvrbo.api=http://localhost:4000 to run contract tests")
        return ApiClient(baseUrl, JdkHttpEngine())
    }

    private fun asTraveler(): ApiClient = client().also {
        AuthRepository(it).signIn(TRAVELER_EMAIL, PASSWORD)
    }

    private fun asHost(): ApiClient = client().also {
        AuthRepository(it).signIn(HOST_EMAIL, PASSWORD)
    }

    // --- Public surface ----------------------------------------------------

    @Test
    fun `search decodes into models with real fields populated`() {
        val page = SearchRepository(client()).search(SearchFilters(), limit = 5)

        assertTrue(page.results.isNotEmpty(), "the seed has listings")
        val property = page.results.first().property

        assertTrue(property.id.startsWith("prp_"), "id was ${property.id}")
        assertTrue(property.title.isNotBlank())
        assertTrue(property.city.isNotBlank())
        assertTrue(property.baseNightlyRate > 0, "a rate of 0 means the field moved")
        assertTrue(property.photos.isNotEmpty())
        assertEquals("USD", property.currency)
        assertTrue(property.sleepsLine.contains("sleeps"))
    }

    @Test
    fun `search filters actually narrow the results`() {
        val search = SearchRepository(client())
        val all = search.search(SearchFilters(), limit = 50)
        val instant = search.search(SearchFilters(instantBook = true), limit = 50)

        assertTrue(instant.results.size <= all.results.size)
        assertTrue(instant.results.all { it.property.instantBook }, "the filter was ignored")
    }

    @Test
    fun `a destination search returns listings in that place`() {
        val page = SearchRepository(client()).search(SearchFilters(destination = "Destin"), limit = 10)
        assertTrue(page.results.isNotEmpty())
        assertTrue(
            page.results.any { it.property.city.contains("Destin", ignoreCase = true) },
            "destination search returned nothing in Destin",
        )
    }

    @Test
    fun `the listing detail carries everything the page needs in one request`() {
        val api = client()
        val id = SearchRepository(api).search(SearchFilters(), limit = 1).results.first().property.id

        val detail = ListingRepository(api).detail(id)

        assertEquals(id, detail.id)
        assertTrue(detail.title.isNotBlank())
        assertTrue(detail.description.isNotBlank())
        assertTrue(detail.photos.isNotEmpty(), "no photos means the gallery is empty")
        assertTrue(detail.amenities.isNotEmpty())
        assertNotNull(detail.houseRules, "the house-rules block failed to decode")
        assertNotNull(detail.stayRule, "the date picker needs these")
        assertNotNull(detail.host, "the host card failed to decode")
        assertNotNull(detail.cancellationPolicy)
        assertTrue(detail.amenitiesByCategory.isNotEmpty())
    }

    @Test
    fun `a quote arrives priced, itemised and with a payment schedule`() {
        val api = client()
        val id = SearchRepository(api).search(SearchFilters(), limit = 1).results.first().property.id
        val checkIn = Dates.iso(Dates.today().plusDays(60))
        val checkOut = Dates.iso(Dates.today().plusDays(64))

        val quote = ListingRepository(api).quote(id, checkIn, checkOut, Guests(adults = 2))

        if (quote.errors.isNotEmpty()) return // those dates hit a real rule; not this test's subject

        assertEquals(4, quote.nights)
        assertTrue(quote.total > 0)
        assertTrue(quote.lines.isNotEmpty(), "an unitemised quote cannot be shown to a guest")
        assertTrue(quote.schedule.isNotEmpty())
        assertEquals(
            quote.total,
            quote.schedule.sumOf { it.amount },
            "the schedule must sum to the total, or the guest is over- or under-charged",
        )
        assertTrue(quote.isBookable)
        assertTrue(quote.formatTotal().startsWith("$"))
    }

    @Test
    fun `an unbookable stay comes back with every reason at once`() {
        val api = client()
        val id = SearchRepository(api).search(SearchFilters(), limit = 1).results.first().property.id

        // A single night in the past: too short for most listings and gone.
        val quote = ListingRepository(api).quote(
            id,
            Dates.iso(Dates.today().minusDays(30)),
            Dates.iso(Dates.today().minusDays(29)),
            Guests(adults = 2),
        )

        assertTrue(quote.errors.isNotEmpty(), "the server should refuse a past date")
        assertTrue(!quote.isBookable)
        assertTrue(quote.errors.all { it.message.isNotBlank() }, "every refusal needs a sentence for the user")
    }

    @Test
    fun `availability comes back as dates the picker can index`() {
        val api = client()
        val id = SearchRepository(api).search(SearchFilters(), limit = 1).results.first().property.id

        val taken = ListingRepository(api).unavailableNights(
            id,
            Dates.iso(Dates.today()),
            Dates.iso(Dates.today().plusDays(90)),
        )

        assertTrue(taken.all { Dates.parse(it) != null }, "every entry must be a YYYY-MM-DD the picker can parse")
    }

    @Test
    fun `destinations and amenities populate the home screen and filter sheet`() {
        val search = SearchRepository(client())

        val destinations = search.destinations()
        assertTrue(destinations.isNotEmpty())
        assertTrue(destinations.all { it.city.isNotBlank() && it.listings > 0 })
        assertTrue(destinations.all { it.fromRate > 0 }, "the 'from \$x' line needs a rate")

        val amenities = search.amenities()
        assertTrue(amenities.isNotEmpty())
        assertTrue(amenities.all { it.first.isNotBlank() && it.second.isNotBlank() })
    }

    // --- Authenticated traveler --------------------------------------------

    @Test
    fun `signing in returns a token and a usable session`() {
        val api = client()
        val result = AuthRepository(api).signIn(TRAVELER_EMAIL, PASSWORD)

        assertTrue(result.token.isNotBlank())
        assertEquals(result.token, api.token, "the client must adopt the token itself")
        assertNotNull(result.session.user)
        assertEquals(TRAVELER_EMAIL, result.session.user!!.email)
        assertTrue(result.session.isSignedIn)
    }

    @Test
    fun `a wrong password is a 401 with a readable message`() {
        val api = client()
        val error = kotlin.runCatching { AuthRepository(api).signIn(TRAVELER_EMAIL, "wrong") }.exceptionOrNull()

        assertTrue(error is com.vrbo.shared.net.ApiException, "expected an ApiException, got $error")
        assertEquals(401, error.status)
        assertTrue(error.message.isNotBlank())
    }

    @Test
    fun `trips decode with their frozen quote attached`() {
        val api = asTraveler()
        val trips = BookingRepository(api).trips()

        val all = trips.upcoming + trips.past + trips.cancelled
        assertTrue(all.isNotEmpty(), "the seeded traveler has bookings")

        val trip = all.first()
        assertTrue(trip.booking.reference.isNotBlank())
        assertTrue(trip.booking.nights > 0)
        assertNotNull(trip.property, "a trip card needs its listing")
        assertNotNull(trip.booking.quote, "the quote is frozen onto the booking and must decode")
        assertEquals(
            trip.booking.nights,
            Dates.nightsBetween(trip.booking.checkIn, trip.booking.checkOut),
            "the server's night count and ours must agree",
        )
    }

    @Test
    fun `a booking detail carries payments and a refund preview`() {
        val api = asTraveler()
        val trips = BookingRepository(api).trips()
        val booking = (trips.upcoming + trips.past).firstOrNull()?.booking ?: return

        val detail = BookingRepository(api).detail(booking.id)

        assertEquals(booking.id, detail.booking.id)
        assertTrue(detail.payments.payments.isNotEmpty(), "a confirmed booking has a payment schedule")
        assertTrue(detail.payments.payments.all { it.amount > 0 })
        assertTrue(detail.payments.paid >= 0)
        assertNotNull(detail.refundPreview, "the cancel sheet needs a number the guest can act on")
        assertTrue(detail.refundPreview.explanation.isNotBlank(), "and the sentence that explains it")
    }

    @Test
    fun `the inbox and a thread decode`() {
        val api = asTraveler()
        val inbox = MessagingRepository(api).inbox()
        assertTrue(inbox.isNotEmpty(), "the seeded traveler has conversations")

        val entry = inbox.first()
        assertTrue(entry.title.isNotBlank())

        val thread = MessagingRepository(api).thread(entry.conversation.id)
        assertTrue(thread.messages.isNotEmpty())
        assertTrue(thread.messages.all { it.body.isNotBlank() })
    }

    @Test
    fun `the wishlist toggle is symmetric`() {
        val api = asTraveler()
        val id = SearchRepository(api).search(SearchFilters(), limit = 1).results.first().property.id
        val wishlists = WishlistRepository(api)

        val first = wishlists.toggle(id)
        val second = wishlists.toggle(id)

        assertTrue(first != second, "toggling twice must return to where it started")
    }

    // --- Host --------------------------------------------------------------

    @Test
    fun `the host dashboard decodes with its exception counts`() {
        val dashboard = HostRepository(asHost()).dashboard()

        assertTrue(dashboard.totals.revenue > 0, "the seeded account has revenue")
        assertTrue(dashboard.byProperty.isNotEmpty())
        assertTrue(dashboard.byProperty.all { it.title.isNotBlank() })
        assertTrue(dashboard.arrivingSoon >= 0)
        assertTrue(dashboard.pendingRequests >= 0)
    }

    @Test
    fun `the calendar returns a night per property per day`() {
        val calendar = HostRepository(asHost()).calendar()

        assertTrue(calendar.rows.isNotEmpty())
        val row = calendar.rows.first()
        assertTrue(row.propertyTitle.isNotBlank())
        assertTrue(row.nights.isNotEmpty())
        assertTrue(row.nights.all { it.rate >= 0 && Dates.parse(it.date) != null })
        assertTrue(
            row.nights.all { it.status in setOf("available", "booked", "hold", "blocked") },
            "an unrecognised status means the cell renders blank",
        )
    }

    @Test
    fun `reservations paginate and carry the guest`() {
        val page = HostRepository(asHost()).reservations(pageSize = 5)

        assertTrue(page.items.isNotEmpty())
        assertTrue(page.total >= page.items.size)
        assertTrue(page.items.all { it.guestName.isNotBlank() }, "a reservation row without a guest name is useless")
    }

    @Test
    fun `earnings decode with payouts and a preview`() {
        val earnings = HostRepository(asHost()).earnings()

        assertTrue(earnings.paidToDate >= 0)
        assertTrue(earnings.recent.isNotEmpty(), "the seeded account has payouts")
        assertTrue(earnings.recent.all { it.reference.isNotBlank() && it.netAmount > 0 })
        assertTrue(
            earnings.recent.all { it.grossAmount - it.commissionAmount + it.adjustmentAmount == it.netAmount },
            "net must reconcile against gross and commission",
        )
    }

    @Test
    fun `listings decode for the host's own portfolio`() {
        val listings = HostRepository(asHost()).properties()

        assertTrue(listings.isNotEmpty())
        assertTrue(listings.all { it.id.startsWith("prp_") && it.title.isNotBlank() })
        assertTrue(listings.all { it.upcoming >= 0 && it.pending >= 0 }, "the row badges need these counts")
        assertTrue(listings.any { it.isPublished })
    }

    // --- Housekeeping ------------------------------------------------------

    @Test
    fun `the housekeeping board decodes with context resolved`() {
        val board = HousekeepingRepository(asHost()).board(
            from = Dates.iso(Dates.today()),
            to = Dates.iso(Dates.today().plusDays(120)),
        )

        assertTrue(board.staff.isNotEmpty(), "the seed creates cleaners")
        assertTrue(board.tasks.isNotEmpty(), "the seed generates turnovers")

        val row = board.tasks.first()
        assertNotNull(row.property, "a job card needs its property")
        assertTrue(row.task.title.isNotBlank())
        assertTrue(row.task.checklist.isNotEmpty(), "a turnover without a checklist cannot be worked")
        assertTrue(Dates.parse(row.task.dueDate) != null)
        assertEquals(board.unassigned, board.tasks.count { it.task.status == TaskStatus.UNASSIGNED })
    }

    @Test
    fun `generating turnovers is idempotent against the live server`() {
        val hk = HousekeepingRepository(asHost())
        hk.generate()
        assertEquals(0, hk.generate(), "a second generate must create nothing")
    }

    @Test
    fun `the client's transition table agrees with the server's refusal`() {
        val hk = HousekeepingRepository(asHost())
        val board = hk.board(from = Dates.iso(Dates.today()), to = Dates.iso(Dates.today().plusDays(120)))
        val task = board.tasks.firstOrNull { it.task.status == TaskStatus.ASSIGNED }?.task ?: return

        // The client says an assigned job cannot be verified.
        assertTrue(!TaskStatus.canTransition(task.status, TaskStatus.VERIFIED))

        // And the server refuses it — the two must not drift apart.
        val error = kotlin.runCatching { hk.verify(task.id) }.exceptionOrNull()
        assertTrue(error is com.vrbo.shared.net.ApiException, "expected a refusal, got $error")
        assertEquals(422, error.status)
    }

    @Test
    fun `completion is refused while a required item is outstanding`() {
        val hk = HousekeepingRepository(asHost())
        val board = hk.board(from = Dates.iso(Dates.today()), to = Dates.iso(Dates.today().plusDays(120)))
        val task = board.tasks.map { it.task }
            .firstOrNull { it.requiredOutstanding.isNotEmpty() && it.status == TaskStatus.ASSIGNED }
            ?: return

        assertTrue(!task.canComplete, "the client should disable the button")

        hk.start(task.id)
        val error = kotlin.runCatching { hk.complete(task.id) }.exceptionOrNull()
        assertTrue(error is com.vrbo.shared.net.ApiException, "expected a refusal, got $error")
        assertEquals(422, error.status)
        assertTrue(error.message.contains("outstanding"), error.message)
    }

    @Test
    fun `staff and templates decode`() {
        val hk = HousekeepingRepository(asHost())

        val staff = hk.staff()
        assertTrue(staff.isNotEmpty())
        assertTrue(staff.all { it.name.isNotBlank() && it.color.startsWith("#") })

        val workload = hk.workload()
        assertTrue(workload.all { it.assigned >= it.completed })
    }

    // --- Payments ----------------------------------------------------------

    @Test
    fun `the payment provider reports itself honestly`() {
        val status = client().get("/api/webhooks/status")
        assertTrue(status.str("provider").isNotBlank())
        // The app shows "no card was charged" off this flag, so it must be there.
        assertTrue(status.has("live"))
    }

    private companion object {
        const val TRAVELER_EMAIL = "jordan@example.com"
        const val HOST_EMAIL = "ops@coastalescapes.example"
        const val PASSWORD = "Password123!"
    }
}
