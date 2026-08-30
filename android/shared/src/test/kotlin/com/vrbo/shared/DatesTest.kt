package com.vrbo.shared

import com.vrbo.shared.format.Dates
import java.time.LocalDate
import java.time.YearMonth
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DatesTest {

    private val mar14 = LocalDate.of(2026, 3, 14)
    private val mar17 = LocalDate.of(2026, 3, 17)

    @Test
    fun `check-out is exclusive, so 14 to 17 is three nights`() {
        assertEquals(3, Dates.nightsBetween(mar14, mar17))
        assertEquals(3, Dates.nightsBetween("2026-03-14", "2026-03-17"))
    }

    @Test
    fun `the nights of a stay do not include the check-out day`() {
        val nights = Dates.eachNight(mar14, mar17)
        assertEquals(3, nights.size)
        assertEquals(listOf(14, 15, 16), nights.map { it.dayOfMonth })
        assertTrue(nights.none { it == mar17 }, "the 17th belongs to whoever checks in that day")
    }

    @Test
    fun `a zero-night range has no nights`() {
        assertEquals(emptyList(), Dates.eachNight(mar14, mar14))
        assertEquals(emptyList(), Dates.eachNight(mar17, mar14))
    }

    @Test
    fun `back-to-back stays do not overlap`() {
        // One guest leaves the 17th, the next arrives the 17th. Legal.
        assertTrue(
            !Dates.rangesOverlap(mar14, mar17, mar17, LocalDate.of(2026, 3, 20)),
            "a same-day changeover is not a double booking",
        )
    }

    @Test
    fun `an actual overlap is detected`() {
        assertTrue(Dates.rangesOverlap(mar14, mar17, LocalDate.of(2026, 3, 16), LocalDate.of(2026, 3, 20)))
        assertTrue(Dates.rangesOverlap(LocalDate.of(2026, 3, 10), LocalDate.of(2026, 3, 20), mar14, mar17))
    }

    @Test
    fun `weekend nights are Friday and Saturday`() {
        // A "weekend rate" prices the nights people stay, not the days.
        assertTrue(Dates.isWeekendNight(LocalDate.of(2026, 3, 13)), "Friday")
        assertTrue(Dates.isWeekendNight(LocalDate.of(2026, 3, 14)), "Saturday")
        assertTrue(!Dates.isWeekendNight(LocalDate.of(2026, 3, 15)), "Sunday night is not a weekend rate")
    }

    @Test
    fun `a stay range renders in the shortest unambiguous form`() {
        assertEquals("Mar 14 – 17", Dates.range("2026-03-14", "2026-03-17"))
        assertEquals("Mar 28 – Apr 2", Dates.range("2026-03-28", "2026-04-02"))
        assertEquals("Dec 28, 2026 – Jan 2, 2027", Dates.range("2026-12-28", "2027-01-02"))
    }

    @Test
    fun `junk dates return empty rather than throwing on a render pass`() {
        assertNull(Dates.parse("not a date"))
        assertNull(Dates.parse(null))
        assertNull(Dates.parse(""))
        assertEquals("", Dates.medium("nonsense"))
        assertEquals("", Dates.range(null, null))
    }

    @Test
    fun `an ISO timestamp truncates to its civil date`() {
        assertEquals(LocalDate.of(2026, 8, 30), Dates.parse("2026-08-30T07:44:26.159Z"))
    }

    @Test
    fun `relative labels read the way a trip card should`() {
        val today = LocalDate.of(2026, 3, 14)
        assertEquals("Today", Dates.relative("2026-03-14", today))
        assertEquals("Tomorrow", Dates.relative("2026-03-15", today))
        assertEquals("Yesterday", Dates.relative("2026-03-13", today))
        assertEquals("In 5 days", Dates.relative("2026-03-19", today))
        assertEquals("In 3 weeks", Dates.relative("2026-04-04", today))
        assertEquals("5 days ago", Dates.relative("2026-03-09", today))
    }

    @Test
    fun `the month grid pads to the right weekday column`() {
        // March 2026 starts on a Sunday, so no leading blanks.
        val march = Dates.monthGrid(YearMonth.of(2026, 3))
        assertEquals(31, march.count { it != null })
        assertEquals(0, march.takeWhile { it == null }.size)

        // April 2026 starts on a Wednesday: three blanks before the 1st.
        val april = Dates.monthGrid(YearMonth.of(2026, 4))
        assertEquals(3, april.takeWhile { it == null }.size)
        assertEquals(LocalDate.of(2026, 4, 1), april[3])
    }

    @Test
    fun `the grid column headings are Sunday-first and match the padding`() {
        assertEquals(7, Dates.weekdayInitials.size)
        assertEquals("S", Dates.weekdayInitials.first())
    }

    @Test
    fun `month labels are human`() {
        assertEquals("March 2026", Dates.monthLabel(YearMonth.of(2026, 3)))
    }

    @Test
    fun `nights label handles the singular`() {
        assertEquals("1 night", Dates.nightsLabel(1))
        assertEquals("3 nights", Dates.nightsLabel(3))
    }
}
