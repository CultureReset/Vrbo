package com.vrbo.shared.model

import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.bool
import com.vrbo.shared.json.double
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.intOrNull
import com.vrbo.shared.json.list
import com.vrbo.shared.json.nested
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull
import com.vrbo.shared.json.strings
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The host side: the PMS.
 *
 * A dashboard's job is to answer "is anything wrong, and what do I do next" in
 * the four seconds before someone puts the phone away. So the models here lead
 * with the exceptions — arrivals today, requests waiting on a decision, unread
 * messages — and keep the analytics behind them.
 */

// --- Dashboard -------------------------------------------------------------

data class PropertyPerformance(
    val propertyId: String,
    val title: String,
    val reference: String,
    val nightsAvailable: Int,
    val nightsBooked: Int,
    val nightsBlocked: Int,
    val occupancyPct: Double,
    val revenue: Int,
    val hostPayout: Int,
    val bookings: Int,
    val averageNightly: Int,
    /** Revenue per available night — the number that compares two listings fairly. */
    val revPAN: Int,
    val ratingAvg: Double,
    val ratingCount: Int,
) {
    companion object {
        fun from(json: JsonValue) = PropertyPerformance(
            propertyId = json.str("propertyId"),
            title = json.str("title"),
            reference = json.str("reference"),
            nightsAvailable = json.int("nightsAvailable"),
            nightsBooked = json.int("nightsBooked"),
            nightsBlocked = json.int("nightsBlocked"),
            occupancyPct = json.double("occupancyPct"),
            revenue = json.int("revenue"),
            hostPayout = json.int("hostPayout"),
            bookings = json.int("bookings"),
            averageNightly = json.int("averageNightly"),
            revPAN = json.int("revPAN"),
            ratingAvg = json.double("ratingAvg"),
            ratingCount = json.int("ratingCount"),
        )
    }
}

data class MonthlyRevenue(
    val month: String,
    val gross: Int,
    val net: Int,
    val bookings: Int,
) {
    /** "Oct" — the bar-chart label. */
    val shortLabel: String get() = Dates.parse("$month-01")?.month?.name?.take(3)?.lowercase()
        ?.replaceFirstChar { it.uppercase() } ?: month

    companion object {
        fun from(json: JsonValue) = MonthlyRevenue(
            month = json.str("month"),
            gross = json.int("gross"),
            net = json.int("net"),
            bookings = json.int("bookings"),
        )
    }
}

data class DashboardTotals(
    val revenue: Int,
    val hostPayout: Int,
    val bookings: Int,
    val nightsBooked: Int,
    val occupancyPct: Double,
    val averageNightly: Int,
) {
    companion object {
        fun from(json: JsonValue) = DashboardTotals(
            revenue = json.int("revenue"),
            hostPayout = json.int("hostPayout"),
            bookings = json.int("bookings"),
            nightsBooked = json.int("nightsBooked"),
            occupancyPct = json.double("occupancyPct"),
            averageNightly = json.int("averageNightly"),
        )
    }
}

/** Year-on-year pacing — "£12k ahead of this time last year". */
data class Pacing(
    val thisYearRevenue: Int,
    val lastYearRevenue: Int,
    val thisYearBookings: Int,
    val lastYearBookings: Int,
    val revenueChangePct: Double,
) {
    val isUp: Boolean get() = revenueChangePct >= 0

    /** "+18%" / "−4%" */
    val changeLabel: String
        get() = (if (isUp) "+" else "−") + "${abs(revenueChangePct).roundToInt()}%"

    companion object {
        fun from(json: JsonValue) = Pacing(
            thisYearRevenue = json["thisYear"].int("revenue"),
            lastYearRevenue = json["lastYear"].int("revenue"),
            thisYearBookings = json["thisYear"].int("bookings"),
            lastYearBookings = json["lastYear"].int("bookings"),
            revenueChangePct = json.double("revenueChangePct"),
        )
    }
}

/** A reservation row on any host list: booking + listing + guest. */
data class HostReservation(
    val booking: Booking,
    val property: BookingProperty?,
    val guestName: String,
    val guestEmail: String?,
    val guestPhone: String?,
    val guestAvatarUrl: String?,
) {
    companion object {
        fun from(json: JsonValue): HostReservation {
            val guest = json["guest"]
            val prop = json["property"]
            return HostReservation(
                booking = Booking.from(json["booking"]),
                property = prop.takeIf { it is JsonValue.Obj }?.let { BookingProperty.from(it) },
                guestName = listOf(guest.str("firstName"), guest.str("lastName"))
                    .filter { it.isNotBlank() }.joinToString(" ")
                    .ifBlank { guest.str("name") },
                guestEmail = guest.strOrNull("email"),
                guestPhone = guest.strOrNull("phone"),
                guestAvatarUrl = guest.strOrNull("avatarUrl"),
            )
        }
    }
}

/** A step in listing onboarding. */
data class OnboardingStep(
    val key: String,
    val label: String,
    val description: String,
    val required: Boolean,
    val complete: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = OnboardingStep(
            key = json.str("key"),
            label = json.str("label"),
            description = json.str("description"),
            required = json.bool("required", true),
            complete = json.bool("complete"),
        )
    }
}

data class OnboardingProgress(
    val accountId: String,
    val propertyId: String?,
    val steps: List<OnboardingStep>,
    val completedCount: Int,
    val requiredCount: Int,
    val percent: Int,
    val nextStep: String?,
    val canPublish: Boolean,
) {
    val isComplete: Boolean get() = canPublish

    companion object {
        fun from(json: JsonValue) = OnboardingProgress(
            accountId = json.str("accountId"),
            propertyId = json.strOrNull("propertyId"),
            steps = json.list("steps") { OnboardingStep.from(it) },
            completedCount = json.int("completedCount"),
            requiredCount = json.int("requiredCount"),
            percent = json.int("percent"),
            nextStep = json.strOrNull("nextStep"),
            canPublish = json.bool("canPublish"),
        )
    }
}

/**
 * The host home screen, in one request.
 *
 * `arrivingSoon`, `pendingRequests` and `unreadMessages` are the three counts
 * that turn into the action cards at the top. Everything else is context.
 */
data class HostDashboard(
    val windowFrom: String,
    val windowTo: String,
    val totals: DashboardTotals,
    val byProperty: List<PropertyPerformance>,
    val byMonth: List<MonthlyRevenue>,
    val arrivingSoon: Int,
    val pendingRequests: Int,
    val unreadMessages: Int,
    val pacing: Pacing?,
    val arrivals: List<HostReservation>,
    val requests: List<HostReservation>,
    val onboarding: OnboardingProgress?,
) {
    /** True when there is nothing needing a decision. Drives the calm state. */
    val allClear: Boolean get() = pendingRequests == 0 && unreadMessages == 0

    companion object {
        fun from(json: JsonValue): HostDashboard {
            val d = json["dashboard"]
            return HostDashboard(
                windowFrom = d["window"].str("from"),
                windowTo = d["window"].str("to"),
                totals = DashboardTotals.from(d["totals"]),
                byProperty = d.list("byProperty") { PropertyPerformance.from(it) },
                byMonth = d.list("byMonth") { MonthlyRevenue.from(it) },
                arrivingSoon = d.int("arrivingSoon"),
                pendingRequests = d.int("pendingRequests"),
                unreadMessages = d.int("unreadMessages"),
                pacing = json.nested("pacing") { Pacing.from(it) },
                arrivals = json.list("arrivals") { HostReservation.from(it) },
                requests = json.list("requests") { HostReservation.from(it) },
                onboarding = json.nested("onboarding") { OnboardingProgress.from(it) },
            )
        }
    }
}

// --- Calendar --------------------------------------------------------------

/**
 * One night on the host calendar.
 *
 * This is the densest cell in the product: it has to convey availability, the
 * rate, who is in the property, and whether today is a changeover — in about
 * 44 × 56 dp. `isCheckIn`/`isCheckOut` are what let a bar be drawn with a
 * notched start and end rather than a flat block, which is what makes a
 * back-to-back visually obvious.
 */
data class CalendarNight(
    val date: String,
    /** `available`, `booked`, `hold`, `blocked`. */
    val status: String,
    val rate: Int,
    val rateSource: String,
    val rateRuleName: String?,
    val minNights: Int,
    val bookingId: String?,
    val bookingReference: String?,
    val guestName: String?,
    val note: String?,
    val isCheckIn: Boolean,
    val isCheckOut: Boolean,
) {
    val isAvailable: Boolean get() = status == "available"
    val isBooked: Boolean get() = status == "booked"
    val isBlocked: Boolean get() = status == "blocked"
    val isHold: Boolean get() = status == "hold"

    /** True when a rule, not the base rate, set this price. */
    val hasCustomRate: Boolean get() = rateSource != "base"

    companion object {
        fun from(json: JsonValue) = CalendarNight(
            date = json.str("date"),
            status = json.str("status"),
            rate = json.int("rate"),
            rateSource = json.str("rateSource"),
            rateRuleName = json.strOrNull("rateRuleName"),
            minNights = json.int("minNights", 1),
            bookingId = json.strOrNull("bookingId"),
            bookingReference = json.strOrNull("bookingReference"),
            guestName = json.strOrNull("guestName"),
            note = json.strOrNull("note"),
            isCheckIn = json.bool("isCheckIn"),
            isCheckOut = json.bool("isCheckOut"),
        )
    }
}

data class CalendarRow(
    val propertyId: String,
    val propertyTitle: String,
    val propertyReference: String,
    val nights: List<CalendarNight>,
) {
    fun night(date: String): CalendarNight? = nights.firstOrNull { it.date == date }

    companion object {
        fun from(json: JsonValue): CalendarRow {
            val p = json["property"]
            return CalendarRow(
                propertyId = p.str("id"),
                propertyTitle = p.str("title"),
                propertyReference = p.str("reference"),
                nights = json.list("nights") { CalendarNight.from(it) },
            )
        }
    }
}

data class HostCalendar(
    val from: String,
    val to: String,
    val rows: List<CalendarRow>,
) {
    companion object {
        fun from(json: JsonValue) = HostCalendar(
            from = json.str("from"),
            to = json.str("to"),
            rows = json.list("rows") { CalendarRow.from(it) },
        )
    }
}

// --- Earnings --------------------------------------------------------------

data class Payout(
    val id: String,
    val status: String,
    val currency: String,
    val grossAmount: Int,
    val commissionAmount: Int,
    val adjustmentAmount: Int,
    val netAmount: Int,
    val periodStart: String,
    val periodEnd: String,
    val scheduledFor: String?,
    val paidAt: String?,
    val reference: String,
) {
    val isPaid: Boolean get() = status == "paid"

    /** "May 13 – Aug 4" */
    val periodLabel: String get() = Dates.range(periodStart, periodEnd)

    fun formatNet(): String = Money.format(netAmount, currency, cents = true)

    companion object {
        fun from(json: JsonValue) = Payout(
            id = json.str("id"),
            status = json.str("status"),
            currency = json.str("currency").ifBlank { "USD" },
            grossAmount = json.int("grossAmount"),
            commissionAmount = json.int("commissionAmount"),
            adjustmentAmount = json.int("adjustmentAmount"),
            netAmount = json.int("netAmount"),
            periodStart = json.str("periodStart"),
            periodEnd = json.str("periodEnd"),
            scheduledFor = json.strOrNull("scheduledFor"),
            paidAt = json.strOrNull("paidAt"),
            reference = json.str("reference"),
        )
    }
}

data class PayoutMethod(
    val id: String,
    val kind: String,
    val label: String,
    val last4: String?,
    val currency: String,
    val isDefault: Boolean,
    val status: String,
) {
    companion object {
        fun from(json: JsonValue) = PayoutMethod(
            id = json.str("id"),
            kind = json.str("kind"),
            label = json.str("label"),
            last4 = json.strOrNull("last4"),
            currency = json.str("currency").ifBlank { "USD" },
            isDefault = json.bool("isDefault"),
            status = json.str("status"),
        )
    }
}

/** The next payout, itemised — what will land and which stays produced it. */
data class PayoutPreview(
    val gross: Int,
    val commission: Int,
    val adjustments: Int,
    val net: Int,
    val periodStart: String,
    val periodEnd: String,
    val bookingCount: Int,
) {
    companion object {
        fun from(json: JsonValue) = PayoutPreview(
            gross = json.int("gross"),
            commission = json.int("commission"),
            adjustments = json.int("adjustments"),
            net = json.int("net"),
            periodStart = json.str("periodStart"),
            periodEnd = json.str("periodEnd"),
            bookingCount = json.list("bookings") { it }.size,
        )
    }
}

data class Earnings(
    val paidToDate: Int,
    val scheduled: Int,
    val onHold: Int,
    val nextPayout: Payout?,
    val recent: List<Payout>,
    val preview: PayoutPreview?,
    val byMonth: List<MonthlyRevenue>,
) {
    companion object {
        fun from(json: JsonValue): Earnings {
            val o = json["overview"]
            return Earnings(
                paidToDate = o.int("paidToDate"),
                scheduled = o.int("scheduled"),
                onHold = o.int("onHold"),
                nextPayout = o.nested("nextPayout") { Payout.from(it) },
                recent = o.list("recent") { Payout.from(it) },
                preview = json.nested("preview") { PayoutPreview.from(it) },
                byMonth = json.list("byMonth") { MonthlyRevenue.from(it) },
            )
        }
    }
}

// --- Rates and rules -------------------------------------------------------

data class RateRule(
    val id: String,
    val name: String,
    val kind: String,
    val startsOn: String?,
    val endsOn: String?,
    val weekdays: List<Int>,
    val amount: Int,
    val minNights: Int?,
    val priority: Int,
    val enabled: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = RateRule(
            id = json.str("id"),
            name = json.str("name"),
            kind = json.str("kind"),
            startsOn = json.strOrNull("startsOn"),
            endsOn = json.strOrNull("endsOn"),
            weekdays = json.strings("weekdays").mapNotNull { it.toIntOrNull() },
            amount = json.int("amount"),
            minNights = json.intOrNull("minNights"),
            priority = json.int("priority"),
            enabled = json.bool("enabled", true),
        )
    }
}

data class LosDiscount(val nights: Int, val percent: Int) {
    companion object {
        fun from(json: JsonValue) = LosDiscount(json.int("nights"), json.int("percent"))
    }
}

/** An external calendar this listing syncs with. */
data class ChannelLink(
    val id: String,
    val channel: String,
    val direction: String,
    val url: String?,
    val lastSyncAt: String?,
    val lastSyncStatus: String?,
    val nightsImported: Int,
    val enabled: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = ChannelLink(
            id = json.str("id"),
            channel = json.str("channel"),
            direction = json.str("direction"),
            url = json.strOrNull("url"),
            lastSyncAt = json.strOrNull("lastSyncAt"),
            lastSyncStatus = json.strOrNull("lastSyncStatus"),
            nightsImported = json.int("nightsImported"),
            enabled = json.bool("enabled", true),
        )
    }
}

/**
 * A listing as the host's own list shows it.
 *
 * Carries the two counts a portfolio row actually needs — how many stays are
 * coming and how many requests are waiting — so the list can badge a listing
 * that needs attention without a request per row.
 */
data class HostListing(
    val property: PropertyDetail,
    val photo: String?,
    val upcoming: Int,
    val pending: Int,
) {
    val id: String get() = property.id
    val title: String get() = property.title
    val isPublished: Boolean get() = property.status == "published"

    /** True when this row should draw the attention dot. */
    val needsAttention: Boolean get() = pending > 0 || !isPublished

    companion object {
        fun from(json: JsonValue) = HostListing(
            property = PropertyDetail.from(json),
            photo = json.strOrNull("photo"),
            upcoming = json.int("upcoming"),
            pending = json.int("pending"),
        )
    }
}

/** A person with a login on the account — distinct from housekeeping staff. */
data class TeamMember(
    val id: String,
    val userId: String,
    val name: String,
    val email: String,
    val role: String,
    val propertyIds: List<String>,
    val status: String,
) {
    companion object {
        fun from(json: JsonValue) = TeamMember(
            id = json.str("id"),
            userId = json.str("userId"),
            name = json.str("name"),
            email = json.str("email"),
            role = json.str("role"),
            propertyIds = json.strings("propertyIds"),
            status = json.str("status"),
        )
    }
}
