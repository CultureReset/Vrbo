package com.vrbo.shared.model

import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.bool
import com.vrbo.shared.json.doubleOrNull
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.list
import com.vrbo.shared.json.nested
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull
import java.time.LocalDate

/**
 * Reservations.
 *
 * The quote is stored **on** the booking, frozen at the moment it was made.
 * A rate change next week, a new cleaning fee, a tax rise — none of them
 * rewrite what a guest agreed to pay. That is why [Booking] carries a whole
 * [Quote] rather than a foreign key to the current price.
 */

/** The states a reservation moves through. Strings, matching the server. */
object BookingStatus {
    const val PENDING = "pending"
    const val CONFIRMED = "confirmed"
    const val CHECKED_IN = "checked_in"
    const val COMPLETED = "completed"
    const val CANCELLED = "cancelled"
    const val DECLINED = "declined"
    const val EXPIRED = "expired"

    /** Everything that still occupies the calendar. */
    val live = setOf(PENDING, CONFIRMED, CHECKED_IN)

    fun label(status: String): String = when (status) {
        PENDING -> "Awaiting host"
        CONFIRMED -> "Confirmed"
        CHECKED_IN -> "Checked in"
        COMPLETED -> "Completed"
        CANCELLED -> "Cancelled"
        DECLINED -> "Declined"
        EXPIRED -> "Expired"
        else -> status.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }

    /** Drives the chip colour. Kept here so every surface agrees. */
    fun tone(status: String): String = when (status) {
        CONFIRMED, CHECKED_IN, COMPLETED -> "success"
        PENDING -> "warning"
        CANCELLED, DECLINED, EXPIRED -> "danger"
        else -> "neutral"
    }
}

data class Booking(
    val id: String,
    val reference: String,
    val propertyId: String,
    val accountId: String,
    val travelerId: String?,
    val status: String,
    val checkIn: String,
    val checkOut: String,
    val nights: Int,
    val guests: Guests,
    val currency: String,
    val quote: Quote?,
    val total: Int,
    val paidToDate: Int,
    val refundedToDate: Int,
    val hostPayout: Int,
    val commission: Int,
    val source: String,
    val guestMessage: String?,
    val expiresAt: String?,
    val confirmedAt: String?,
    val cancelledAt: String?,
    val cancellationReason: String?,
    val createdAt: String,
) {
    val isLive: Boolean get() = status in BookingStatus.live
    val isPending: Boolean get() = status == BookingStatus.PENDING
    val isCancelled: Boolean get() = status == BookingStatus.CANCELLED || status == BookingStatus.DECLINED

    val outstanding: Int get() = (total - paidToDate - refundedToDate).coerceAtLeast(0)

    val checkInDate: LocalDate? get() = Dates.parse(checkIn)

    /** "Oct 21 – 24" */
    val dateRange: String get() = Dates.range(checkIn, checkOut)

    /** "In 3 weeks" / "Today" */
    fun countdown(from: LocalDate = Dates.today()): String = Dates.relative(checkIn, from)

    fun formatTotal(): String = Money.format(total, currency, cents = true)

    /**
     * Whether the guest can still cancel themselves. A stay that has started
     * is a conversation with the host, not a button.
     */
    val canCancel: Boolean get() = status == BookingStatus.CONFIRMED || status == BookingStatus.PENDING

    companion object {
        fun from(json: JsonValue) = Booking(
            id = json.str("id"),
            reference = json.str("reference"),
            propertyId = json.str("propertyId"),
            accountId = json.str("accountId"),
            travelerId = json.strOrNull("travelerId"),
            status = json.str("status"),
            checkIn = json.str("checkIn"),
            checkOut = json.str("checkOut"),
            nights = json.int("nights"),
            guests = Guests.from(json["guests"]),
            currency = json.str("currency").ifBlank { "USD" },
            quote = json.nested("quote") { Quote.from(it) },
            total = json.int("total"),
            paidToDate = json.int("paidToDate"),
            refundedToDate = json.int("refundedToDate"),
            hostPayout = json.int("hostPayout"),
            commission = json.int("commission"),
            source = json.str("source"),
            guestMessage = json.strOrNull("guestMessage"),
            expiresAt = json.strOrNull("expiresAt"),
            confirmedAt = json.strOrNull("confirmedAt"),
            cancelledAt = json.strOrNull("cancelledAt"),
            cancellationReason = json.strOrNull("cancellationReason"),
            createdAt = json.str("createdAt"),
        )
    }
}

/** Just enough listing to draw a trip card without a second request. */
data class BookingProperty(
    val id: String,
    val title: String,
    val city: String,
    val region: String,
    val country: String,
    val propertyType: String,
    val photo: String?,
    val timezone: String,
    val lat: Double?,
    val lng: Double?,
) {
    val location: String get() = listOf(city, region).filter { it.isNotBlank() }.joinToString(", ")

    companion object {
        fun from(json: JsonValue) = BookingProperty(
            id = json.str("id"),
            title = json.str("title"),
            city = json.str("city"),
            region = json.str("region"),
            country = json.str("country"),
            propertyType = json.str("propertyType"),
            photo = json.strOrNull("photo"),
            timezone = json.str("timezone"),
            lat = json.doubleOrNull("lat"),
            lng = json.doubleOrNull("lng"),
        )
    }
}

/** A trip card: the reservation plus the listing it is for. */
data class Trip(
    val booking: Booking,
    val property: BookingProperty?,
) {
    companion object {
        fun from(json: JsonValue) = Trip(
            booking = Booking.from(json["booking"]),
            property = json.nested("property") { BookingProperty.from(it) },
        )
    }
}

/** `GET /api/bookings` — already bucketed by the server. */
data class Trips(
    val upcoming: List<Trip>,
    val past: List<Trip>,
    val cancelled: List<Trip>,
) {
    val isEmpty: Boolean get() = upcoming.isEmpty() && past.isEmpty() && cancelled.isEmpty()

    companion object {
        fun from(json: JsonValue) = Trips(
            upcoming = json.list("upcoming") { Trip.from(it) },
            past = json.list("past") { Trip.from(it) },
            cancelled = json.list("cancelled") { Trip.from(it) },
        )
    }
}

/** One instalment as recorded on the booking, not as quoted. */
data class Payment(
    val id: String,
    val kind: String,
    val status: String,
    val amount: Int,
    val currency: String,
    val dueDate: String?,
    val capturedAt: String?,
    val brand: String?,
    val last4: String?,
    val provider: String,
    val failureReason: String?,
) {
    /** "Visa ···· 4242", or the provider name when there is no card on file. */
    val instrumentLabel: String
        get() = when {
            brand != null && last4 != null -> "${brand.replaceFirstChar { it.uppercase() }} ···· $last4"
            last4 != null -> "···· $last4"
            else -> provider.replaceFirstChar { it.uppercase() }
        }

    companion object {
        fun from(json: JsonValue) = Payment(
            id = json.str("id"),
            kind = json.str("kind"),
            status = json.str("status"),
            amount = json.int("amount"),
            currency = json.str("currency").ifBlank { "USD" },
            dueDate = json.strOrNull("dueDate"),
            capturedAt = json.strOrNull("capturedAt"),
            brand = json.strOrNull("brand"),
            last4 = json.strOrNull("last4"),
            provider = json.str("provider").ifBlank { "simulated" },
            failureReason = json.strOrNull("failureReason"),
        )
    }
}

/**
 * What the guest would get back if they cancelled **right now**.
 *
 * Computed by the server against the frozen quote and whichever policy tier
 * applies today. Showing a number the guest can act on, with the sentence that
 * explains it, is the difference between a cancel dialog and a support ticket —
 * so `explanation` is carried through verbatim rather than reconstructed.
 */
data class RefundPreview(
    val refundPct: Int,
    val totalRefund: Int,
    val guestForfeits: Int,
    val hostRetains: Int,
    val daysBeforeCheckIn: Int,
    val explanation: String,
    val tierLabel: String?,
) {
    val isFullRefund: Boolean get() = refundPct >= 100
    val isNoRefund: Boolean get() = totalRefund == 0

    companion object {
        fun from(json: JsonValue) = RefundPreview(
            refundPct = json.int("refundPct"),
            totalRefund = json.int("totalRefund"),
            guestForfeits = json.int("guestForfeits"),
            hostRetains = json.int("hostRetains"),
            daysBeforeCheckIn = json.int("daysBeforeCheckIn"),
            explanation = json.str("explanation"),
            tierLabel = json["tier"].strOrNull("label"),
        )
    }
}

/** The money side of a reservation, already totalled by the server. */
data class PaymentSummary(
    val payments: List<Payment>,
    val paid: Int,
    val refunded: Int,
    val scheduled: Int,
    val balance: Int,
) {
    val hasBalance: Boolean get() = balance > 0

    companion object {
        val empty = PaymentSummary(emptyList(), 0, 0, 0, 0)

        fun from(json: JsonValue) = PaymentSummary(
            payments = json.list("payments") { Payment.from(it) },
            paid = json.int("paid"),
            refunded = json.int("refunded"),
            scheduled = json.int("scheduled"),
            balance = json.int("balance"),
        )
    }
}

/** The reservation detail screen's payload — one request, whole screen. */
data class BookingDetail(
    val booking: Booking,
    val property: BookingProperty?,
    /** Only revealed once confirmed — see the API's own rule. */
    val address: String?,
    val houseRules: HouseRules?,
    val host: HostProfile?,
    val payments: PaymentSummary,
    val refundPreview: RefundPreview?,
    val canCancel: Boolean,
    val canReview: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = BookingDetail(
            booking = Booking.from(json["booking"]),
            property = json.nested("property") { BookingProperty.from(it) },
            address = json["address"].asStringOrNull(),
            houseRules = json.nested("houseRules") { HouseRules.from(it) },
            host = json.nested("host") { HostProfile.from(it) },
            payments = json.nested("payments") { PaymentSummary.from(it) } ?: PaymentSummary.empty,
            refundPreview = json.nested("refundPreview") { RefundPreview.from(it) },
            canCancel = json.bool("canCancel"),
            canReview = json.bool("canReview"),
        )
    }
}

private fun JsonValue.asStringOrNull(): String? = (this as? JsonValue.Str)?.value
