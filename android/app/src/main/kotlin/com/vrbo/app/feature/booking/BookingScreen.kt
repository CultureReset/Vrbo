package com.vrbo.app.feature.booking

import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.CalendarLegend
import com.vrbo.app.ui.components.DateSummaryStrip
import com.vrbo.app.ui.components.DetailRow
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.LoadingPane
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.StayCalendar
import com.vrbo.app.ui.components.StickyBar
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.Guests
import com.vrbo.shared.state.BookingFlow
import com.vrbo.shared.state.BookingStep
import com.vrbo.shared.state.DateSelection
import com.vrbo.shared.state.validateSelection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Checkout.
 *
 * A **wizard**, not a long form. One decision per screen, Back always meaning
 * back a step, and a progress bar so the end is visible from the start. A
 * seven-field scroll on a phone loses people at the third field; four short
 * screens does not.
 *
 * [BookingFlow] in the shared module owns which step is current, what the
 * button says, and whether it is enabled — all of it tested there. This file
 * draws the step and calls the server.
 *
 * The two rules that matter:
 *
 *  - **The quote is re-fetched before payment, never recomputed.** The server
 *    owns pricing and re-prices from scratch on submit; a quote that went stale
 *    in someone's pocket cannot become a booking at yesterday's price.
 *  - **A double tap cannot double-book.** The submit action refuses a second
 *    call while the first is in flight, and the button shows why.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BookingScreen(
    propertyId: String,
    initialCheckIn: String?,
    initialCheckOut: String?,
    initialAdults: Int,
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onBooked: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()

    var flow by remember {
        mutableStateOf(
            BookingFlow(
                dates = DateSelection(Dates.parse(initialCheckIn), Dates.parse(initialCheckOut)),
                guests = Guests(adults = initialAdults),
                // Skip straight to review when the listing page already had
                // dates — re-asking for what was just chosen is insulting.
                step = if (initialCheckIn != null && initialCheckOut != null) BookingStep.REVIEW
                else BookingStep.DATES,
            ),
        )
    }
    var unavailable by remember { mutableStateOf(emptySet<String>()) }

    // The listing, once.
    LaunchedEffect(propertyId) {
        runCatching {
            withContext(Dispatchers.IO) { Services.listings.detail(propertyId) }
        }.onSuccess { detail ->
            flow = flow.copy(property = detail)
            runCatching {
                withContext(Dispatchers.IO) {
                    Services.listings.unavailableNights(
                        propertyId,
                        Dates.iso(Dates.today()),
                        Dates.iso(Dates.today().plusDays(400)),
                    )
                }
            }.onSuccess { unavailable = it }
        }.onFailure { flow = flow.copy(error = it.message) }
    }

    // Re-quote whenever the dates or the guests change. Keyed on both, so
    // there is exactly one path from "the inputs changed" to "the price is
    // right" and no way to show a total for a stay nobody selected.
    LaunchedEffect(flow.dates, flow.guests, flow.property?.id) {
        val (checkIn, checkOut) = flow.dates.toIso()
        if (checkIn == null || checkOut == null) {
            flow = flow.copy(quote = null)
            return@LaunchedEffect
        }

        flow = flow.copy(quoting = true, error = null)
        runCatching {
            withContext(Dispatchers.IO) {
                Services.listings.quote(propertyId, checkIn, checkOut, flow.guests)
            }
        }.onSuccess { flow = flow.copy(quote = it, quoting = false) }
            .onFailure { flow = flow.copy(quoting = false, error = it.message) }
    }

    fun advance() {
        if (flow.step == BookingStep.PAY) {
            if (flow.submitting) return
            flow = flow.copy(submitting = true, error = null)

            scope.launch {
                val (checkIn, checkOut) = flow.dates.toIso()
                runCatching {
                    withContext(Dispatchers.IO) {
                        Services.bookings.create(
                            propertyId = propertyId,
                            checkIn = checkIn!!,
                            checkOut = checkOut!!,
                            guests = flow.guests,
                            message = flow.message.ifBlank { null },
                            // Sent so the server can say "the price moved"
                            // explicitly rather than silently charging more.
                            expectedTotal = flow.quote?.total,
                        )
                    }
                }.onSuccess { booking ->
                    flow = flow.copy(
                        submitting = false,
                        step = BookingStep.CONFIRMED,
                        bookingId = booking.id,
                        bookingReference = booking.reference,
                    )
                }.onFailure { error ->
                    flow = flow.copy(
                        submitting = false,
                        error = (error as? com.vrbo.shared.net.ApiException)?.message
                            ?: "That didn't go through. Try again.",
                    )
                }
            }
        } else {
            flow = flow.next()
        }
    }

    Scaffold(
        topBar = {
            Column {
                TopAppBar(
                    title = { Text(flow.step.title, style = MaterialTheme.typography.titleMedium) },
                    navigationIcon = {
                        if (flow.step != BookingStep.CONFIRMED) {
                            IconButton(onClick = { flow.back()?.let { flow = it } ?: onBack() }) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                            }
                        }
                    },
                )
                if (flow.step != BookingStep.CONFIRMED) {
                    LinearProgressIndicator(
                        progress = { flow.step.progress },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        },
        bottomBar = {
            StickyBar {
                Column {
                    // Errors sit next to the button that caused them.
                    flow.error?.let {
                        InlineAlert(it)
                        Spacer(Modifier.height(Spacing.sm))
                    }

                    // The total, in the bar, from Review onward — so nobody
                    // taps Pay without the number in front of them.
                    if (flow.step == BookingStep.REVIEW || flow.step == BookingStep.PAY) {
                        flow.quote?.let { quote ->
                            Row(Modifier.fillMaxWidth().padding(bottom = Spacing.sm)) {
                                Text("Total", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    quote.formatTotal(),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                    }

                    PrimaryButton(
                        label = flow.primaryLabel,
                        onClick = {
                            if (flow.step == BookingStep.CONFIRMED) {
                                flow.bookingId?.let(onBooked)
                            } else {
                                advance()
                            }
                        },
                        enabled = flow.canAdvance && !flow.quoting,
                        loading = flow.submitting,
                    )
                }
            }
        },
    ) { padding ->
        Box(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding(),
        ) {
            when (flow.step) {
                BookingStep.DATES -> DatesStep(flow, unavailable) { flow = flow.copy(dates = it) }
                BookingStep.GUESTS -> GuestsStep(flow) { flow = flow.copy(guests = it) }
                BookingStep.REVIEW -> ReviewStep(flow) { flow = flow.copy(message = it) }
                BookingStep.PAY -> PayStep(flow)
                BookingStep.CONFIRMED -> ConfirmedStep(flow)
            }
        }
    }
}

// --- Step 1: dates ---------------------------------------------------------

@Composable
private fun DatesStep(flow: BookingFlow, unavailable: Set<String>, onChange: (DateSelection) -> Unit) {
    val problem = validateSelection(flow.dates, unavailable, flow.property?.stayRule)

    Column(Modifier.fillMaxSize()) {
        DateSummaryStrip(flow.dates, onClear = { onChange(flow.dates.clear()) })

        // The rule is stated before the tap, not after the submit.
        if (problem != null) {
            InlineAlert(problem, tone = "warning", Modifier.padding(horizontal = Spacing.gutter))
            Spacer(Modifier.height(Spacing.sm))
        }

        CalendarLegend()
        Divider()

        StayCalendar(
            selection = flow.dates,
            onSelect = onChange,
            unavailable = unavailable,
            rule = flow.property?.stayRule,
            modifier = Modifier.weight(1f),
        )
    }
}

// --- Step 2: guests --------------------------------------------------------

@Composable
private fun GuestsStep(flow: BookingFlow, onChange: (Guests) -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .padding(Spacing.gutter),
    ) {
        flow.property?.let {
            Text(
                "This place sleeps ${it.maxGuests}.",
                style = MaterialTheme.typography.bodyMedium,
                color = VrboTheme.colors.muted,
            )
            Spacer(Modifier.height(Spacing.lg))
        }

        Stepper("Adults", "Ages 13 or above", flow.guests.adults, min = 1) {
            onChange(flow.guests.copy(adults = it))
        }
        Stepper("Children", "Ages 2–12", flow.guests.children) {
            onChange(flow.guests.copy(children = it))
        }
        Stepper("Infants", "Under 2 — don't count toward the limit", flow.guests.infants) {
            onChange(flow.guests.copy(infants = it))
        }
        Stepper("Pets", "Where the place allows them", flow.guests.pets) {
            onChange(flow.guests.copy(pets = it))
        }

        Spacer(Modifier.height(Spacing.lg))

        // Both refusals are computed in the shared module and tested there.
        flow.guestError?.let { InlineAlert(it, tone = "warning") }
        flow.petError?.let {
            Spacer(Modifier.height(Spacing.sm))
            InlineAlert(it, tone = "warning")
        }
    }
}

@Composable
private fun Stepper(label: String, caption: String, value: Int, min: Int = 0, max: Int = 16, onChange: (Int) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = Spacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleSmall)
            Text(caption, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
        }
        IconButton(
            onClick = { onChange((value - 1).coerceAtLeast(min)) },
            enabled = value > min,
            modifier = Modifier.size(Spacing.touchTarget),
        ) {
            Text("−", style = MaterialTheme.typography.headlineSmall)
        }
        Text(
            value.toString(),
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.widthIn(min = 32.dp),
            textAlign = TextAlign.Center,
        )
        IconButton(
            onClick = { onChange((value + 1).coerceAtMost(max)) },
            enabled = value < max,
            modifier = Modifier.size(Spacing.touchTarget),
        ) {
            Text("+", style = MaterialTheme.typography.headlineSmall)
        }
    }
}

// --- Step 3: review --------------------------------------------------------

@Composable
private fun ReviewStep(flow: BookingFlow, onMessage: (String) -> Unit) {
    val property = flow.property ?: return LoadingPane()
    val quote = flow.quote

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(Spacing.gutter),
    ) {
        item("place") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                AsyncImage(
                    model = property.photos.firstOrNull()?.url,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(72.dp)
                        .clip(RoundedCornerShape(Radius.md))
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                )
                Spacer(Modifier.width(Spacing.md))
                Column(Modifier.weight(1f)) {
                    Text(property.title, style = MaterialTheme.typography.titleSmall, maxLines = 2)
                    Text(
                        property.location,
                        style = MaterialTheme.typography.bodySmall,
                        color = VrboTheme.colors.muted,
                    )
                }
            }
            Spacer(Modifier.height(Spacing.lg))
            Divider()
        }

        item("stay") {
            Spacer(Modifier.height(Spacing.md))
            DetailRow("Dates", flow.dates.label())
            DetailRow("Guests", flow.guests.label)
            property.houseRules?.let {
                DetailRow("Check-in", "After ${it.checkInFrom}")
                DetailRow("Check-out", "By ${it.checkOutBy}")
            }
            Spacer(Modifier.height(Spacing.md))
            Divider()
        }

        item("price-header") {
            Spacer(Modifier.height(Spacing.md))
            Text("Price details", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(Spacing.xs))
        }

        if (flow.quoting || quote == null) {
            item("quoting") {
                Box(Modifier.fillMaxWidth().height(140.dp)) { LoadingPane() }
            }
        } else {
            // Every line the server sent, in its order, with its own caption —
            // no re-derivation, no rounding, no "miscellaneous fees".
            items(quote.displayLines()) { line ->
                DetailRow(
                    label = line.label,
                    value = Money.format(line.amount, quote.currency, cents = true),
                    caption = line.detail,
                    valueColor = if (line.isDiscount) VrboTheme.colors.success else null,
                )
            }

            item("total") {
                Divider()
                DetailRow("Total", quote.formatTotal(), emphasis = true)
            }

            item("schedule") {
                if (quote.hasBalanceLater) {
                    Spacer(Modifier.height(Spacing.md))
                    Text("When you'll pay", style = MaterialTheme.typography.titleMedium)
                    quote.schedule.forEach { entry ->
                        DetailRow(
                            entry.label,
                            Money.format(entry.amount, quote.currency, cents = true),
                            caption = Dates.medium(entry.dueDate),
                        )
                    }
                }
                if (quote.securityDeposit > 0) {
                    Spacer(Modifier.height(Spacing.sm))
                    // Explicitly not a charge — a hold that reads as a charge
                    // generates a support ticket every single time.
                    InlineAlert(
                        "A ${Money.format(quote.securityDeposit, quote.currency, cents = false)} " +
                            "security deposit is held, not charged.",
                        tone = "info",
                    )
                }
            }
        }

        item("cancellation") {
            flow.quote?.cancellation?.let { policy ->
                Spacer(Modifier.height(Spacing.lg))
                Divider()
                Spacer(Modifier.height(Spacing.md))
                Text("Cancellation", style = MaterialTheme.typography.titleMedium)
                Text(
                    policy.description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = VrboTheme.colors.muted,
                )
            }
        }

        item("message") {
            Spacer(Modifier.height(Spacing.lg))
            OutlinedTextField(
                value = flow.message,
                onValueChange = onMessage,
                label = {
                    Text(
                        if (property.instantBook) "Message the host (optional)"
                        else "Tell the host about your trip",
                    )
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 100.dp),
            )
            Spacer(Modifier.height(Spacing.xxl))
        }
    }
}

// --- Step 4: pay -----------------------------------------------------------

/**
 * Confirm and pay.
 *
 * This build runs on the simulated payment processor by default, and says so
 * plainly. A demo that pretends to take a card is worse than one that admits it
 * does not: the honest banner is what makes the rest of the flow trustworthy.
 * With `STRIPE_SECRET_KEY` set the server reports `live: true` and this screen
 * is where the card sheet goes.
 */
@Composable
private fun PayStep(flow: BookingFlow) {
    val quote = flow.quote ?: return LoadingPane()
    val property = flow.property

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(Spacing.gutter),
    ) {
        item("summary") {
            Text(property?.title.orEmpty(), style = MaterialTheme.typography.titleMedium)
            Text(
                "${flow.dates.label()} · ${flow.guests.label}",
                style = MaterialTheme.typography.bodyMedium,
                color = VrboTheme.colors.muted,
            )
            Spacer(Modifier.height(Spacing.lg))
            Divider()
            Spacer(Modifier.height(Spacing.md))
        }

        item("due") {
            Text("Due today", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(Spacing.sm))
            Text(
                quote.formatDueNow(),
                style = MaterialTheme.typography.displayMedium,
            )
            if (quote.hasBalanceLater) {
                val balance = quote.schedule.drop(1).sumOf { it.amount }
                Text(
                    "${Money.format(balance, quote.currency, cents = true)} " +
                        "on ${Dates.medium(quote.schedule[1].dueDate)}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = VrboTheme.colors.muted,
                )
            }
            Spacer(Modifier.height(Spacing.lg))
        }

        item("provider") {
            InlineAlert(
                "This build uses the simulated payment processor — no card is charged.",
                tone = "info",
            )
            Spacer(Modifier.height(Spacing.lg))
        }

        item("terms") {
            if (property?.instantBook == false) {
                InlineAlert(
                    "The host has 24 hours to accept. Nothing is charged until they do.",
                    tone = "warning",
                )
            } else {
                Text(
                    "By confirming you agree to the house rules and the cancellation policy for this stay.",
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.muted,
                )
            }
            Spacer(Modifier.height(Spacing.xxl))
        }
    }
}

// --- Step 5: confirmed -----------------------------------------------------

@Composable
private fun ConfirmedStep(flow: BookingFlow) {
    val instant = flow.property?.instantBook != false

    Column(
        Modifier
            .fillMaxSize()
            .padding(Spacing.xl),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            Icons.Filled.CheckCircle,
            contentDescription = null,
            tint = VrboTheme.colors.success,
            modifier = Modifier.size(56.dp),
        )
        Spacer(Modifier.height(Spacing.lg))

        Text(
            if (instant) "You're booked" else "Request sent",
            style = MaterialTheme.typography.displayMedium,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(Spacing.sm))
        Text(
            if (instant) {
                "We've emailed your confirmation. The host has your details."
            } else {
                "The host has 24 hours to accept. We'll let you know either way."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = VrboTheme.colors.muted,
            textAlign = TextAlign.Center,
        )

        flow.bookingReference?.let { reference ->
            Spacer(Modifier.height(Spacing.xl))
            // The reference is the thing a guest quotes on the phone, so it is
            // large and selectable rather than buried in a detail row.
            Text("Confirmation code", style = MaterialTheme.typography.labelSmall, color = VrboTheme.colors.subtle)
            Text(reference, style = MaterialTheme.typography.headlineMedium)
        }

        Spacer(Modifier.height(Spacing.xl))
        Text(
            "${flow.property?.title.orEmpty()}\n${flow.dates.label()}",
            style = MaterialTheme.typography.bodyMedium,
            textAlign = TextAlign.Center,
        )
    }
}
