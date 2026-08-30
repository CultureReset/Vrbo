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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.ChipRail
import com.vrbo.app.ui.components.DetailRow
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.FilterPill
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StatusChip
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.json.get
import com.vrbo.shared.json.list
import com.vrbo.shared.json.str
import com.vrbo.shared.model.Booking
import com.vrbo.shared.model.BookingStatus
import com.vrbo.shared.model.HostReservation
import com.vrbo.shared.model.Payment
import com.vrbo.shared.repo.ReservationPage

/**
 * The reservations list.
 *
 * Filtered by status through a chip rail, and searchable by guest name or
 * reference — the two things a host actually has when someone rings up. The
 * filter is part of the loader key, so changing it re-runs the query by the
 * same path everything else does.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostReservationsScreen(onOpenReservation: (String) -> Unit) {
    var status by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var submitted by remember { mutableStateOf("") }

    val reservations = rememberLoader(
        status,
        submitted,
        emptyWhen = { page: ReservationPage -> page.items.isEmpty() },
        emptyTitle = "No reservations",
        emptyBody = "Nothing matches that filter.",
    ) {
        Services.host.reservations(
            status = listOfNotNull(status),
            search = submitted.ifBlank { null },
            pageSize = 40,
        )
    }

    Scaffold(
        topBar = {
            Column {
                TopAppBar(title = { Text("Bookings") })

                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Guest name or reference") },
                    singleLine = true,
                    leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                        imeAction = androidx.compose.ui.text.input.ImeAction.Search,
                    ),
                    keyboardActions = androidx.compose.foundation.text.KeyboardActions(
                        onSearch = { submitted = query.trim() },
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Spacing.gutter),
                )

                Spacer(Modifier.height(Spacing.sm))

                val options = listOf(
                    null to "All",
                    BookingStatus.PENDING to "Requests",
                    BookingStatus.CONFIRMED to "Confirmed",
                    BookingStatus.COMPLETED to "Completed",
                    BookingStatus.CANCELLED to "Cancelled",
                )
                ChipRail(options, key = { it.first ?: "all" }) { (value, label) ->
                    FilterPill(label, status == value, onClick = { status = value })
                }

                Spacer(Modifier.height(Spacing.sm))
                Divider()
            }
        },
    ) { padding ->
        StateContent(
            state = reservations.state.value,
            onRetry = reservations::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { page ->
            LazyColumn(Modifier.fillMaxSize()) {
                items(page.items, key = { it.booking.id }) { reservation ->
                    ReservationRow(reservation) { onOpenReservation(reservation.booking.id) }
                    Divider()
                }
            }
        }
    }
}

@Composable
private fun ReservationRow(reservation: HostReservation, onClick: () -> Unit) {
    val booking = reservation.booking

    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .clickable(onClick = onClick)
            .padding(Spacing.gutter),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(40.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                reservation.guestName.split(' ').mapNotNull { it.firstOrNull()?.uppercase() }
                    .take(2).joinToString(""),
                style = MaterialTheme.typography.labelMedium,
            )
        }

        Spacer(Modifier.width(Spacing.md))

        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    reservation.guestName,
                    style = MaterialTheme.typography.titleSmall,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                StatusChip(BookingStatus.label(booking.status), BookingStatus.tone(booking.status))
            }
            Text(
                "${booking.dateRange} · ${booking.reference}",
                style = MaterialTheme.typography.bodySmall,
                color = VrboTheme.colors.muted,
            )
            Text(
                reservation.property?.title.orEmpty(),
                style = MaterialTheme.typography.bodySmall,
                color = VrboTheme.colors.subtle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Text(booking.formatTotal(), style = MaterialTheme.typography.labelMedium)
    }
}

/**
 * One reservation, from the host's side.
 *
 * The host's version of this screen differs from the guest's in what it can
 * *do*: accept, decline, move the dates, charge an outstanding balance. Those
 * are laid out by consequence — the destructive ones are text buttons at the
 * bottom, not primary buttons at the top.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostReservationScreen(
    bookingId: String,
    onBack: () -> Unit,
    onOpenThread: (String) -> Unit,
) {
    val data = rememberLoader(bookingId) { Services.host.reservation(bookingId) }
    val action = rememberAction()
    var confirmCancel by remember { mutableStateOf(false) }
    var declining by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Reservation") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = data.state.value,
            onRetry = data::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { json ->
            val booking = Booking.from(json["booking"])
            val guest = json["guest"]
            val payments = json["payments"].list("payments") { Payment.from(it) }
            val conversationId = json.str("conversationId")

            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = Spacing.xxl),
            ) {
                item("header") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        StatusChip(BookingStatus.label(booking.status), BookingStatus.tone(booking.status))
                        Spacer(Modifier.height(Spacing.sm))
                        Text(booking.reference, style = MaterialTheme.typography.headlineSmall)
                        Text(
                            json["property"].str("title"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = VrboTheme.colors.muted,
                        )
                    }
                    Divider()
                }

                item("guest") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Guest", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        DetailRow(
                            "Name",
                            listOf(guest.str("firstName"), guest.str("lastName"))
                                .filter { it.isNotBlank() }.joinToString(" ")
                                .ifBlank { guest.str("name") },
                        )
                        DetailRow("Email", guest.str("email"))
                        DetailRow("Phone", guest.str("phone").ifBlank { "Not shared" })
                        DetailRow("Party", booking.guests.label)

                        if (conversationId.isNotBlank()) {
                            Spacer(Modifier.height(Spacing.sm))
                            OutlinedButton(
                                onClick = { onOpenThread(conversationId) },
                                modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                            ) { Text("Message this guest") }
                        }
                    }
                    Divider()
                }

                item("stay") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Stay", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        DetailRow("Dates", booking.dateRange, caption = Dates.nightsLabel(booking.nights))
                        DetailRow("Booked", Dates.medium(booking.createdAt))
                        DetailRow("Source", booking.source.replaceFirstChar { it.uppercase() })
                    }
                    Divider()
                }

                item("money") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Money", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        DetailRow("Guest pays", booking.formatTotal(), emphasis = true)
                        DetailRow(
                            "Platform commission",
                            "−" + Money.format(booking.commission, booking.currency, cents = true),
                            valueColor = VrboTheme.colors.muted,
                        )
                        DetailRow(
                            "You receive",
                            Money.format(booking.hostPayout, booking.currency, cents = true),
                            emphasis = true,
                            valueColor = VrboTheme.colors.success,
                        )

                        if (booking.outstanding > 0) {
                            Spacer(Modifier.height(Spacing.sm))
                            InlineAlert(
                                "${Money.format(booking.outstanding, booking.currency, cents = true)} is still outstanding.",
                                tone = "warning",
                                action = {
                                    TextButton(
                                        onClick = {
                                            action.run(onDone = { data.refresh() }) {
                                                Services.host.charge(bookingId)
                                            }
                                        },
                                        enabled = !action.busy,
                                    ) { Text("Charge now") }
                                },
                            )
                        }

                        Spacer(Modifier.height(Spacing.sm))
                        payments.forEach { payment ->
                            DetailRow(
                                payment.kind.replace('_', ' ').replaceFirstChar { it.uppercase() },
                                Money.format(payment.amount, payment.currency, cents = true),
                                caption = listOfNotNull(
                                    payment.status.replaceFirstChar { it.uppercase() },
                                    payment.dueDate?.let { Dates.medium(it) },
                                ).joinToString(" · "),
                            )
                        }
                    }
                    Divider()
                }

                item("actions") {
                    Column(
                        Modifier.padding(Spacing.gutter),
                        verticalArrangement = Arrangement.spacedBy(Spacing.sm),
                    ) {
                        action.error?.let { InlineAlert(it) }

                        if (booking.isPending) {
                            PrimaryButton(
                                label = "Accept this request",
                                onClick = {
                                    action.run(onDone = { data.refresh() }) {
                                        Services.host.confirm(bookingId)
                                    }
                                },
                                loading = action.busy,
                            )
                            OutlinedButton(
                                onClick = { declining = true },
                                enabled = !action.busy,
                                modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                            ) { Text("Decline") }
                        }

                        if (booking.status == BookingStatus.CONFIRMED) {
                            TextButton(
                                onClick = { confirmCancel = true },
                                modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                            ) {
                                Text("Cancel this reservation", color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            }
        }
    }

    if (declining) {
        var reason by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { declining = false },
            title = { Text("Decline this request?") },
            text = {
                Column {
                    // The guest sees this, so it is required rather than
                    // optional — a bare decline is the worst version of a no.
                    Text("The guest will see your reason.")
                    Spacer(Modifier.height(Spacing.sm))
                    OutlinedTextField(
                        value = reason,
                        onValueChange = { reason = it },
                        label = { Text("Reason") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        action.run(onDone = { declining = false; data.refresh() }) {
                            Services.host.decline(bookingId, reason.trim().ifBlank { "Not available" })
                        }
                    },
                    enabled = !action.busy,
                ) { Text("Decline", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { declining = false }) { Text("Keep it") } },
        )
    }

    if (confirmCancel) {
        var reason by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { confirmCancel = false },
            title = { Text("Cancel this reservation?") },
            text = {
                Column {
                    // Host cancellations are penalised on every real platform.
                    // Saying so before the tap is fairer than after it.
                    Text("The guest is refunded per the policy, and host cancellations affect your standing.")
                    Spacer(Modifier.height(Spacing.sm))
                    OutlinedTextField(
                        value = reason,
                        onValueChange = { reason = it },
                        label = { Text("Reason") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        action.run(onDone = { confirmCancel = false; data.refresh() }) {
                            Services.host.cancelReservation(bookingId, reason.trim().ifBlank { "Host cancelled" })
                        }
                    },
                    enabled = !action.busy,
                ) { Text("Cancel it", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmCancel = false }) { Text("Keep it") } },
        )
    }
}
