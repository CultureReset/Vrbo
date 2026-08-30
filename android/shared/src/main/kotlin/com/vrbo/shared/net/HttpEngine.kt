package com.vrbo.shared.net

/**
 * The transport seam.
 *
 * `:shared` defines the shape of an HTTP call; the platform supplies the thing
 * that makes it. This is not architecture for its own sake — `java.net.http`
 * simply **does not exist on Android**, so a shared module that used it
 * directly would compile on the JVM and crash on a phone.
 *
 * So there are two engines:
 *
 *   [JdkHttpEngine]      java.net.http — used by tests and contract tests here
 *   AndroidHttpEngine    HttpURLConnection — lives in `:app`, works on every
 *                        API level the app supports
 *
 * A third falls out for free: a fake engine, which is what lets every
 * repository be tested without a server.
 */

/** A request, already fully resolved — absolute URL, headers, optional body. */
data class HttpRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val body: String? = null,
)

data class HttpResponse(
    val status: Int,
    val body: String,
    val headers: Map<String, String> = emptyMap(),
) {
    val isSuccess: Boolean get() = status in 200..299
}

/**
 * Performs one request.
 *
 * Implementations must **not** throw for a non-2xx status — a 404 is a
 * response, and the layer above turns it into a typed error. Throwing is
 * reserved for the network genuinely failing, which is a different situation
 * with a different message ("You're offline" rather than "Not found").
 */
fun interface HttpEngine {
    fun execute(request: HttpRequest): HttpResponse
}

/** The network itself failed — no status, nothing to parse. */
class NetworkException(message: String, cause: Throwable? = null) : RuntimeException(message, cause)
