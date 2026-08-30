package com.vrbo.shared.net

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.JsonException
import com.vrbo.shared.json.get
import com.vrbo.shared.json.parseJson
import com.vrbo.shared.json.str
import com.vrbo.shared.json.stringMap
import com.vrbo.shared.json.writeJson

/**
 * The one place the app talks to the server.
 *
 * Everything above this file works with typed models and typed errors;
 * everything below is strings and status codes. Nothing else in the app builds
 * a URL or reads a status code.
 *
 * Three things it takes responsibility for:
 *
 *  1. **The token.** Held here, sent as `Authorization: Bearer`, and cleared on
 *     a 401 so the app cannot get stuck retrying with a dead session.
 *  2. **Errors.** The server's `{ error: { code, message, fields } }` shape
 *     becomes an [ApiException] carrying the per-field bag intact, so a form
 *     can highlight the field that was wrong rather than showing a toast.
 *  3. **Query strings.** Built and encoded in one place, with nulls omitted —
 *     a `checkIn=null` in a URL is a bug that takes an afternoon to find.
 */
class ApiClient(
    /** e.g. `http://10.0.2.2:4000` from an emulator, `https://…` in production. */
    baseUrl: String,
    private val engine: HttpEngine,
    private val onUnauthorized: () -> Unit = {},
) {
    private val base = baseUrl.trimEnd('/')

    @Volatile
    var token: String? = null
        private set

    fun setToken(value: String?) {
        token = value
    }

    // --- Verbs -------------------------------------------------------------

    fun get(path: String, query: Map<String, Any?> = emptyMap()): JsonValue =
        send("GET", path + queryString(query), null)

    fun post(path: String, body: JsonValue? = null): JsonValue =
        send("POST", path, body)

    fun patch(path: String, body: JsonValue? = null): JsonValue =
        send("PATCH", path, body)

    fun put(path: String, body: JsonValue? = null): JsonValue =
        send("PUT", path, body)

    fun delete(path: String): JsonValue = send("DELETE", path, null)

    // --- The single request path -------------------------------------------

    private fun send(method: String, path: String, body: JsonValue?): JsonValue {
        val headers = buildMap {
            put("accept", "application/json")
            if (body != null) put("content-type", "application/json")
            token?.let { put("authorization", "Bearer $it") }
        }

        val response = engine.execute(
            HttpRequest(
                method = method,
                url = base + (if (path.startsWith("/")) path else "/$path"),
                headers = headers,
                body = body?.let { writeJson(it) },
            ),
        )

        // 204 and an empty body are both legitimate successes with nothing to
        // parse. Treating them as a parse failure is a classic own goal.
        if (response.status == 204 || response.body.isBlank()) {
            if (response.isSuccess) return JsonValue.Null
            throw ApiException.forStatus(response.status)
        }

        val json = try {
            parseJson(response.body)
        } catch (e: JsonException) {
            // An HTML error page from a proxy is not a server error the user
            // can act on, so it must not be shown as one.
            throw ApiException(
                status = response.status,
                code = "bad_response",
                message = "The server sent something unexpected.",
                cause = e,
            )
        }

        if (response.isSuccess) return json

        if (response.status == 401) {
            token = null
            onUnauthorized()
        }

        val error = json["error"]
        throw ApiException(
            status = response.status,
            code = error.str("code").ifBlank { "error" },
            message = error.str("message").ifBlank { ApiException.defaultMessage(response.status) },
            fields = error.stringMap("fields"),
        )
    }

    // --- Query strings -----------------------------------------------------

    /**
     * Builds `?a=1&b=2`.
     *
     * Nulls and blanks are **dropped**, not encoded — an absent filter and an
     * empty one mean different things to the search endpoint, and sending the
     * empty one narrows the results to nothing.
     *
     * A list becomes a repeated key, which is what the API's `list()` parser
     * reads.
     */
    private fun queryString(params: Map<String, Any?>): String {
        val parts = ArrayList<String>()

        for ((key, value) in params) {
            when (value) {
                null -> {}
                is Iterable<*> -> value.filterNotNull()
                    .map { it.toString() }
                    .filter { it.isNotBlank() }
                    .forEach { parts += "${encode(key)}=${encode(it)}" }
                else -> {
                    val text = value.toString()
                    if (text.isNotBlank()) parts += "${encode(key)}=${encode(text)}"
                }
            }
        }

        return if (parts.isEmpty()) "" else "?" + parts.joinToString("&")
    }

    /**
     * Percent-encodes for a query value.
     *
     * Hand-rolled rather than `URLEncoder`, which encodes a space as `+` —
     * correct for a form body, wrong inside a query value, and the difference
     * shows up as a destination named "New+York".
     */
    private fun encode(text: String): String = buildString {
        for (byte in text.toByteArray(Charsets.UTF_8)) {
            // Mask to unsigned *first*. A continuation byte like 0xC3 is -61 as
            // a signed Byte, and `(-61).toChar()` is a letter as far as
            // `isLetterOrDigit` is concerned — so the naive check passes the
            // raw byte straight through and "café" leaves unencoded.
            val code = byte.toInt() and 0xFF
            val c = code.toChar()
            if (code < 128 && (c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9' || c in "-_.~")) {
                append(c)
            } else {
                append('%').append("%02X".format(code))
            }
        }
    }
}

/**
 * A response the server refused, with the detail needed to react properly.
 *
 * [fields] is the important part. The API returns per-field messages on a 400,
 * and carrying them through means a signup form can put "That email is already
 * registered" under the email box instead of in a snackbar.
 */
class ApiException(
    val status: Int,
    val code: String,
    override val message: String,
    val fields: Map<String, String> = emptyMap(),
    cause: Throwable? = null,
) : RuntimeException(message, cause) {

    val isUnauthorized: Boolean get() = status == 401
    val isForbidden: Boolean get() = status == 403
    val isNotFound: Boolean get() = status == 404
    val isConflict: Boolean get() = status == 409
    val isValidation: Boolean get() = status == 400 || status == 422

    /** True when trying again might work: a timeout, a 5xx, a rate limit. */
    val isRetryable: Boolean get() = status >= 500 || status == 429

    companion object {
        fun forStatus(status: Int) = ApiException(status, "http_$status", defaultMessage(status))

        fun defaultMessage(status: Int): String = when (status) {
            400 -> "Something in that request wasn't right."
            401 -> "Please sign in again."
            403 -> "You don't have access to that."
            404 -> "We couldn't find that."
            409 -> "Those dates were taken while you were deciding."
            422 -> "That can't be done right now."
            429 -> "Too many requests — give it a moment."
            in 500..599 -> "Something went wrong on our end."
            else -> "Something went wrong."
        }
    }
}
