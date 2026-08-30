package com.vrbo.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.model.StayRule
import com.vrbo.shared.state.DateSelection
import com.vrbo.shared.state.DayState
import com.vrbo.shared.state.dayState
import com.vrbo.shared.state.isTappable
import java.time.LocalDate
import java.time.YearMonth

/**
 * The stay calendar.
 *
 * Scrolls vertically through months rather than paging one at a time. A stay
 * that crosses a month boundary — which is most of them, once you include a
 * long weekend at the end of March — is a single continuous gesture rather than
 * "select the 30th, page forward, select the 2nd, hope it took".
 *
 * Every cell's state is decided by [dayState] in the shared module before a
 * finger touches it, so a minimum-stay or arrival-day rule greys the day out
 * with a strikethrough instead of producing an error afterwards. All the logic
 * is tested there; this file only draws.
 */
@Composable
fun StayCalendar(
    selection: DateSelection,
    onSelect: (DateSelection) -> Unit,
    modifier: Modifier = Modifier,
    unavailable: Set<String> = emptySet(),
    rule: StayRule? = null,
    monthsAhead: Int = 14,
    today: LocalDate = Dates.today(),
) {
    val months = remember(today, monthsAhead) {
        val start = YearMonth.from(today)
        (0 until monthsAhead).map { start.plusMonths(it.toLong()) }
    }

    LazyColumn(modifier.fillMaxWidth()) {
        stickyWeekdayHeader()

        items(months, key = { it.toString() }) { month ->
            MonthGrid(
                month = month,
                selection = selection,
                unavailable = unavailable,
                rule = rule,
                today = today,
                onTap = { date -> onSelect(selection.tap(date)) },
            )
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.stickyWeekdayHeader() {
    item(key = "weekdays") {
        Row(
            Modifier
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.background)
                .padding(horizontal = Spacing.sm, vertical = Spacing.sm),
        ) {
            // Not read aloud: the day labels are already in each cell's own
            // description, and seven single letters is noise to a screen reader.
            Dates.weekdayInitials.forEach { initial ->
                Text(
                    initial,
                    modifier = Modifier
                        .weight(1f)
                        .decorative(),
                    textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.labelSmall,
                    color = VrboTheme.colors.subtle,
                )
            }
        }
    }
}

@Composable
private fun MonthGrid(
    month: YearMonth,
    selection: DateSelection,
    unavailable: Set<String>,
    rule: StayRule?,
    today: LocalDate,
    onTap: (LocalDate) -> Unit,
) {
    val cells = remember(month) { Dates.monthGrid(month) }

    Column(Modifier.padding(bottom = Spacing.lg)) {
        Text(
            Dates.monthLabel(month),
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.padding(horizontal = Spacing.gutter, vertical = Spacing.sm),
        )

        // Chunked into weeks rather than a LazyVerticalGrid: a grid nested in a
        // scrolling column has to be given a fixed height, and a month is at
        // most six rows.
        cells.chunked(7).forEach { week ->
            Row(Modifier.fillMaxWidth().padding(horizontal = Spacing.sm)) {
                week.forEach { date ->
                    if (date == null) {
                        Box(Modifier.weight(1f).aspectRatio(1f))
                    } else {
                        DayCell(
                            date = date,
                            state = dayState(date, selection, unavailable, rule, today),
                            onTap = onTap,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                // Pad a short final week so the columns stay aligned.
                repeat(7 - week.size) { Box(Modifier.weight(1f).aspectRatio(1f)) }
            }
        }
    }
}

/**
 * One day.
 *
 * The range highlight is drawn as a square band behind circular endpoints,
 * which is what makes a selected span read as continuous rather than as a row
 * of separate pills.
 */
@Composable
private fun DayCell(
    date: LocalDate,
    state: DayState,
    onTap: (LocalDate) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val extras = VrboTheme.colors
    val tappable = state.isTappable()

    val bandColor = when (state) {
        DayState.IN_RANGE, DayState.START, DayState.END -> scheme.primaryContainer
        else -> Color.Transparent
    }

    val spoken = buildString {
        append(Dates.long(Dates.iso(date)))
        when (state) {
            DayState.START -> append(", selected as check-in")
            DayState.END -> append(", selected as check-out")
            DayState.IN_RANGE -> append(", in your selected stay")
            DayState.BOOKED -> append(", not available")
            DayState.UNAVAILABLE -> append(", not available")
            DayState.BLOCKED_BY_RULE -> append(", does not meet this place's stay rules")
            DayState.SELECTABLE -> {}
        }
    }

    Box(
        modifier
            .aspectRatio(1f)
            .then(
                // The band is clipped only at the ends of the range, so the
                // middle days butt against each other with no gap.
                when (state) {
                    DayState.START -> Modifier.clip(RoundedCornerShape(topStart = Radius.pill, bottomStart = Radius.pill))
                    DayState.END -> Modifier.clip(RoundedCornerShape(topEnd = Radius.pill, bottomEnd = Radius.pill))
                    else -> Modifier
                },
            )
            .background(bandColor)
            .semantics {
                contentDescription = spoken
                selected = state == DayState.START || state == DayState.END || state == DayState.IN_RANGE
                if (!tappable) disabled()
            }
            .then(if (tappable) Modifier.clickable { onTap(date) } else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        val isEndpoint = state == DayState.START || state == DayState.END

        Box(
            Modifier
                .fillMaxWidth(0.82f)
                .aspectRatio(1f)
                .clip(CircleShape)
                .background(if (isEndpoint) scheme.primary else Color.Transparent),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                date.dayOfMonth.toString(),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (isEndpoint) FontWeight.Bold else FontWeight.Normal,
                color = when (state) {
                    DayState.START, DayState.END -> scheme.onPrimary
                    DayState.IN_RANGE -> scheme.onPrimaryContainer
                    DayState.SELECTABLE -> scheme.onSurface
                    // Struck through rather than merely faded: "unavailable"
                    // and "dim because it's far away" must not look alike.
                    else -> extras.subtle
                },
                textDecoration = if (state == DayState.BOOKED || state == DayState.BLOCKED_BY_RULE) {
                    TextDecoration.LineThrough
                } else {
                    TextDecoration.None
                },
            )
        }
    }
}

/**
 * The summary strip above the calendar: which end is being chosen, and the
 * nights so far. Tapping either half jumps back to editing it.
 */
@Composable
fun DateSummaryStrip(
    selection: DateSelection,
    onClear: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Spacing.gutter, vertical = Spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                if (selection.isComplete) "Your dates" else "Select dates",
                style = MaterialTheme.typography.labelSmall,
                color = VrboTheme.colors.subtle,
            )
            Text(selection.label(), style = MaterialTheme.typography.titleMedium)
        }
        if (!selection.isEmpty) {
            Text(
                "Clear",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier
                    .clip(RoundedCornerShape(Radius.sm))
                    .clickable(onClick = onClear)
                    .padding(horizontal = Spacing.md, vertical = Spacing.md),
            )
        }
    }
}

/** The legend under the calendar, so a struck-through day is explained once. */
@Composable
fun CalendarLegend(modifier: Modifier = Modifier) {
    Row(
        modifier.padding(horizontal = Spacing.gutter, vertical = Spacing.sm),
        horizontalArrangement = Arrangement.spacedBy(Spacing.lg),
    ) {
        LegendItem("Available", MaterialTheme.colorScheme.onSurface, struck = false)
        LegendItem("Booked", VrboTheme.colors.subtle, struck = true)
    }
}

@Composable
private fun LegendItem(label: String, color: Color, struck: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
        Text(
            "15",
            style = MaterialTheme.typography.bodySmall,
            color = color,
            textDecoration = if (struck) TextDecoration.LineThrough else TextDecoration.None,
        )
        Text(label, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
    }
    Spacer(Modifier.height(0.dp))
}
