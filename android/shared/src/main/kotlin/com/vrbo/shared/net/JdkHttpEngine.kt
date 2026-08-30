package com.vrbo.shared.net

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest as JdkRequest
import java.net.http.HttpResponse as JdkResponse
import java.time.Duration

/**
 * The JVM engine, for tests and for the contract suite that runs against a
 * live API server.
 *
 * **Not usable on Android** — `java.net.http` is a Java SE package that
 * Android's runtime does not ship. `:app` provides its own engine over
 * `HttpURLConnection`. Keeping this one in `:shared` is safe precisely because
 * `:shared` is a JVM module: nothing in `:app` can accidentally reach it,
 * because `:app` never calls this constructor.
 */
class JdkHttpEngine(
    connectTimeoutSeconds: Long = 10,
    private val readTimeoutSeconds: Long = 30,
) : HttpEngine {

    private val client: HttpClient = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(connectTimeoutSeconds))
        .followRedirects(HttpClient.Redirect.NORMAL)
        .build()

    override fun execute(request: HttpRequest): HttpResponse {
        val builder = JdkRequest.newBuilder()
            .uri(URI.create(request.url))
            .timeout(Duration.ofSeconds(readTimeoutSeconds))

        for ((name, value) in request.headers) builder.header(name, value)

        val publisher = request.body
            ?.let { JdkRequest.BodyPublishers.ofString(it) }
            ?: JdkRequest.BodyPublishers.noBody()

        builder.method(request.method, publisher)

        return try {
            val response = client.send(builder.build(), JdkResponse.BodyHandlers.ofString())
            HttpResponse(
                status = response.statusCode(),
                body = response.body() ?: "",
                headers = response.headers().map().mapValues { it.value.firstOrNull() ?: "" },
            )
        } catch (e: java.io.IOException) {
            throw NetworkException("Could not reach the server.", e)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            throw NetworkException("The request was interrupted.", e)
        }
    }
}
