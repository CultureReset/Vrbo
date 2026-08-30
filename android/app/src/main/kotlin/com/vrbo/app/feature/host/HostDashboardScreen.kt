package com.vrbo.app.feature.host

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.SectionHeader
import com.vrbo.app.ui.components.StatTile
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StatusChip
import com.vrbo.app.ui.components.VrboCard
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.app.ui.theme.toneColor
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.HostReservation
import com.vrbo.shared.model.MonthlyRevenue

/**
 * The host home screen: **Today**.
 *
 * A host opens this between other things — in a car park, mid-conversation.
 * So it answers "is anything wrong, and what do I do next" in the first
 * screenful, and puts the analytics below the fold.
 *
 * Requests waiting on a decision come first, because a request left unanswered
 * for 24 hours expires and the booking is lost. They are actionable **inline**:
 * accepting a request should not require opening a detail screen.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostDashboardScreen(
    onOpenReservation: (String) -> Unit,
    onOpenCalendar: () -> Unit,
    onOpenReservations: () -> Unit,
    onOpenInbox: () -> Unit,
    onOpenHousekeeping: () -> Unit,
    onExitHostMode: () -> Unit,
) {
    val dashboard = rememberLoader { Services.host.dashboard() }
    val decide = rememberAction()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Today") },
                actions = {
                    TextButton(onClick = onExitHostMode) { Text("Traveling") }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = dashboard.state.value,
            onRetry = dashboard::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { data ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = Spacing.xxl),
                verticalArrangement = Arrangement.spacedBy(Spacing.lg),
            ) {
                // --- Onboarding, when a listing is not live yet ------------
                item("onboarding") {
                    data.onboarding?.takeIf { !it.canPublish }?.let { progress ->
                        VrboCard(Modifier.padding(horizontal = Spacing.gutter)) {
                            Column(Modifier.padding(Spacing.md)) {
                                Text("Finish your listing", style = MaterialTheme.typography.titleMedium)
                                Text(
                                    "${progress.completedCount} of ${progress.requiredCount} steps done",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = VrboTheme.colors.muted,
                                )
                                Spacer(Modifier.height(Spacing.sm))
                                LinearProgressIndicator(
                                    progress = { progress.percent / 100f },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }
                }

                // --- What needs a decision ---------------------------------
                if (data.requests.isNotEmpty()) {
                    item("requests-header") {
                        SectionHeader(
                            if (data.requests.size == 1) "1 request waiting"
                            else "${data.requests.size} requests waiting",
                        )
                    }
                    items(data.requests, key = { it.booking.id }) { request ->
                        RequestCard(
                            request = request,
                            busy = decide.busy,
                            onAccept = {
                                decide.run(onDone = { dashboard.refresh() }) {
                                    Services.host.confirm(request.booking.id)
                                }
                            },
                            onDecline = {
                                decide.run(onDone = { dashboard.refresh() }) {
                                    Services.host.decline(request.booking.id, "Not available")
                                }
                            },
                            onOpen = { onOpenReservation(request.booking.id) },
                        )
                    }
                }

                // --- Counts that turn into taps ---------------------------
                item("counts") {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = Spacing.gutter),
                        horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                    ) {
                        StatTile(
                            "Arriving",
                            data.arrivingSoon.toString(),
                            Modifier.weight(1f).clickable(onClick = onOpenReservations),
                            caption = "next 7 days",
                        )
                        StatTile(
                            "Unread",
                            data.unreadMessages.toString(),
                            Modifier.weight(1f).clickable(onClick = onOpenInbox),
                            tone = if (data.unreadMessages > 0) "warning" else null,
                        )
                        StatTile(
                            "Occupancy",
                            "${data.totals.occupancyPct.toInt()}%",
                            Modifier.weight(1f).clickable(onClick = onOpenCalendar),
                        )
                    }
                }

                // --- Nothing to do, said plainly ---------------------------
                item("allclear") {
                    if (data.allClear && data.arrivals.isEmpty()) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .padding(horizontal = Spacing.gutter),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Filled.CheckCircle,
                                contentDescription = null,
                                tint = VrboTheme.colors.success,
                            )
                            Spacer(Modifier.width(Spacing.sm))
                            Text(
                                "Nothing needs you right now.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = VrboTheme.colors.muted,
                            )
                        }
                    }
                }

                // --- Arrivals ---------------------------------------------
                if (data.arrivals.isNotEmpty()) {
                    item("arrivals-header") {
                        SectionHeader("Arriving soon", actionLabel = "All bookings", onAction = onOpenReservations)
                    }
                    items(data.arrivals, key = { it.booking.id }) { arrival ->
                        ArrivalRow(arrival) { onOpenReservation(arrival.booking.id) }
                    }
                }

                // --- Money -------------------------------------------------
                item("revenue") {
                    Divider()
                    Spacer(Modifier.height(Spacing.sm))
                    SectionHeader("Revenue")
                    Spacer(Modifier.height(Spacing.sm))

                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = Spacing.gutter),
                        horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                    ) {
                        StatTile(
                            "Gross",
                            Money.format(data.totals.revenue, cents = false),
                            Modifier.weight(1f),
                        )
                        StatTile(
                            "Your payout",
                            Money.format(data.totals.hostPayout, cents = false),
                            Modifier.weight(1f),
                        )
                    }

                    data.pacing?.let { pacing ->
                        Spacer(Modifier.height(Spacing.sm))
                        Row(
                            Modifier.padding(horizontal = Spacing.gutter),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                pacing.changeLabel,
                                style = MaterialTheme.typography.titleMedium,
                                color = if (pacing.isUp) VrboTheme.colors.success else VrboTheme.colors.danger,
                            )
                            Spacer(Modifier.width(Spacing.xs))
                            Text(
                                "vs this time last year",
                                style = MaterialTheme.typography.bodySmall,
                                color = VrboTheme.colors.muted,
                            )
                        }
                    }
                }

                item("chart") {
                    if (data.byMonth.isNotEmpty()) {
                        Spacer(Modifier.height(Spacing.md))
                        RevenueChart(data.byMonth, Modifier.padding(horizontal = Spacing.gutter))
                    }
                }

                // --- Per listing -------------------------------------------
                if (data.byProperty.isNotEmpty()) {
                    item("properties-header") {
                        Spacer(Modifier.height(Spacing.sm))
                        SectionHeader("By listing")
                    }
                    items(data.byProperty, key = { it.propertyId }) { row ->
                        Column(Modifier.padding(horizontal = Spacing.gutter, vertical = Spacing.sm)) {
                            Text(row.title, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                            Spacer(Modifier.height(Spacing.xs))
                            Row {
                                Text(
                                    "${row.occupancyPct.toInt()}% booked",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = VrboTheme.colors.muted,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    Money.format(row.revenue, cents = false),
                                    style = MaterialTheme.typography.bodySmall,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            Spacer(Modifier.height(Spacing.xs))
                            LinearProgressIndicator(
                                progress = { (row.occupancyPct / 100.0).toFloat().coerceIn(0f, 1f) },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(4.dp)
                                    .clip(RoundedCornerShape(Radius.pill)),
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * A booking request, decidable without leaving the screen.
 *
 * Accept is primary and Decline is a plain text button — not because declining
 * is discouraged, but because accepting is the overwhelmingly more common
 * action and the two must not be equally easy to hit by accident.
 */
@Composable
private fun RequestCard(
    request: HostReservation,
    busy: Boolean,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
    onOpen: () -> Unit,
) {
    val booking = request.booking

    VrboCard(Modifier.fillMaxWidth().padding(horizontal = Spacing.gutter)) {
        Column(Modifier.padding(Spacing.md)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).clickable(onClick = onOpen)) {
                    Text(request.guestName, style = MaterialTheme.typography.titleSmall)
                    Text(
                        request.property?.title.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = VrboTheme.colors.muted,
                        maxLines = 1,
                    )
                }
                StatusChip("Awaiting you", "warning")
            }

            Spacer(Modifier.height(Spacing.sm))
            Text("${booking.dateRange} · ${booking.guests.label}", style = MaterialTheme.typography.bodyMedium)
            Text(
                "${booking.formatTotal()} · you'd receive ${Money.format(booking.hostPayout, booking.currency, cents = false)}",
                style = MaterialTheme.typography.bodySmall,
                color = VrboTheme.colors.muted,
            )

            booking.guestMessage?.takeIf { it.isNotBlank() }?.let { message ->
                Spacer(Modifier.height(Spacing.sm))
                Text(
                    "“$message”",
                    style = MaterialTheme.typography.bodyMedium,
                    maxLines = 3,
                )
            }

            // A 24-hour clock is the actual reason this card is at the top.
            booking.expiresAt?.let {
                Spacer(Modifier.height(Spacing.xs))
                Text(
                    "Expires ${Dates.relative(it).lowercase()}",
                    style = MaterialTheme.typography.labelSmall,
                    color = VrboTheme.colors.warning,
                )
            }

            Spacer(Modifier.height(Spacing.md))

            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onDecline, enabled = !busy) {
                    Text("Decline", color = MaterialTheme.colorScheme.error)
                }
                Spacer(Modifier.weight(1f))
                PrimaryButton(
                    label = "Accept",
                    onClick = onAccept,
                    enabled = !busy,
                    modifier = Modifier.width(140.dp),
                )
            }
        }
    }
}

@Composable
private fun ArrivalRow(reservation: HostReservation, onClick: () -> Unit) {
    val booking = reservation.booking

    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = Spacing.gutter, vertical = Spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A date puck rather than a photo: on this screen the question is
        // "when", and a thumbnail of a house the host owns tells them nothing.
        Box(
            Modifier
                .size(44.dp)
                .clip(RoundedCornerShape(Radius.sm))
                .background(MaterialTheme.colorScheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                Dates.short(booking.checkIn),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
        }

        Spacer(Modifier.width(Spacing.md))

        Column(Modifier.weight(1f)) {
            Text(reservation.guestName, style = MaterialTheme.typography.titleSmall)
            Text(
                "${reservation.property?.title.orEmpty()} · ${booking.guests.label}",
                style = MaterialTheme.typography.bodySmall,
                color = VrboTheme.colors.muted,
                maxLines = 1,
            )
        }

        Text(
            booking.countdown(),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary,
        )
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
    }
}

/**
 * A revenue bar chart, drawn with boxes.
 *
 * A charting library for twelve bars is 400 KB and a theming problem. Heights
 * are relative to the largest month, so the shape is right even though there
 * is no axis — which is what a host reads it for.
 */
@Composable
fun RevenueChart(months: List<MonthlyRevenue>, modifier: Modifier = Modifier) {
    val max = months.maxOfOrNull { it.gross }?.takeIf { it > 0 } ?: return

    Column(modifier) {
        Row(
            Modifier
                .fillMaxWidth()
                .height(120.dp),
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
        ) {
            months.takeLast(12).forEach { month ->
                Column(
                    Modifier.weight(1f),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            // A month with revenue always shows at least a
                            // sliver, so "small" and "none" look different.
                            .height((96f * month.gross / max).dp.coerceAtLeast(2.dp))
                            .clip(RoundedCornerShape(topStart = Radius.sm, topEnd = Radius.sm))
                            .background(MaterialTheme.colorScheme.primary),
                    )
                }
            }
        }

        Spacer(Modifier.height(Spacing.xs))

        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
        ) {
            months.takeLast(12).forEach { month ->
                Text(
                    month.shortLabel,
                    style = MaterialTheme.typography.labelSmall,
                    color = VrboTheme.colors.subtle,
                    modifier = Modifier.weight(1f),
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}
