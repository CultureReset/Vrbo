package com.vrbo.shared.state

import com.vrbo.shared.format.Dates
import com.vrbo.shared.model.StayRule
import java.time.LocalDate

/**
 * The date picker's logic, with no UI in it.
 *
 * A stay calendar has to say more than "taken / free". It has to know that the
 * 17th is bookable as a **check-out** but not as a check-in because someone
 * arrives that day; that a Saturday-only property will refuse a Tuesday
 * arrival; that three nights is below the minimum here but not there.
 *
 * Getting that wrong produces the worst interaction in travel booking: tapping
 * dates, hitting Search, and being told one reason at a time why they don't
 * work. So all of it is decided *before* a tap, per cell, and the picker
 * simply renders what [dayState] says.
 */

/** How one day in the grid should render and behave. */
enum class DayState {
    /** Before today, or outside the booking window. */
    UNAVAILABLE,

    /** A night someone else has. Never a check-in; may be a check-out. */
    BOOKED,

    /** Free, and legal to tap right now. */
    SELECTABLE,

    /** Free, but not legal as the *next* tap — a min-stay or arrival-day rule. */
    BLOCKED_BY_RULE,

    /** The chosen check-in. */
    START,

    /** The chosen check-out. */
    END,

    /** Between the two. */
    IN_RANGE,
}

/**
 * A date range being chosen.
 *
 * Modelled as a two-state machine rather than two independent fields: tapping
 * with a complete range starts a **new** range rather than editing the old
 * one, which is what a traveler means by tapping a third date and is what
 * every good picker does.
 */
data class DateSelection(
    val checkIn: LocalDate? = null,
    val checkOut: LocalDate? = null,
) {
    val isComplete: Boolean get() = checkIn != null && checkOut != null
    val isEmpty: Boolean get() = checkIn == null

    val nights: Int get() = if (isComplete) Dates.nightsBetween(checkIn!!, checkOut!!) else 0

    /** "Oct 21 – 24 · 3 nights" */
    fun label(): String = when {
        isComplete -> "${Dates.range(Dates.iso(checkIn!!), Dates.iso(checkOut!!))} · ${Dates.nightsLabel(nights)}"
        checkIn != null -> "${Dates.short(checkIn)} – select checkout"
        else -> "Add dates"
    }

    /**
     * Applies a tap.
     *
     * The rules, in order:
     *  - nothing chosen        → this becomes the check-in
     *  - check-in chosen, this is after it → this becomes the check-out
     *  - check-in chosen, this is before or equal → restart from this date
     *  - both chosen           → restart from this date
     *
     * That last one is the important one, and it is why this returns a whole
     * new selection rather than mutating.
     */
    fun tap(date: LocalDate): DateSelection = when {
        isComplete -> DateSelection(checkIn = date)
        checkIn == null -> DateSelection(checkIn = date)
        date.isAfter(checkIn) -> copy(checkOut = date)
        else -> DateSelection(checkIn = date)
    }

    fun clear(): DateSelection = DateSelection()

    fun toIso(): Pair<String?, String?> =
        (checkIn?.let { Dates.iso(it) }) to (checkOut?.let { Dates.iso(it) })
}

/**
 * Decides how one cell renders.
 *
 * Called per visible day, so it stays allocation-free and takes the taken
 * nights as a [Set] rather than a list.
 *
 * @param unavailable nights already booked, held or blocked
 * @param rule        the listing's stay rules, when known
 */
fun dayState(
    date: LocalDate,
    selection: DateSelection,
    unavailable: Set<String>,
    rule: StayRule? = null,
    today: LocalDate = Dates.today(),
): DayState {
    val iso = Dates.iso(date)

    // --- Already chosen ----------------------------------------------------
    if (date == selection.checkIn) return DayState.START
    if (date == selection.checkOut) return DayState.END
    if (selection.isComplete && date.isAfter(selection.checkIn) && date.isBefore(selection.checkOut)) {
        return DayState.IN_RANGE
    }

    // --- Hard limits -------------------------------------------------------
    if (date.isBefore(today)) return DayState.UNAVAILABLE

    if (rule != null) {
        if (date.isBefore(today.plusDays(rule.advanceNoticeDays.toLong()))) return DayState.UNAVAILABLE
        if (date.isAfter(today.plusDays(rule.bookingWindowDays.toLong()))) return DayState.UNAVAILABLE
    }

    // --- Choosing a check-out ----------------------------------------------
    if (selection.checkIn != null && selection.checkOut == null) {
        // Only forward. A date before the check-in is a fresh start, not an error.
        if (!date.isAfter(selection.checkIn)) return DayState.SELECTABLE

        // The check-out night itself is never occupied by this stay, so a
        // booked date can still be a legal check-out — but nothing past it can.
        val nightsBetween = Dates.eachNight(selection.checkIn, date)
        if (nightsBetween.any { Dates.iso(it) in unavailable }) return DayState.UNAVAILABLE

        if (rule != null) {
            val stayLength = Dates.nightsBetween(selection.checkIn, date)
            if (stayLength < rule.minNights) return DayState.BLOCKED_BY_RULE
            if (stayLength > rule.maxNights) return DayState.UNAVAILABLE
            if (rule.checkOutDays.isNotEmpty() && (date.dayOfWeek.value % 7) !in rule.checkOutDays) {
                return DayState.BLOCKED_BY_RULE
            }
        }
        return DayState.SELECTABLE
    }

    // --- Choosing a check-in -----------------------------------------------
    if (iso in unavailable) return DayState.BOOKED

    if (rule != null && rule.checkInDays.isNotEmpty() && (date.dayOfWeek.value % 7) !in rule.checkInDays) {
        return DayState.BLOCKED_BY_RULE
    }

    return DayState.SELECTABLE
}

/** Whether a cell should accept a tap. Blocked-by-rule days are shown, not hidden. */
fun DayState.isTappable(): Boolean =
    this == DayState.SELECTABLE || this == DayState.START || this == DayState.END || this == DayState.IN_RANGE

/**
 * Why a range cannot be booked, in one sentence, before the user submits.
 *
 * Returns null when the selection is fine. The server checks all of this again
 * and remains the authority — this exists so the sheet can say "3-night minimum"
 * under the calendar instead of after a round trip.
 */
fun validateSelection(
    selection: DateSelection,
    unavailable: Set<String>,
    rule: StayRule?,
    today: LocalDate = Dates.today(),
): String? {
    val checkIn = selection.checkIn ?: return null
    val checkOut = selection.checkOut ?: return null

    if (!checkOut.isAfter(checkIn)) return "Check-out has to be after check-in."

    val nights = Dates.nightsBetween(checkIn, checkOut)
    val occupied = Dates.eachNight(checkIn, checkOut).filter { Dates.iso(it) in unavailable }
    if (occupied.isNotEmpty()) {
        return if (occupied.size == 1) {
            "${Dates.short(occupied.first())} isn't available."
        } else {
            "${occupied.size} of those nights aren't available."
        }
    }

    if (rule != null) {
        if (nights < rule.minNights) return "This place has a ${rule.minNights}-night minimum."
        if (nights > rule.maxNights) return "This place takes bookings up to ${rule.maxNights} nights."
        if (checkIn.isBefore(today.plusDays(rule.advanceNoticeDays.toLong()))) {
            return "This place needs ${rule.advanceNoticeDays} days' notice."
        }
    }

    return null
}
