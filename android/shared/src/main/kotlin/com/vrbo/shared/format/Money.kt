package com.vrbo.shared.format

import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * Money, in integer minor units — the same rule the server keeps.
 *
 * $1,234.56 is `123456`. There is no `Double` anywhere in a price path, in
 * either codebase, because 0.1 + 0.2 is a bug that shows up in a total three
 * screens after the arithmetic that caused it.
 *
 * The client never *computes* a price — the server's quote is authoritative
 * and is frozen onto the booking. What lives here is display, and the split
 * arithmetic needed for "you'll pay $X now and $Y on the 14th".
 */
object Money {

    /** Symbols for the currencies the platform actually lists in. */
    private val symbols = mapOf(
        "USD" to "$", "CAD" to "CA$", "AUD" to "A$", "NZD" to "NZ$",
        "EUR" to "€", "GBP" to "£", "JPY" to "¥", "MXN" to "MX$",
    )

    /** Currencies with no minor unit. Yen has no cents; dividing by 100 is wrong. */
    private val zeroDecimal = setOf("JPY", "KRW", "VND", "CLP", "ISK")

    fun exponent(currency: String): Int = if (currency in zeroDecimal) 0 else 2

    fun symbol(currency: String): String = symbols[currency] ?: "$currency "

    /**
     * Formats for display.
     *
     * Whole amounts drop the decimals by default — a nightly rate reads better
     * as "$248" than "$248.00", and a total reads better with them. Pass
     * [cents] explicitly where the exactness matters.
     */
    fun format(minor: Long, currency: String = "USD", cents: Boolean? = null): String {
        val exp = exponent(currency)
        val negative = minor < 0
        val magnitude = abs(minor)

        if (exp == 0) return sign(negative) + symbol(currency) + group(magnitude.toString())

        val whole = magnitude / 100
        val fraction = (magnitude % 100).toInt()
        val showCents = cents ?: (fraction != 0)

        val body = if (showCents) {
            group(whole.toString()) + "." + fraction.toString().padStart(2, '0')
        } else {
            group(whole.toString())
        }
        return sign(negative) + symbol(currency) + body
    }

    fun format(minor: Int, currency: String = "USD", cents: Boolean? = null): String =
        format(minor.toLong(), currency, cents)

    private fun sign(negative: Boolean) = if (negative) "−" else ""

    /** Thousands separators, without pulling in a locale-aware formatter. */
    private fun group(digits: String): String {
        if (digits.length <= 3) return digits
        val out = StringBuilder()
        var count = 0
        for (i in digits.lastIndex downTo 0) {
            out.append(digits[i])
            if (++count % 3 == 0 && i > 0) out.append(',')
        }
        return out.reverse().toString()
    }

    /**
     * Splits an amount into [parts] as evenly as integers allow.
     *
     * The remainder goes to the **last** slice, and the sum of the result is
     * always exactly [total] — that is the property worth having, and the
     * reason this is not `total / parts` at each call site.
     */
    fun allocate(total: Long, parts: Int): List<Long> {
        require(parts > 0) { "Cannot split into $parts parts" }
        val base = total / parts
        val out = MutableList(parts) { base }
        out[parts - 1] = total - base * (parts - 1)
        return out
    }

    /**
     * Splits by weights, preserving the total exactly.
     *
     * Used for the payment schedule and for apportioning a fee across nights.
     * Rounding drift is collected and given to the largest slice, so a 30/70
     * split of an odd amount still adds back up.
     */
    fun allocateByWeights(total: Long, weights: List<Double>): List<Long> {
        require(weights.isNotEmpty()) { "No weights to allocate across" }
        val sum = weights.sum()
        require(sum > 0) { "Weights must sum to more than zero" }

        val raw = weights.map { (total * it / sum).roundToLong() }
        val drift = total - raw.sum()
        if (drift == 0L) return raw

        val largest = weights.indices.maxBy { weights[it] }
        return raw.toMutableList().also { it[largest] = it[largest] + drift }
    }

    /** "$248 night" — the search-card price line. */
    fun perNight(minor: Long, currency: String = "USD"): String =
        format(minor, currency, cents = false) + " night"
}
