package com.vrbo.shared.format

import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.util.Locale

/**
 * Civil dates, matching the server's kernel exactly.
 *
 * A stay is a pair of *calendar* dates, not instants. A guest who books
 * 14–17 March has booked those days wherever their phone happens to be, and
 * whatever the property's timezone is. Introducing a timezone here is how you
 * get a booking that shifts a night when someone flies west.
 *
 * So: `YYYY-MM-DD` strings on the wire, [LocalDate] in memory, and never an
 * `Instant`, a `ZoneId` or a `Date` in a stay calculation.
 *
 * **Check-in is inclusive, check-out is exclusive.** 14th → 17th is three
 * nights: the 14th, 15th and 16th. The night of the 17th belongs to whoever
 * checks in that day, which is exactly what makes a back-to-back booking legal
 * and a same-day turnover urgent.
 */
object Dates {

    private val monthDay = DateTimeFormatter.ofPattern("MMM d", Locale.US)
    private val monthDayYear = DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.US)
    private val longForm = DateTimeFormatter.ofPattern("EEE, MMM d, yyyy", Locale.US)
    private val weekdayShort = DateTimeFormatter.ofPattern("EEE d MMM", Locale.US)

    fun today(): LocalDate = LocalDate.now()

    /** Parses `YYYY-MM-DD`. Returns null rather than throwing on junk. */
    fun parse(iso: String?): LocalDate? =
        iso?.takeIf { it.length >= 10 }?.let { runCatching { LocalDate.parse(it.substring(0, 10)) }.getOrNull() }

    fun iso(date: LocalDate): String = date.toString()

    /** Nights between two dates — check-out exclusive, so this is the difference. */
    fun nightsBetween(checkIn: LocalDate, checkOut: LocalDate): Int =
        (checkOut.toEpochDay() - checkIn.toEpochDay()).toInt()

    fun nightsBetween(checkIn: String, checkOut: String): Int {
        val a = parse(checkIn) ?: return 0
        val b = parse(checkOut) ?: return 0
        return nightsBetween(a, b)
    }

    /** The nights a stay occupies — check-out is **not** among them. */
    fun eachNight(checkIn: LocalDate, checkOut: LocalDate): List<LocalDate> {
        if (!checkOut.isAfter(checkIn)) return emptyList()
        return generateSequence(checkIn) { it.plusDays(1) }
            .takeWhile { it.isBefore(checkOut) }
            .toList()
    }

    /** Two stays overlap when each starts before the other ends. */
    fun rangesOverlap(aIn: LocalDate, aOut: LocalDate, bIn: LocalDate, bOut: LocalDate): Boolean =
        aIn.isBefore(bOut) && bIn.isBefore(aOut)

    fun isWeekendNight(date: LocalDate): Boolean =
        date.dayOfWeek.value == 5 || date.dayOfWeek.value == 6 // Fri, Sat

    // --- Display -----------------------------------------------------------

    /** "Mar 14" */
    fun short(date: LocalDate): String = date.format(monthDay)

    fun short(iso: String?): String = parse(iso)?.format(monthDay) ?: ""

    /** "Mar 14, 2026" */
    fun medium(iso: String?): String = parse(iso)?.format(monthDayYear) ?: ""

    /** "Sat, Mar 14, 2026" — the date-heading form on the housekeeping board. */
    fun long(iso: String?): String = parse(iso)?.format(longForm) ?: ""

    /** "Sat 14 Mar" */
    fun weekday(iso: String?): String = parse(iso)?.format(weekdayShort) ?: ""

    /**
     * A stay, in the shortest form that stays unambiguous.
     *
     *   same month  → "Mar 14 – 17"
     *   same year   → "Mar 28 – Apr 2"
     *   otherwise   → "Dec 28, 2026 – Jan 2, 2027"
     */
    fun range(checkIn: String?, checkOut: String?): String {
        val a = parse(checkIn) ?: return ""
        val b = parse(checkOut) ?: return short(a)

        return when {
            a.year == b.year && a.month == b.month -> "${a.format(monthDay)} – ${b.dayOfMonth}"
            a.year == b.year -> "${a.format(monthDay)} – ${b.format(monthDay)}"
            else -> "${a.format(monthDayYear)} – ${b.format(monthDayYear)}"
        }
    }

    /** "3 nights" / "1 night" */
    fun nightsLabel(nights: Int): String = if (nights == 1) "1 night" else "$nights nights"

    /**
     * How far away a date is, for a trip card: "In 3 days", "Tomorrow",
     * "Today", "2 weeks ago".
     */
    fun relative(iso: String?, from: LocalDate = today()): String {
        val date = parse(iso) ?: return ""
        val days = (date.toEpochDay() - from.toEpochDay()).toInt()

        return when {
            days == 0 -> "Today"
            days == 1 -> "Tomorrow"
            days == -1 -> "Yesterday"
            days in 2..13 -> "In $days days"
            days in 14..60 -> "In ${days / 7} weeks"
            days > 60 -> "In ${days / 30} months"
            days in -13..-2 -> "${-days} days ago"
            days in -60..-14 -> "${-days / 7} weeks ago"
            else -> "${-days / 30} months ago"
        }
    }

    // --- Calendar grids ----------------------------------------------------

    /**
     * A month laid out as calendar cells, Sunday-first, with leading nulls for
     * the blank days before the 1st. The host calendar and the traveler date
     * picker both draw from this, so the two never disagree about which column
     * a Tuesday is in.
     */
    fun monthGrid(month: YearMonth): List<LocalDate?> {
        val first = month.atDay(1)
        // DayOfWeek is Mon=1…Sun=7; the grid is Sunday-first.
        val leading = first.dayOfWeek.value % 7
        return List(leading) { null } + (1..month.lengthOfMonth()).map { month.atDay(it) }
    }

    /** "March 2026" */
    fun monthLabel(month: YearMonth): String =
        "${month.month.getDisplayName(TextStyle.FULL, Locale.US)} ${month.year}"

    /** Single-letter column headings, Sunday-first. */
    val weekdayInitials = listOf("S", "M", "T", "W", "T", "F", "S")
}
