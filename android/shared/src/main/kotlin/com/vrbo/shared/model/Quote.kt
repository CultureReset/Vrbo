package com.vrbo.shared.model

import com.vrbo.shared.format.Money
import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.list
import com.vrbo.shared.json.nested
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull

/**
 * A price quote.
 *
 * **The client never computes a price.** Every amount here came from the
 * server, which owns the one implementation of rates, discounts, fees, taxes
 * and the service fee — and freezes the result onto the booking so it cannot
 * drift afterwards. Re-deriving any of it on the phone would produce a second
 * pricing engine that disagrees with the first at exactly the wrong moment.
 *
 * So this file is decode and display. There is no arithmetic in it beyond
 * summing lines the server already grouped.
 */

data class NightlyRate(
    val date: String,
    val amount: Int,
    /** `base`, `rate_rule`, `seasonal` — drives the "why is this night $420?" note. */
    val source: String,
    val sourceId: String?,
) {
    companion object {
        fun from(json: JsonValue) = NightlyRate(
            date = json.str("date"),
            amount = json.int("amount"),
            source = json.str("source"),
            sourceId = json.strOrNull("sourceId"),
        )
    }
}

/**
 * One row of the price breakdown.
 *
 * `kind` is what the UI groups on: `rent`, `discount`, `fee`, `tax`,
 * `service_fee`. A discount arrives with a **negative** amount already applied,
 * so the breakdown renders by simply printing what it is given.
 */
data class QuoteLine(
    val code: String,
    val label: String,
    val kind: String,
    val amount: Int,
    val detail: String?,
) {
    val isDiscount: Boolean get() = kind == "discount" || amount < 0

    companion object {
        fun from(json: JsonValue) = QuoteLine(
            code = json.str("code"),
            label = json.str("label"),
            kind = json.str("kind"),
            amount = json.int("amount"),
            detail = json.strOrNull("detail"),
        )
    }
}

/** One instalment. The schedule always sums to the total. */
data class ScheduleEntry(
    val kind: String,
    val dueDate: String,
    val amount: Int,
    val label: String,
) {
    val isDueToday: Boolean get() = kind == "deposit" || kind == "full"

    companion object {
        fun from(json: JsonValue) = ScheduleEntry(
            kind = json.str("kind"),
            dueDate = json.str("dueDate"),
            amount = json.int("amount"),
            label = json.str("label"),
        )
    }
}

/**
 * Why a stay cannot be booked, in the server's words.
 *
 * The whole list comes back at once — `min_nights` *and* `arrival_day` *and*
 * `unavailable`, not the first one found. A date picker that reveals one
 * problem per attempt is the single most irritating thing a booking flow does.
 */
data class QuoteError(
    val code: String,
    val message: String,
    val meta: Map<String, String>,
) {
    /** The minimum the server will accept, when that is the objection. */
    val requiredNights: Int? get() = meta["required"]?.toIntOrNull()

    companion object {
        fun from(json: JsonValue) = QuoteError(
            code = json.str("code"),
            message = json.str("message"),
            meta = (json["meta"] as? JsonValue.Obj)?.entries
                ?.mapNotNull { (k, v) -> (v as? JsonValue.Num)?.value?.toInt()?.toString()?.let { k to it }
                    ?: (v as? JsonValue.Str)?.value?.let { k to it } }
                ?.toMap()
                .orEmpty(),
        )
    }
}

data class Guests(
    val adults: Int = 2,
    val children: Int = 0,
    val infants: Int = 0,
    val pets: Int = 0,
) {
    /** Infants do not count against occupancy — the server agrees. */
    val counted: Int get() = adults + children

    val total: Int get() = adults + children + infants

    /** "2 guests · 1 pet" */
    val label: String
        get() = buildString {
            append(if (counted == 1) "1 guest" else "$counted guests")
            if (infants > 0) append(if (infants == 1) " · 1 infant" else " · $infants infants")
            if (pets > 0) append(if (pets == 1) " · 1 pet" else " · $pets pets")
        }

    fun toQuery(): Map<String, String> = mapOf(
        "adults" to adults.toString(),
        "children" to children.toString(),
        "infants" to infants.toString(),
        "pets" to pets.toString(),
    )

    companion object {
        fun from(json: JsonValue) = Guests(
            adults = json.int("adults", 1),
            children = json.int("children"),
            infants = json.int("infants"),
            pets = json.int("pets"),
        )
    }
}

data class Quote(
    val propertyId: String,
    val checkIn: String,
    val checkOut: String,
    val nights: Int,
    val guests: Guests,
    val currency: String,
    val perNight: List<NightlyRate>,
    val lines: List<QuoteLine>,
    val subtotal: Int,
    val discountTotal: Int,
    val feeTotal: Int,
    val taxTotal: Int,
    val serviceFee: Int,
    val total: Int,
    val securityDeposit: Int,
    val averageNightly: Int,
    val schedule: List<ScheduleEntry>,
    val cancellation: CancellationPolicy?,
    val errors: List<QuoteError>,
) {
    val isBookable: Boolean get() = errors.isEmpty() && nights > 0

    /** What the guest is charged when they tap Confirm. */
    val dueNow: Int get() = schedule.firstOrNull()?.amount ?: total

    val hasBalanceLater: Boolean get() = schedule.size > 1

    // --- Display -----------------------------------------------------------

    fun formatTotal(): String = Money.format(total, currency, cents = true)

    fun formatAverageNightly(): String = Money.format(averageNightly, currency, cents = false)

    fun formatDueNow(): String = Money.format(dueNow, currency, cents = true)

    /** "$248 night" for the sticky booking bar. */
    fun perNightLabel(): String = Money.perNight(averageNightly.toLong(), currency)

    /** The lines a breakdown sheet shows, in the order it shows them. */
    fun displayLines(): List<QuoteLine> = lines.filter { it.amount != 0 }

    /** The single sentence under the price: "$275 × 4 nights". */
    fun nightsLine(): String =
        "${Money.format(averageNightly, currency, cents = false)} × ${if (nights == 1) "1 night" else "$nights nights"}"

    companion object {
        fun from(json: JsonValue) = Quote(
            propertyId = json.str("propertyId"),
            checkIn = json.str("checkIn"),
            checkOut = json.str("checkOut"),
            nights = json.int("nights"),
            guests = Guests.from(json["guests"]),
            currency = json.str("currency").ifBlank { "USD" },
            perNight = json.list("perNight") { NightlyRate.from(it) },
            lines = json.list("lines") { QuoteLine.from(it) },
            subtotal = json.int("subtotal"),
            discountTotal = json.int("discountTotal"),
            feeTotal = json.int("feeTotal"),
            taxTotal = json.int("taxTotal"),
            serviceFee = json.int("serviceFee"),
            total = json.int("total"),
            securityDeposit = json.int("securityDeposit"),
            averageNightly = json.int("averageNightly"),
            schedule = json.list("schedule") { ScheduleEntry.from(it) },
            cancellation = json.nested("cancellation") { CancellationPolicy.from(it) },
            errors = json.list("errors") { QuoteError.from(it) },
        )
    }
}
