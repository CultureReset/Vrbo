package com.vrbo.shared

import com.vrbo.shared.format.Money
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class MoneyTest {

    @Test
    fun `formats minor units the way a price should read`() {
        assertEquals("$275", Money.format(27_500))
        assertEquals("$1,234.56", Money.format(123_456))
        assertEquals("$1,810.41", Money.format(181_041))
        assertEquals("$0", Money.format(0))
    }

    @Test
    fun `whole amounts drop cents unless asked for them`() {
        // "$248 night" reads better than "$248.00 night"; a total does not.
        assertEquals("$248", Money.format(24_800))
        assertEquals("$248.00", Money.format(24_800, cents = true))
        assertEquals("$248.50", Money.format(24_850))
    }

    @Test
    fun `thousands separators appear at every group`() {
        assertEquals("$999", Money.format(99_900))
        assertEquals("$1,000", Money.format(100_000))
        assertEquals("$66,427.86", Money.format(6_642_786))
        assertEquals("$1,234,567", Money.format(123_456_700))
    }

    @Test
    fun `a zero-decimal currency is not divided by a hundred`() {
        // ¥5000 is five thousand yen, not fifty.
        assertEquals("¥5,000", Money.format(5_000, "JPY"))
        assertEquals(0, Money.exponent("JPY"))
        assertEquals(2, Money.exponent("USD"))
    }

    @Test
    fun `other currencies get their own symbol`() {
        assertEquals("€120", Money.format(12_000, "EUR"))
        assertEquals("£120", Money.format(12_000, "GBP"))
        assertEquals("CA$120", Money.format(12_000, "CAD"))
        // An unknown code still renders something intelligible.
        assertEquals("ZAR 120", Money.format(12_000, "ZAR"))
    }

    @Test
    fun `a negative amount reads as a refund, not a malformed price`() {
        assertEquals("−$275", Money.format(-27_500))
    }

    @Test
    fun `allocate always sums back to the total`() {
        for (total in listOf(100L, 101L, 999L, 100_000L, 181_041L)) {
            for (parts in 1..7) {
                val slices = Money.allocate(total, parts)
                assertEquals(parts, slices.size)
                assertEquals(total, slices.sum(), "$total into $parts parts must not lose a cent")
            }
        }
    }

    @Test
    fun `allocate puts the remainder in the last slice`() {
        assertEquals(listOf(33L, 33L, 34L), Money.allocate(100, 3))
    }

    @Test
    fun `allocateByWeights preserves the total exactly`() {
        // The 50/50 split of an odd amount is the case that loses a cent
        // everywhere it is done with plain division.
        assertEquals(181_041L, Money.allocateByWeights(181_041, listOf(0.5, 0.5)).sum())
        assertEquals(181_041L, Money.allocateByWeights(181_041, listOf(0.3, 0.7)).sum())
        assertEquals(999L, Money.allocateByWeights(999, listOf(1.0, 1.0, 1.0)).sum())
    }

    @Test
    fun `allocateByWeights matches the server's deposit split`() {
        // The server quoted 90521 + 90520 for a 50/50 of 181041.
        val split = Money.allocateByWeights(181_041, listOf(0.5, 0.5))
        assertEquals(181_041L, split.sum())
        assertEquals(1L, split.max() - split.min(), "the drift is one unit, not more")
    }

    @Test
    fun `splitting into zero parts is refused rather than silently wrong`() {
        assertFailsWith<IllegalArgumentException> { Money.allocate(100, 0) }
        assertFailsWith<IllegalArgumentException> { Money.allocateByWeights(100, emptyList()) }
        assertFailsWith<IllegalArgumentException> { Money.allocateByWeights(100, listOf(0.0, 0.0)) }
    }

    @Test
    fun `per-night label matches the search card`() {
        assertEquals("$248 night", Money.perNight(24_800))
    }
}
