package com.vrbo.shared

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.jsonOf
import com.vrbo.shared.json.str
import com.vrbo.shared.model.Guests
import com.vrbo.shared.net.ApiClient
import com.vrbo.shared.net.ApiException
import com.vrbo.shared.net.HttpEngine
import com.vrbo.shared.net.HttpRequest
import com.vrbo.shared.net.HttpResponse
import com.vrbo.shared.net.NetworkException
import com.vrbo.shared.state.SearchFilters
import com.vrbo.shared.state.UiState
import com.vrbo.shared.state.loadState
import com.vrbo.shared.state.toFailure
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Records what the client would have sent, and replies with a canned response. */
private class RecordingEngine(
    private val responder: (HttpRequest) -> HttpResponse = { HttpResponse(200, "{}") },
) : HttpEngine {
    val calls = mutableListOf<HttpRequest>()
    override fun execute(request: HttpRequest): HttpResponse {
        calls += request
        return responder(request)
    }

    val last: HttpRequest get() = calls.last()
}

class ApiClientTest {

    @Test
    fun `the token is sent as a bearer header once set`() {
        val engine = RecordingEngine()
        val api = ApiClient("http://localhost:4000", engine)

        api.get("/api/auth/me")
        assertNull(engine.last.headers["authorization"], "no token, no header")

        api.setToken("tok_123")
        api.get("/api/auth/me")
        assertEquals("Bearer tok_123", engine.last.headers["authorization"])
    }

    @Test
    fun `a 401 clears the token and fires the callback`() {
        var signedOut = false
        val engine = RecordingEngine {
            HttpResponse(401, """{"error":{"code":"unauthorized","message":"Please sign in again."}}""")
        }
        val api = ApiClient("http://localhost:4000", engine) { signedOut = true }
        api.setToken("tok_stale")

        val error = assertFailsWith<ApiException> { api.get("/api/bookings") }

        assertTrue(error.isUnauthorized)
        assertNull(api.token, "a dead session must not be retried forever")
        assertTrue(signedOut, "the app needs to know to show the sign-in screen")
    }

    @Test
    fun `the per-field error bag survives to the caller`() {
        val engine = RecordingEngine {
            HttpResponse(
                400,
                """{"error":{"code":"bad_request","message":"Check the form.","fields":{"email":"Already registered."}}}""",
            )
        }
        val api = ApiClient("http://x", engine)

        val error = assertFailsWith<ApiException> { api.post("/api/auth/signup", jsonOf("email" to "a@b.c")) }

        assertTrue(error.isValidation)
        assertEquals("Already registered.", error.fields["email"], "so the form can highlight the input")
    }

    @Test
    fun `a 204 is a success with nothing to parse`() {
        val engine = RecordingEngine { HttpResponse(204, "") }
        val api = ApiClient("http://x", engine)
        assertEquals(JsonValue.Null, api.delete("/api/wishlists/wl_1"))
    }

    @Test
    fun `an HTML error page is not shown to the user as a server message`() {
        val engine = RecordingEngine { HttpResponse(502, "<html><body>Bad Gateway</body></html>") }
        val api = ApiClient("http://x", engine)

        val error = assertFailsWith<ApiException> { api.get("/api/search") }
        assertEquals("bad_response", error.code)
        assertTrue(!error.message.contains("<"), "never surface markup to a person")
    }

    @Test
    fun `a network failure is distinguishable from a server error`() {
        val engine = HttpEngine { throw NetworkException("Could not reach the server.") }
        val api = ApiClient("http://x", engine)

        assertFailsWith<NetworkException> { api.get("/api/search") }

        // And it becomes an actionable message rather than "something went wrong".
        val failure = NetworkException("x").toFailure()
        assertTrue(failure.message.contains("offline"), failure.message)
        assertTrue(failure.retryable)
    }

    // --- Query strings -----------------------------------------------------

    @Test
    fun `nulls and blanks are dropped, not encoded`() {
        val engine = RecordingEngine()
        val api = ApiClient("http://x", engine)

        api.get("/api/search", mapOf("destination" to "Destin", "checkIn" to null, "q" to ""))

        assertEquals("http://x/api/search?destination=Destin", engine.last.url)
    }

    @Test
    fun `a space encodes as percent-20, never as a plus`() {
        // "New+York" is the bug this prevents.
        val engine = RecordingEngine()
        ApiClient("http://x", engine).get("/api/search", mapOf("destination" to "New York"))
        assertEquals("http://x/api/search?destination=New%20York", engine.last.url)
    }

    @Test
    fun `special characters are percent-encoded`() {
        val engine = RecordingEngine()
        ApiClient("http://x", engine).get("/api/search", mapOf("q" to "café & bar"))
        assertEquals("http://x/api/search?q=caf%C3%A9%20%26%20bar", engine.last.url)
    }

    @Test
    fun `a list becomes a repeated key`() {
        val engine = RecordingEngine()
        ApiClient("http://x", engine).get("/api/search", mapOf("amenity" to listOf("wifi", "hot_tub")))
        assertEquals("http://x/api/search?amenity=wifi&amenity=hot_tub", engine.last.url)
    }

    @Test
    fun `an empty list contributes nothing`() {
        val engine = RecordingEngine()
        ApiClient("http://x", engine).get("/api/search", mapOf("amenity" to emptyList<String>()))
        assertEquals("http://x/api/search", engine.last.url)
    }

    @Test
    fun `a trailing slash on the base URL does not double up`() {
        val engine = RecordingEngine()
        ApiClient("http://x/", engine).get("/api/search")
        assertEquals("http://x/api/search", engine.last.url)
    }

    @Test
    fun `a request body is JSON with the right content type`() {
        val engine = RecordingEngine()
        ApiClient("http://x", engine).post("/api/auth/login", jsonOf("email" to "a@b.c", "password" to "x"))

        assertEquals("POST", engine.last.method)
        assertEquals("application/json", engine.last.headers["content-type"])
        assertEquals("""{"email":"a@b.c","password":"x"}""", engine.last.body)
    }

    @Test
    fun `a GET carries no content-type, because it carries no body`() {
        val engine = RecordingEngine()
        ApiClient("http://x", engine).get("/api/search")
        assertNull(engine.last.headers["content-type"])
        assertNull(engine.last.body)
    }
}

class SearchFiltersTest {

    @Test
    fun `the filter count excludes what lives in the search bar`() {
        val filters = SearchFilters(destination = "Destin", checkIn = "2026-03-14", checkOut = "2026-03-17")
        assertEquals(0, filters.activeCount, "a search with no filters must not badge '3'")

        assertEquals(1, filters.copy(instantBook = true).activeCount)
        assertEquals(2, filters.copy(instantBook = true, bedrooms = 3).activeCount)
    }

    @Test
    fun `clearing filters keeps the destination and dates`() {
        val filters = SearchFilters(
            destination = "Destin",
            checkIn = "2026-03-14",
            checkOut = "2026-03-17",
            guests = Guests(adults = 4),
            instantBook = true,
            amenities = listOf("wifi"),
        ).clearFilters()

        assertEquals("Destin", filters.destination)
        assertEquals("2026-03-14", filters.checkIn)
        assertEquals(4, filters.guests.adults)
        assertEquals(0, filters.activeCount)
    }

    @Test
    fun `picking a check-in after the check-out clears the check-out`() {
        val filters = SearchFilters(checkIn = "2026-03-14", checkOut = "2026-03-17")
            .withCheckIn("2026-03-20")

        assertEquals("2026-03-20", filters.checkIn)
        assertNull(filters.checkOut, "a later first tap must not produce a negative stay")
    }

    @Test
    fun `picking a check-in before the check-out keeps it`() {
        val filters = SearchFilters(checkIn = "2026-03-14", checkOut = "2026-03-17")
            .withCheckIn("2026-03-12")
        assertEquals("2026-03-17", filters.checkOut)
    }

    @Test
    fun `toggling an amenity is idempotent in both directions`() {
        val once = SearchFilters().toggleAmenity("wifi")
        assertEquals(listOf("wifi"), once.amenities)
        assertEquals(emptyList(), once.toggleAmenity("wifi").amenities)
    }

    @Test
    fun `a chip removes exactly its own filter`() {
        val filters = SearchFilters(instantBook = true, bedrooms = 3, amenities = listOf("wifi", "pool"))
        val chips = filters.activeChips()

        val afterInstant = chips.first { it.key == "instant" }.remove()
        assertEquals(false, afterInstant.instantBook)
        assertEquals(3, afterInstant.bedrooms, "removing one chip leaves the others alone")

        val afterWifi = chips.first { it.key == "amenity:wifi" }.remove()
        assertEquals(listOf("pool"), afterWifi.amenities)
    }

    @Test
    fun `the query drops everything absent`() {
        val query = SearchFilters(destination = "Destin").toQuery()
        assertNull(query["checkIn"])
        assertNull(query["minPrice"])
        assertNull(query["instantBook"], "false must be absent, not sent as 'false'")
        assertEquals("Destin", query["destination"])
    }

    @Test
    fun `the default sort is not sent`() {
        assertNull(SearchFilters().toQuery()["sort"])
        assertEquals("price_asc", SearchFilters(sort = "price_asc").toQuery()["sort"])
    }

    @Test
    fun `the summary reads like the search bar`() {
        assertEquals("Anywhere · Any week · 2 guests", SearchFilters().summary())
        assertEquals(
            "Destin · Mar 14 – 17 · 3 guests",
            SearchFilters(destination = "Destin", checkIn = "2026-03-14", checkOut = "2026-03-17", guests = Guests(3))
                .summary(),
        )
    }
}

class UiStateTest {

    @Test
    fun `loadState turns a thrown API error into a typed failure`() {
        val state = loadState<String> { throw ApiException(404, "not_found", "We couldn't find that.") }
        assertTrue(state is UiState.Failure)
        assertEquals("We couldn't find that.", state.message)
        assertTrue(!state.retryable, "a 404 will not fix itself on retry")
    }

    @Test
    fun `an empty result is not a failure`() {
        val state = loadState(emptyWhen = { it.isEmpty() }, emptyTitle = "No trips yet") { emptyList<String>() }
        assertTrue(state is UiState.Empty)
        assertEquals("No trips yet", state.title)
    }

    @Test
    fun `content is content`() {
        val state = loadState { listOf("a") }
        assertEquals(listOf("a"), state.dataOrNull)
    }

    @Test
    fun `a 5xx is retryable and a 400 is not`() {
        assertTrue(ApiException(503, "x", "y").toFailure().retryable)
        assertTrue(ApiException(429, "x", "y").toFailure().retryable)
        assertTrue(!ApiException(400, "x", "y").toFailure().retryable)
    }

    @Test
    fun `guest labels handle every combination`() {
        assertEquals("1 guest", Guests(adults = 1).label)
        assertEquals("3 guests", Guests(adults = 2, children = 1).label)
        assertEquals("2 guests · 1 infant", Guests(adults = 2, infants = 1).label)
        assertEquals("2 guests · 2 pets", Guests(adults = 2, pets = 2).label)
    }

    @Test
    fun `infants do not count toward occupancy`() {
        // The server agrees, and a family with a baby must not be told the
        // place sleeps one fewer than it does.
        assertEquals(2, Guests(adults = 2, infants = 2).counted)
        assertEquals(4, Guests(adults = 2, infants = 2).total)
    }
}
