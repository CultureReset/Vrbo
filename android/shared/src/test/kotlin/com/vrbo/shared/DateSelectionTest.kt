package com.vrbo.shared

import com.vrbo.shared.model.StayRule
import com.vrbo.shared.state.DateSelection
import com.vrbo.shared.state.DayState
import com.vrbo.shared.state.dayState
import com.vrbo.shared.state.isTappable
import com.vrbo.shared.state.validateSelection
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The date picker is where a booking flow is won or lost, so its rules get the
 * most tests in the module.
 */
class DateSelectionTest {

    private val today = LocalDate.of(2026, 3, 1)
    private fun d(day: Int): LocalDate = LocalDate.of(2026, 3, day)

    private val anyDay = StayRule(
        minNights = 1, maxNights = 30, advanceNoticeDays = 0,
        bookingWindowDays = 365, checkInDays = emptyList(), checkOutDays = emptyList(), turnoverDays = 0,
    )

    // --- Tapping -----------------------------------------------------------

    @Test
    fun `the first tap sets the check-in`() {
        val s = DateSelection().tap(d(14))
        assertEquals(d(14), s.checkIn)
        assertNull(s.checkOut)
        assertTrue(!s.isComplete)
    }

    @Test
    fun `a later second tap completes the range`() {
        val s = DateSelection().tap(d(14)).tap(d(17))
        assertEquals(d(14) to d(17), s.checkIn to s.checkOut)
        assertEquals(3, s.nights)
    }

    @Test
    fun `tapping earlier than the check-in restarts rather than inverting`() {
        val s = DateSelection().tap(d(14)).tap(d(10))
        assertEquals(d(10), s.checkIn)
        assertNull(s.checkOut, "a backwards tap means 'I meant this one', not a negative stay")
    }

    @Test
    fun `tapping the check-in again restarts`() {
        val s = DateSelection().tap(d(14)).tap(d(14))
        assertEquals(d(14), s.checkIn)
        assertNull(s.checkOut)
    }

    @Test
    fun `a third tap on a complete range starts a new one`() {
        // This is what a traveler means, and what every good picker does.
        val s = DateSelection().tap(d(14)).tap(d(17)).tap(d(20))
        assertEquals(d(20), s.checkIn)
        assertNull(s.checkOut)
    }

    @Test
    fun `the label tracks the state`() {
        assertEquals("Add dates", DateSelection().label())
        assertTrue(DateSelection().tap(d(14)).label().contains("select checkout"))
        assertTrue(DateSelection().tap(d(14)).tap(d(17)).label().contains("3 nights"))
    }

    // --- Cell states -------------------------------------------------------

    @Test
    fun `a past date is never selectable`() {
        assertEquals(
            DayState.UNAVAILABLE,
            dayState(LocalDate.of(2026, 2, 28), DateSelection(), emptySet(), anyDay, today),
        )
    }

    @Test
    fun `a booked night cannot be a check-in`() {
        val booked = setOf("2026-03-15")
        assertEquals(DayState.BOOKED, dayState(d(15), DateSelection(), booked, anyDay, today))
        assertTrue(!dayState(d(15), DateSelection(), booked, anyDay, today).isTappable())
    }

    @Test
    fun `a booked night CAN be a check-out`() {
        // Someone arrives the 15th; a stay ending that morning is fine.
        val booked = setOf("2026-03-15")
        val choosing = DateSelection(checkIn = d(12))
        assertEquals(
            DayState.SELECTABLE,
            dayState(d(15), choosing, booked, anyDay, today),
            "the check-out night is not occupied by this stay",
        )
    }

    @Test
    fun `nothing past an occupied night is reachable`() {
        val booked = setOf("2026-03-15")
        val choosing = DateSelection(checkIn = d(12))
        assertEquals(
            DayState.UNAVAILABLE,
            dayState(d(18), choosing, booked, anyDay, today),
            "you cannot stay through a night someone else has",
        )
    }

    @Test
    fun `a minimum-stay rule greys out the too-short checkouts`() {
        val threeNight = anyDay.copy(minNights = 3)
        val choosing = DateSelection(checkIn = d(14))

        assertEquals(DayState.BLOCKED_BY_RULE, dayState(d(15), choosing, emptySet(), threeNight, today))
        assertEquals(DayState.BLOCKED_BY_RULE, dayState(d(16), choosing, emptySet(), threeNight, today))
        assertEquals(DayState.SELECTABLE, dayState(d(17), choosing, emptySet(), threeNight, today))
    }

    @Test
    fun `a Saturday-only listing refuses other arrival days`() {
        // 2026-03-14 is a Saturday. DayOfWeek is Mon=1..Sun=7, so Saturday is 6.
        val saturdayOnly = anyDay.copy(checkInDays = listOf(6))

        assertEquals(DayState.SELECTABLE, dayState(d(14), DateSelection(), emptySet(), saturdayOnly, today))
        assertEquals(DayState.BLOCKED_BY_RULE, dayState(d(17), DateSelection(), emptySet(), saturdayOnly, today))
    }

    @Test
    fun `the booking window and advance notice both bound the grid`() {
        val rule = anyDay.copy(advanceNoticeDays = 3, bookingWindowDays = 30)

        assertEquals(DayState.UNAVAILABLE, dayState(d(2), DateSelection(), emptySet(), rule, today))
        assertEquals(DayState.SELECTABLE, dayState(d(10), DateSelection(), emptySet(), rule, today))
        assertEquals(
            DayState.UNAVAILABLE,
            dayState(LocalDate.of(2026, 5, 1), DateSelection(), emptySet(), rule, today),
        )
    }

    @Test
    fun `the selected range renders as start, middle and end`() {
        val s = DateSelection(checkIn = d(14), checkOut = d(17))
        assertEquals(DayState.START, dayState(d(14), s, emptySet(), anyDay, today))
        assertEquals(DayState.IN_RANGE, dayState(d(15), s, emptySet(), anyDay, today))
        assertEquals(DayState.IN_RANGE, dayState(d(16), s, emptySet(), anyDay, today))
        assertEquals(DayState.END, dayState(d(17), s, emptySet(), anyDay, today))
    }

    @Test
    fun `with no rules the grid still works`() {
        // A listing whose stay rules have not loaded yet must not go blank.
        assertEquals(DayState.SELECTABLE, dayState(d(14), DateSelection(), emptySet(), null, today))
    }

    // --- Whole-range validation -------------------------------------------

    @Test
    fun `a valid range has nothing to say`() {
        assertNull(validateSelection(DateSelection(d(14), d(17)), emptySet(), anyDay, today))
    }

    @Test
    fun `an incomplete range is not yet an error`() {
        // Nagging before the user has finished choosing is worse than useless.
        assertNull(validateSelection(DateSelection(d(14)), emptySet(), anyDay, today))
        assertNull(validateSelection(DateSelection(), emptySet(), anyDay, today))
    }

    @Test
    fun `a too-short stay names the minimum`() {
        val message = validateSelection(DateSelection(d(14), d(15)), emptySet(), anyDay.copy(minNights = 3), today)
        assertNotNull(message)
        assertTrue(message.contains("3-night minimum"), message)
    }

    @Test
    fun `an occupied night is named, not just counted`() {
        val message = validateSelection(DateSelection(d(14), d(17)), setOf("2026-03-15"), anyDay, today)
        assertNotNull(message)
        assertTrue(message.contains("Mar 15"), message)
    }

    @Test
    fun `several occupied nights are summarised rather than listed`() {
        val message = validateSelection(
            DateSelection(d(14), d(17)),
            setOf("2026-03-15", "2026-03-16"),
            anyDay,
            today,
        )
        assertNotNull(message)
        assertTrue(message.contains("2 of those nights"), message)
    }

    @Test
    fun `a stay longer than the maximum is refused`() {
        val message = validateSelection(
            DateSelection(d(1), LocalDate.of(2026, 4, 20)),
            emptySet(),
            anyDay.copy(maxNights = 14),
            today,
        )
        assertNotNull(message)
        assertTrue(message.contains("14 nights"), message)
    }
}
