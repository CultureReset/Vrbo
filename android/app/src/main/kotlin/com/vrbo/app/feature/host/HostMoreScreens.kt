package com.vrbo.app.feature.host

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Business
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.QuestionAnswer
import androidx.compose.material.icons.outlined.Star
import androidx.compose.material.icons.outlined.Wallet
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.vrbo.app.data.Services
import com.vrbo.app.feature.listing.ReviewCard
import com.vrbo.app.ui.components.CountBadge
import com.vrbo.app.ui.components.DetailRow
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.SectionHeader
import com.vrbo.app.ui.components.StatTile
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StatusChip
import com.vrbo.app.ui.components.StickyBar
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.Review

/**
 * The host's fifth tab: everything that does not need a tab of its own.
 *
 * Listings, inbox, earnings, reviews and staff are all daily-ish rather than
 * hourly, so they live one tap down. The bar keeps its five slots for the
 * things a host opens between other tasks.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostMoreScreen(
    unread: Int,
    onOpenListings: () -> Unit,
    onOpenInbox: () -> Unit,
    onOpenEarnings: () -> Unit,
    onOpenReviews: () -> Unit,
    onOpenStaff: () -> Unit,
    onExitHostMode: () -> Unit,
) {
    Scaffold(topBar = { TopAppBar(title = { Text("More") }) }) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            MoreRow(Icons.Outlined.Business, "Listings", "Edit, publish, price", onOpenListings)
            MoreRow(Icons.Outlined.QuestionAnswer, "Guest messages", null, onOpenInbox, badge = unread)
            MoreRow(Icons.Outlined.Wallet, "Earnings & payouts", "What's coming and when", onOpenEarnings)
            MoreRow(Icons.Outlined.Star, "Reviews", "Read and respond", onOpenReviews)
            MoreRow(Icons.Outlined.CleaningServices, "Cleaners & staff", "Who cleans what", onOpenStaff)

            Divider()

            MoreRow(Icons.Outlined.Group, "Switch to traveling", "Browse and book as a guest", onExitHostMode)
        }
    }
}

@Composable
private fun MoreRow(
    icon: ImageVector,
    title: String,
    subtitle: String?,
    onClick: () -> Unit,
    badge: Int = 0,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = Spacing.gutter, vertical = Spacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, Modifier.size(24.dp))
        Spacer(Modifier.width(Spacing.md))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            if (subtitle != null) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
            }
        }
        if (badge > 0) {
            CountBadge(badge)
            Spacer(Modifier.width(Spacing.sm))
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
    }
}

/**
 * Earnings.
 *
 * The next payout leads, because "when do I get paid and how much" is the
 * question. History follows. Everything reconciles: gross − commission +
 * adjustments = net, shown as arithmetic rather than as a single figure to be
 * taken on trust.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostEarningsScreen(onBack: () -> Unit) {
    val earnings = rememberLoader { Services.host.earnings() }
    val runPayout = rememberAction()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Earnings") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = earnings.state.value,
            onRetry = earnings::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { data ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = Spacing.xxl),
                verticalArrangement = Arrangement.spacedBy(Spacing.md),
            ) {
                item("totals") {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = Spacing.gutter),
                        horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                    ) {
                        StatTile("Paid out", Money.format(data.paidToDate, cents = false), Modifier.weight(1f))
                        StatTile(
                            "Scheduled",
                            Money.format(data.scheduled, cents = false),
                            Modifier.weight(1f),
                            tone = "info",
                        )
                    }
                }

                item("next") {
                    data.preview?.let { preview ->
                        Column(Modifier.padding(horizontal = Spacing.gutter)) {
                            Spacer(Modifier.height(Spacing.sm))
                            Text("Next payout", style = MaterialTheme.typography.headlineSmall)
                            Spacer(Modifier.height(Spacing.xs))
                            Text(
                                "${preview.bookingCount} " +
                                    (if (preview.bookingCount == 1) "stay" else "stays") +
                                    " · ${Dates.range(preview.periodStart, preview.periodEnd)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = VrboTheme.colors.muted,
                            )
                            Spacer(Modifier.height(Spacing.sm))

                            // Shown as arithmetic, not as a single number.
                            DetailRow("Gross", Money.format(preview.gross, cents = true))
                            DetailRow(
                                "Commission",
                                "−" + Money.format(preview.commission, cents = true),
                                valueColor = VrboTheme.colors.muted,
                            )
                            if (preview.adjustments != 0) {
                                DetailRow("Adjustments", Money.format(preview.adjustments, cents = true))
                            }
                            Divider()
                            DetailRow("You receive", Money.format(preview.net, cents = true), emphasis = true)

                            Spacer(Modifier.height(Spacing.md))
                            runPayout.error?.let {
                                InlineAlert(it)
                                Spacer(Modifier.height(Spacing.sm))
                            }
                            PrimaryButton(
                                label = "Run this payout now",
                                onClick = {
                                    runPayout.run(onDone = { earnings.refresh() }) { Services.host.runPayout() }
                                },
                                enabled = preview.net > 0,
                                loading = runPayout.busy,
                            )
                        }
                    }
                }

                item("chart") {
                    if (data.byMonth.isNotEmpty()) {
                        Spacer(Modifier.height(Spacing.md))
                        SectionHeader("By month")
                        Spacer(Modifier.height(Spacing.sm))
                        RevenueChart(data.byMonth, Modifier.padding(horizontal = Spacing.gutter))
                    }
                }

                item("history-header") {
                    Spacer(Modifier.height(Spacing.md))
                    SectionHeader("Payout history")
                }

                items(data.recent, key = { it.id }) { payout ->
                    Column(Modifier.padding(horizontal = Spacing.gutter)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(payout.formatNet(), style = MaterialTheme.typography.titleSmall)
                                Text(
                                    payout.periodLabel,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = VrboTheme.colors.muted,
                                )
                                Text(
                                    payout.reference,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = VrboTheme.colors.subtle,
                                )
                            }
                            StatusChip(
                                payout.status.replaceFirstChar { it.uppercase() },
                                if (payout.isPaid) "success" else "info",
                            )
                        }
                        Spacer(Modifier.height(Spacing.sm))
                        Divider()
                        Spacer(Modifier.height(Spacing.sm))
                    }
                }
            }
        }
    }
}

/**
 * Reviews, with replies.
 *
 * Responding is inline. A host who has to open a second screen to answer a
 * three-star review usually does not answer it, and an unanswered three-star
 * review costs more than the review itself.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostReviewsScreen(onBack: () -> Unit) {
    val reviews = rememberLoader(
        emptyWhen = { list: List<Review> -> list.isEmpty() },
        emptyTitle = "No reviews yet",
        emptyBody = "Guests can review a stay once they've checked out.",
    ) { Services.host.reviews() }

    var replyingTo by remember { mutableStateOf<String?>(null) }
    var replyText by remember { mutableStateOf("") }
    val reply = rememberAction()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Reviews") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = reviews.state.value,
            onRetry = reviews::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { list ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.xl),
            ) {
                items(list, key = { it.id }) { review ->
                    Column {
                        review.propertyTitle?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.labelSmall,
                                color = VrboTheme.colors.subtle,
                            )
                            Spacer(Modifier.height(Spacing.xs))
                        }

                        ReviewCard(review)

                        if (!review.hasResponse) {
                            Spacer(Modifier.height(Spacing.sm))

                            if (replyingTo == review.id) {
                                OutlinedTextField(
                                    value = replyText,
                                    onValueChange = { replyText = it },
                                    label = { Text("Your response") },
                                    supportingText = { Text("Everyone sees this, not just the reviewer.") },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                reply.error?.let {
                                    Spacer(Modifier.height(Spacing.sm))
                                    InlineAlert(it)
                                }
                                Spacer(Modifier.height(Spacing.sm))
                                Row {
                                    TextButton(onClick = { replyingTo = null; replyText = "" }) { Text("Cancel") }
                                    Spacer(Modifier.weight(1f))
                                    PrimaryButton(
                                        label = "Post response",
                                        onClick = {
                                            reply.run(
                                                onDone = { replyingTo = null; replyText = ""; reviews.refresh() },
                                            ) { Services.host.respondToReview(review.id, replyText.trim()) }
                                        },
                                        enabled = replyText.trim().length >= 5,
                                        loading = reply.busy,
                                        modifier = Modifier.width(180.dp),
                                    )
                                }
                            } else {
                                TextButton(onClick = { replyingTo = review.id }) { Text("Respond") }
                            }
                        }
                    }
                }
            }
        }
    }
}
