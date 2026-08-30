package com.vrbo.app.feature.trips

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.feature.auth.SignInPrompt
import com.vrbo.app.ui.components.DetailRow
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.EmptyPane
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StatusChip
import com.vrbo.app.ui.components.StickyBar
import com.vrbo.app.ui.components.VrboCard
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.BookingStatus
import com.vrbo.shared.model.ReviewSummary
import com.vrbo.shared.model.Trip
import com.vrbo.shared.model.Trips

/**
 * Trips.
 *
 * Upcoming first, and by a wide margin the most-opened tab once someone has
 * booked. The next stay gets a large card with a countdown because "what's
 * happening soon" is the only question anyone opens this tab to answer.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TripsScreen(
    onOpenTrip: (String) -> Unit,
    onSignIn: () -> Unit,
    onExplore: () -> Unit,
) {
    var tab by remember { mutableIntStateOf(0) }
    val trips = rememberLoader(
        emptyWhen = { t: Trips -> t.isEmpty },
        emptyTitle = "No trips yet",
        emptyBody = "When you book a place, it'll show up here.",
    ) { Services.bookings.trips() }

    if (Services.api.token == null) {
        SignInPrompt(
            "Your trips live here",
            "Sign in to see the places you've booked, your confirmation codes and your check-in details.",
            onSignIn,
        )
        return
    }

    Scaffold(
        topBar = {
            Column {
                TopAppBar(title = { Text("Trips") })
                PrimaryTabRow(selectedTabIndex = tab) {
                    listOf("Upcoming", "Past", "Cancelled").forEachIndexed { index, label ->
                        Tab(
                            selected = tab == index,
                            onClick = { tab = index },
                            text = { Text(label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        StateContent(
            state = trips.state.value,
            onRetry = trips::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            emptyAction = { OutlinedButton(onClick = onExplore) { Text("Start exploring") } },
        ) { all ->
            val list = when (tab) {
                0 -> all.upcoming
                1 -> all.past
                else -> all.cancelled
            }

            if (list.isEmpty()) {
                EmptyPane(
                    when (tab) {
                        0 -> "Nothing coming up"
                        1 -> "No past trips"
                        else -> "Nothing cancelled"
                    },
                    if (tab == 0) "Your next booking will appear here." else null,
                    action = if (tab == 0) ({ OutlinedButton(onClick = onExplore) { Text("Find a place") } }) else null,
                )
                return@StateContent
            }

            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.md),
            ) {
                items(list, key = { it.booking.id }) { trip ->
                    TripCard(
                        trip = trip,
                        // Only the very next stay gets the big treatment.
                        featured = tab == 0 && trip == list.first(),
                        onClick = { onOpenTrip(trip.booking.id) },
                    )
                }
            }
        }
    }
}

@Composable
private fun TripCard(trip: Trip, featured: Boolean, onClick: () -> Unit) {
    val booking = trip.booking

    VrboCard(Modifier.fillMaxWidth(), onClick = onClick) {
        Column {
            if (featured) {
                AsyncImage(
                    model = trip.property?.photo,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(16f / 9f)
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                )
            }

            Row(Modifier.padding(Spacing.md), verticalAlignment = Alignment.CenterVertically) {
                if (!featured) {
                    AsyncImage(
                        model = trip.property?.photo,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(64.dp)
                            .clip(RoundedCornerShape(Radius.sm))
                            .background(MaterialTheme.colorScheme.surfaceVariant),
                    )
                    Spacer(Modifier.width(Spacing.md))
                }

                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            trip.property?.location.orEmpty(),
                            style = MaterialTheme.typography.labelSmall,
                            color = VrboTheme.colors.subtle,
                            modifier = Modifier.weight(1f),
                        )
                        StatusChip(BookingStatus.label(booking.status), BookingStatus.tone(booking.status))
                    }

                    Spacer(Modifier.height(2.dp))
                    Text(
                        trip.property?.title.orEmpty(),
                        style = if (featured) MaterialTheme.typography.titleMedium
                        else MaterialTheme.typography.titleSmall,
                        maxLines = 2,
                    )
                    Text(
                        booking.dateRange,
                        style = MaterialTheme.typography.bodyMedium,
                        color = VrboTheme.colors.muted,
                    )

                    // The countdown is the point of the featured card.
                    if (featured && booking.isLive) {
                        Spacer(Modifier.height(Spacing.xs))
                        Text(
                            booking.countdown(),
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }
    }
}

/**
 * One reservation, in full.
 *
 * The confirmation code sits at the top because it is what a guest reads out
 * on the phone, and the address only appears once the booking is confirmed —
 * the server enforces that too, but showing a placeholder rather than nothing
 * explains *why* it is absent.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TripDetailScreen(
    bookingId: String,
    onBack: () -> Unit,
    onOpenListing: (String) -> Unit,
    onOpenThread: (String) -> Unit,
    onWriteReview: () -> Unit,
) {
    val detail = rememberLoader(bookingId) { Services.bookings.detail(bookingId) }
    var confirmCancel by remember { mutableStateOf(false) }
    val cancel = rememberAction()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Your trip") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = detail.state.value,
            onRetry = detail::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { data ->
            val booking = data.booking

            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = Spacing.xxl),
            ) {
                item("hero") {
                    Box {
                        AsyncImage(
                            model = data.property?.photo,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxWidth()
                                .aspectRatio(16f / 9f)
                                .background(MaterialTheme.colorScheme.surfaceVariant)
                                .clickable { data.property?.id?.let(onOpenListing) },
                        )
                    }

                    Column(Modifier.padding(Spacing.gutter)) {
                        StatusChip(BookingStatus.label(booking.status), BookingStatus.tone(booking.status))
                        Spacer(Modifier.height(Spacing.sm))
                        Text(data.property?.title.orEmpty(), style = MaterialTheme.typography.headlineMedium)
                        Text(
                            data.property?.location.orEmpty(),
                            style = MaterialTheme.typography.bodyMedium,
                            color = VrboTheme.colors.muted,
                        )
                        if (booking.isLive) {
                            Spacer(Modifier.height(Spacing.sm))
                            Text(
                                booking.countdown(),
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                    Divider()
                }

                item("code") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text(
                            "Confirmation code",
                            style = MaterialTheme.typography.labelSmall,
                            color = VrboTheme.colors.subtle,
                        )
                        Text(booking.reference, style = MaterialTheme.typography.headlineSmall)
                    }
                    Divider()
                }

                item("stay") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Your stay", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        DetailRow("Dates", booking.dateRange, caption = Dates.nightsLabel(booking.nights))
                        DetailRow("Guests", booking.guests.label)
                        data.houseRules?.let {
                            DetailRow("Check-in", "After ${it.checkInFrom}")
                            DetailRow("Check-out", "By ${it.checkOutBy}")
                        }
                        DetailRow(
                            "Address",
                            data.address ?: "Shared once the booking is confirmed",
                            valueColor = if (data.address == null) VrboTheme.colors.muted else null,
                        )
                    }
                    Divider()
                }

                item("payments") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Payment", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        DetailRow("Total", booking.formatTotal(), emphasis = true)
                        DetailRow("Paid", Money.format(data.payments.paid, booking.currency, cents = true))
                        if (data.payments.balance > 0) {
                            DetailRow(
                                "Still to pay",
                                Money.format(data.payments.balance, booking.currency, cents = true),
                                valueColor = VrboTheme.colors.warning,
                            )
                        }
                        if (data.payments.refunded > 0) {
                            DetailRow(
                                "Refunded",
                                Money.format(data.payments.refunded, booking.currency, cents = true),
                                valueColor = VrboTheme.colors.success,
                            )
                        }

                        Spacer(Modifier.height(Spacing.sm))
                        data.payments.payments.forEach { payment ->
                            DetailRow(
                                payment.kind.replace('_', ' ').replaceFirstChar { it.uppercase() },
                                Money.format(payment.amount, payment.currency, cents = true),
                                caption = listOfNotNull(
                                    payment.status.replaceFirstChar { it.uppercase() },
                                    payment.dueDate?.let { Dates.medium(it) },
                                    payment.instrumentLabel,
                                ).joinToString(" · "),
                            )
                        }
                    }
                    Divider()
                }

                item("host") {
                    data.host?.let { host ->
                        Column(Modifier.padding(Spacing.gutter)) {
                            Text("Your host", style = MaterialTheme.typography.headlineSmall)
                            Spacer(Modifier.height(Spacing.sm))
                            Text(host.displayName, style = MaterialTheme.typography.titleSmall)
                            host.supportPhone?.let {
                                Text(it, style = MaterialTheme.typography.bodyMedium, color = VrboTheme.colors.muted)
                            }
                        }
                        Divider()
                    }
                }

                item("actions") {
                    Column(Modifier.padding(Spacing.gutter), verticalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                        if (data.canReview) {
                            PrimaryButton("Write a review", onWriteReview)
                        }

                        OutlinedButton(
                            onClick = { data.property?.id?.let(onOpenListing) },
                            modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                        ) { Text("View the listing") }

                        if (data.canCancel) {
                            TextButton(
                                onClick = { confirmCancel = true },
                                modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                            ) {
                                Text("Cancel this trip", color = MaterialTheme.colorScheme.error)
                            }
                        }

                        cancel.error?.let { InlineAlert(it) }
                    }
                }
            }

            /**
             * The cancel dialog leads with the **refund**, not with a warning.
             *
             * The server computes it against the frozen quote and the tier that
             * applies today; putting that number in front of the decision is
             * the difference between a dialog and a support ticket.
             */
            if (confirmCancel) {
                AlertDialog(
                    onDismissRequest = { confirmCancel = false },
                    title = { Text("Cancel this trip?") },
                    text = {
                        Column {
                            data.refundPreview?.let { preview ->
                                Text(
                                    Money.format(preview.totalRefund, booking.currency, cents = true) +
                                        " would be refunded",
                                    style = MaterialTheme.typography.titleMedium,
                                )
                                Spacer(Modifier.height(Spacing.xs))
                                Text(preview.explanation, style = MaterialTheme.typography.bodyMedium)
                            } ?: Text("This can't be undone.")
                        }
                    },
                    confirmButton = {
                        TextButton(
                            onClick = {
                                cancel.run(onDone = { confirmCancel = false; detail.refresh() }) {
                                    Services.bookings.cancel(bookingId, null)
                                }
                            },
                            enabled = !cancel.busy,
                        ) {
                            Text("Cancel trip", color = MaterialTheme.colorScheme.error)
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { confirmCancel = false }) { Text("Keep it") }
                    },
                )
            }
        }
    }
}

/**
 * Writing a review.
 *
 * Overall stars first, then the six categories, then the words. Asking for
 * prose before a rating gets fewer reviews and worse ones; a tap is cheap and
 * the typing follows the commitment.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WriteReviewScreen(bookingId: String, onBack: () -> Unit, onSubmitted: () -> Unit) {
    var overall by remember { mutableIntStateOf(0) }
    var categories by remember { mutableStateOf(mapOf<String, Int>()) }
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    val submit = rememberAction()

    val categoryKeys = ReviewSummary.categoryOrder

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Write a review") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
        bottomBar = {
            StickyBar {
                Column {
                    submit.error?.let {
                        InlineAlert(it)
                        Spacer(Modifier.height(Spacing.sm))
                    }
                    PrimaryButton(
                        label = "Submit review",
                        onClick = {
                            submit.run(onDone = onSubmitted) {
                                Services.reviews.submit(bookingId, overall, categories, title.trim(), body.trim())
                            }
                        },
                        enabled = overall > 0 && body.trim().length >= 10,
                        loading = submit.busy,
                    )
                }
            }
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(Spacing.gutter),
        ) {
            Text("How was your stay?", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(Spacing.md))
            StarRow(overall) { overall = it }

            Spacer(Modifier.height(Spacing.xl))
            Text("Rate the details", style = MaterialTheme.typography.titleMedium)

            categoryKeys.forEach { key ->
                Column(Modifier.padding(vertical = Spacing.sm)) {
                    Text(
                        ReviewSummary.categoryLabel(key),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    StarRow(categories[key] ?: 0, small = true) {
                        categories = categories + (key to it)
                    }
                }
            }

            Spacer(Modifier.height(Spacing.xl))

            OutlinedTextField(
                value = title,
                onValueChange = { title = it },
                label = { Text("Sum it up (optional)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(Spacing.md))

            OutlinedTextField(
                value = body,
                onValueChange = { body = it },
                label = { Text("Tell other travelers about it") },
                supportingText = {
                    // The minimum is stated up front, not enforced on submit.
                    Text(
                        if (body.trim().length < 10) "At least 10 characters."
                        else "${body.trim().length} characters",
                    )
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 140.dp),
            )

            Spacer(Modifier.height(Spacing.xxl))
        }
    }
}

/** Five stars, each a 48dp target regardless of how large the glyph is. */
@Composable
private fun StarRow(value: Int, small: Boolean = false, onChange: (Int) -> Unit) {
    Row {
        (1..5).forEach { star ->
            IconButton(
                onClick = { onChange(star) },
                modifier = Modifier.size(Spacing.touchTarget),
            ) {
                Icon(
                    if (star <= value) Icons.Filled.Star else Icons.Filled.StarBorder,
                    contentDescription = "$star ${if (star == 1) "star" else "stars"}",
                    tint = if (star <= value) VrboTheme.colors.star else VrboTheme.colors.subtle,
                    modifier = Modifier.size(if (small) 22.dp else 32.dp),
                )
            }
        }
    }
}
