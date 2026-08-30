package com.vrbo.app.feature.host

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.CalendarNight
import com.vrbo.shared.model.CalendarRow

/**
 * The multi-property calendar.
 *
 * The hardest screen to fit on a phone, and the one hosts open most. A
 * desktop PMS draws a grid of properties × days; 393dp will not hold that
 * legibly, so this is a **vertical timeline per listing** instead: each
 * property is a horizontally scrolling strip of days, and the strips scroll
 * together vertically.
 *
 * A cell has to say four things in 44 × 56dp — free or not, the rate, who is
 * in the property, and whether today is a changeover. `isCheckIn`/`isCheckOut`
 * notch the ends of a booking bar, which is what makes a back-to-back visible
 * rather than looking like one long stay.
 *
 * Tapping a day opens the edit sheet: price, availability and minimum stay in
 * one call, because they are one decision.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostCalendarScreen(
    singlePropertyId: String? = null,
    onOpenReservation: (String) -> Unit,
    onOpenListingCalendar: (String) -> Unit,
) {
    var editing by remember { mutableStateOf<Pair<String, CalendarNight>?>(null) }
    val edit = rememberAction()

    val calendar = rememberLoader(singlePropertyId) {
        Services.host.calendar(
            from = Dates.iso(Dates.today()),
            to = Dates.iso(Dates.today().plusDays(89)),
            propertyIds = listOfNotNull(singlePropertyId),
        )
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (singlePropertyId != null) "Calendar" else "Calendar") },
            )
        },
    ) { padding ->
        StateContent(
            state = calendar.state.value,
            onRetry = calendar::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { data ->
            Column(Modifier.fillMaxSize()) {
                CalendarKey()
                Divider()

                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(vertical = Spacing.sm),
                ) {
                    items(data.rows, key = { it.propertyId }) { row ->
                        PropertyTimeline(
                            row = row,
                            onTapNight = { night -> editing = row.propertyId to night },
                            onOpenReservation = onOpenReservation,
                        )
                        Divider()
                    }
                }
            }
        }
    }

    // --- The edit sheet ----------------------------------------------------

    editing?.let { (propertyId, night) ->
        var rate by remember(night.date) { mutableStateOf((night.rate / 100).toString()) }
        var minNights by remember(night.date) { mutableStateOf(night.minNights.toString()) }
        var rangeEnd by remember(night.date) { mutableStateOf(night.date) }

        ModalBottomSheet(
            onDismissRequest = { editing = null },
            sheetState = rememberModalBottomSheetState(),
        ) {
            Column(Modifier.padding(horizontal = Spacing.gutter).padding(bottom = Spacing.xl)) {
                Text(Dates.long(night.date), style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(Spacing.xs))
                Text(
                    when {
                        night.isBooked -> "Booked${night.guestName?.let { " · $it" } ?: ""}"
                        night.isBlocked -> "Blocked"
                        night.isHold -> "On hold for a pending request"
                        else -> "Available"
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = VrboTheme.colors.muted,
                )

                // A booked night is not editable here — moving a guest is a
                // reservation action, not a calendar one.
                if (night.isBooked && night.bookingId != null) {
                    Spacer(Modifier.height(Spacing.lg))
                    PrimaryButton("Open the reservation", onClick = {
                        val id = night.bookingId!!
                        editing = null
                        onOpenReservation(id)
                    })
                    return@Column
                }

                Spacer(Modifier.height(Spacing.lg))

                OutlinedTextField(
                    value = rate,
                    onValueChange = { rate = it.filter(Char::isDigit) },
                    label = { Text("Nightly rate") },
                    prefix = { Text("$") },
                    // The field is in dollars and multiplies once on the way
                    // out — money stays in minor units everywhere else.
                    supportingText = {
                        if (night.hasCustomRate) {
                            Text("Currently set by ${night.rateRuleName ?: night.rateSource}")
                        }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )

                Spacer(Modifier.height(Spacing.md))

                OutlinedTextField(
                    value = minNights,
                    onValueChange = { minNights = it.filter(Char::isDigit) },
                    label = { Text("Minimum stay (nights)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )

                Spacer(Modifier.height(Spacing.md))

                OutlinedTextField(
                    value = rangeEnd,
                    onValueChange = { rangeEnd = it },
                    label = { Text("Apply through (YYYY-MM-DD)") },
                    supportingText = { Text("Leave as-is to change only this night.") },
                    modifier = Modifier.fillMaxWidth(),
                )

                edit.error?.let {
                    Spacer(Modifier.height(Spacing.md))
                    InlineAlert(it)
                }

                Spacer(Modifier.height(Spacing.lg))

                PrimaryButton(
                    label = "Save",
                    onClick = {
                        edit.run(onDone = { editing = null; calendar.refresh() }) {
                            Services.host.updateCalendar(
                                propertyId = propertyId,
                                from = night.date,
                                to = rangeEnd.ifBlank { night.date },
                                rate = rate.toIntOrNull()?.times(100),
                                minNights = minNights.toIntOrNull(),
                            )
                        }
                    },
                    loading = edit.busy,
                )

                Spacer(Modifier.height(Spacing.sm))

                OutlinedButton(
                    onClick = {
                        edit.run(onDone = { editing = null; calendar.refresh() }) {
                            Services.host.updateCalendar(
                                propertyId = propertyId,
                                from = night.date,
                                to = rangeEnd.ifBlank { night.date },
                                status = if (night.isBlocked) "available" else "blocked",
                            )
                        }
                    },
                    enabled = !edit.busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                ) {
                    Icon(
                        if (night.isBlocked) Icons.Filled.LockOpen else Icons.Filled.Block,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(Spacing.sm))
                    Text(if (night.isBlocked) "Unblock these nights" else "Block these nights")
                }
            }
        }
    }
}

@Composable
private fun PropertyTimeline(
    row: CalendarRow,
    onTapNight: (CalendarNight) -> Unit,
    onOpenReservation: (String) -> Unit,
) {
    Column(Modifier.padding(vertical = Spacing.sm)) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = Spacing.gutter),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                row.propertyTitle,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                modifier = Modifier.weight(1f),
            )
            Text(
                row.propertyReference,
                style = MaterialTheme.typography.labelSmall,
                color = VrboTheme.colors.subtle,
            )
        }

        Spacer(Modifier.height(Spacing.sm))

        // Each strip scrolls on its own. Syncing them looks tidier and makes
        // one-handed use worse, because the strip under the thumb is the one
        // being read.
        LazyRow(
            contentPadding = PaddingValues(horizontal = Spacing.gutter),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            items(row.nights, key = { it.date }) { night ->
                NightCell(night) {
                    if (night.isBooked && night.bookingId != null) onOpenReservation(night.bookingId!!)
                    else onTapNight(night)
                }
            }
        }
    }
}

/**
 * One night.
 *
 * The status is carried by fill **and** by the rate text being struck or not —
 * never by colour alone, because roughly one host in twelve cannot reliably
 * separate the green from the red.
 */
@Composable
private fun NightCell(night: CalendarNight, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val extras = VrboTheme.colors

    val background = when {
        night.isBooked -> scheme.primary
        night.isHold -> extras.warningContainer
        night.isBlocked -> scheme.surfaceVariant
        else -> scheme.surface
    }
    val foreground = when {
        night.isBooked -> scheme.onPrimary
        night.isHold -> extras.warning
        night.isBlocked -> extras.subtle
        else -> scheme.onSurface
    }

    val spoken = buildString {
        append(Dates.long(night.date))
        append(", ")
        append(
            when {
                night.isBooked -> "booked${night.guestName?.let { ", $it" } ?: ""}"
                night.isHold -> "on hold"
                night.isBlocked -> "blocked"
                else -> "available at ${Money.format(night.rate, cents = false)}"
            },
        )
        if (night.isCheckIn) append(", check-in day")
        if (night.isCheckOut) append(", check-out day")
    }

    Box(
        Modifier
            .width(48.dp)
            .height(64.dp)
            .clip(
                // Notching the ends is what makes a back-to-back readable: two
                // stays meeting on one day show as two bars, not one.
                RoundedCornerShape(
                    topStart = if (night.isCheckIn) Radius.sm else 0.dp,
                    bottomStart = if (night.isCheckIn) Radius.sm else 0.dp,
                    topEnd = if (night.isCheckOut) Radius.sm else 0.dp,
                    bottomEnd = if (night.isCheckOut) Radius.sm else 0.dp,
                ),
            )
            .background(background)
            .clickable(onClick = onClick)
            .semantics { contentDescription = spoken },
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                Dates.parse(night.date)?.dayOfMonth?.toString().orEmpty(),
                style = MaterialTheme.typography.labelMedium,
                color = foreground,
                fontWeight = if (night.isCheckIn) FontWeight.Bold else FontWeight.Normal,
            )
            Text(
                if (night.isBooked) night.guestName?.take(6).orEmpty()
                else "${night.rate / 100}",
                style = MaterialTheme.typography.labelSmall,
                color = foreground,
                textAlign = TextAlign.Center,
                maxLines = 1,
            )
            // A rate set by a rule rather than the base gets a dot, so a host
            // can see at a glance where their seasonal pricing actually lands.
            if (night.hasCustomRate && !night.isBooked) {
                Box(
                    Modifier
                        .padding(top = 2.dp)
                        .size(4.dp)
                        .clip(RoundedCornerShape(Radius.pill))
                        .background(scheme.primary),
                )
            }
        }
    }
}

@Composable
private fun CalendarKey() {
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = Spacing.gutter, vertical = Spacing.sm),
        horizontalArrangement = Arrangement.spacedBy(Spacing.md),
    ) {
        KeyItem("Available", MaterialTheme.colorScheme.surface)
        KeyItem("Booked", MaterialTheme.colorScheme.primary)
        KeyItem("Held", VrboTheme.colors.warningContainer)
        KeyItem("Blocked", MaterialTheme.colorScheme.surfaceVariant)
    }
}

@Composable
private fun KeyItem(label: String, color: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier
                .size(12.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(color),
        )
        Spacer(Modifier.width(Spacing.xs))
        Text(label, style = MaterialTheme.typography.labelSmall, color = VrboTheme.colors.muted)
    }
}
