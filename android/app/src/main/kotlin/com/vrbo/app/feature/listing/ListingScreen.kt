package com.vrbo.app.feature.listing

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.DetailRow
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.RatingBar
import com.vrbo.app.ui.components.RatingLabel
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StickyBar
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.Guests
import com.vrbo.shared.model.PropertyDetail
import com.vrbo.shared.model.Quote
import com.vrbo.shared.model.ReviewSummary

/**
 * The listing page.
 *
 * The screen a booking decision is actually made on, and the one with the most
 * to say. Three things shape it:
 *
 *  - **One request.** `GET /properties/:id` with dates returns the listing,
 *    the host, the reviews, the policies *and* a priced quote. So the sticky
 *    bar shows a real total on first paint rather than flashing a placeholder.
 *
 *  - **The price bar is pinned.** It is the reason the page exists. It carries
 *    the navigation-bar inset so the button is never under the gesture pill,
 *    and the bottom tab bar is hidden here so the two cannot stack.
 *
 *  - **Long content collapses rather than paginating.** Description, amenities
 *    and reviews each show a readable amount with a "show all" that opens a
 *    sheet. Nobody wants to leave the page to read the house rules.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ListingScreen(
    propertyId: String,
    checkIn: String?,
    checkOut: String?,
    adults: Int,
    onBack: () -> Unit,
    onOpenGallery: () -> Unit,
    onOpenReviews: () -> Unit,
    onBook: (checkIn: String?, checkOut: String?, adults: Int) -> Unit,
    onSignIn: () -> Unit,
    onOpenThread: (String) -> Unit,
) {
    val listing = rememberLoader(propertyId, checkIn, checkOut) {
        Services.listings.detail(
            propertyId,
            checkIn,
            checkOut,
            Guests(adults = adults),
        )
    }

    var saved by remember { mutableStateOf(false) }
    var sheet by remember { mutableStateOf<String?>(null) }
    val save = rememberAction()

    Scaffold(
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(
                        onClick = {
                            save.run { saved = Services.wishlists.toggle(propertyId) }
                        },
                    ) {
                        Icon(
                            if (saved) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
                            contentDescription = if (saved) "Remove from wishlist" else "Save to a wishlist",
                            tint = if (saved) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                        )
                    }
                },
            )
        },
        bottomBar = {
            listing.value?.let { detail ->
                BookingBar(
                    detail = detail,
                    onBook = { onBook(checkIn, checkOut, adults) },
                )
            }
        },
    ) { padding ->
        StateContent(
            state = listing.state.value,
            onRetry = listing::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { detail ->
            // Reflect the server's own answer once it arrives. A side effect,
            // so it belongs in LaunchedEffect and not in composition.
            LaunchedEffect(detail.id) { saved = detail.isSaved }

            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = Spacing.xxl),
            ) {
                item("photos") { PhotoHeader(detail, onOpenGallery) }

                item("headline") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text(detail.title, style = MaterialTheme.typography.headlineMedium)
                        Spacer(Modifier.height(Spacing.xs))
                        Text(
                            detail.location,
                            style = MaterialTheme.typography.bodyMedium,
                            color = VrboTheme.colors.muted,
                        )
                        Spacer(Modifier.height(Spacing.sm))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            RatingLabel(detail.ratingAvg, detail.ratingCount)
                            if (detail.ratingCount > 0) {
                                TextButton(onClick = onOpenReviews) { Text("See reviews") }
                            }
                        }
                        Spacer(Modifier.height(Spacing.sm))
                        Text(detail.sleepsLine(), style = MaterialTheme.typography.bodyMedium)
                    }
                    Divider()
                }

                item("host") {
                    detail.host?.let { host ->
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .padding(Spacing.gutter),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                        ) {
                            AsyncImage(
                                model = host.ownerAvatarUrl,
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(CircleShape)
                                    .background(MaterialTheme.colorScheme.surfaceVariant),
                            )
                            Column(Modifier.weight(1f)) {
                                Text("Hosted by ${host.displayName}", style = MaterialTheme.typography.titleSmall)
                                Text(
                                    "${host.listingCount} ${if (host.listingCount == 1) "listing" else "listings"}" +
                                        (host.responseTimeLabel?.let { " · $it" } ?: ""),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = VrboTheme.colors.muted,
                                )
                            }
                        }
                        Divider()
                    }
                }

                item("description") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("About this place", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        Text(
                            detail.description,
                            style = MaterialTheme.typography.bodyLarge,
                            maxLines = 6,
                            overflow = TextOverflow.Ellipsis,
                        )
                        TextButton(onClick = { sheet = "description" }, Modifier.padding(top = Spacing.xs)) {
                            Text("Read more")
                        }
                    }
                    Divider()
                }

                item("sleeping") {
                    if (detail.bedroomConfig.isNotEmpty()) {
                        Column(Modifier.padding(vertical = Spacing.gutter)) {
                            Text(
                                "Where you'll sleep",
                                style = MaterialTheme.typography.headlineSmall,
                                modifier = Modifier.padding(horizontal = Spacing.gutter),
                            )
                            Spacer(Modifier.height(Spacing.md))
                            LazyRow(
                                horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                                contentPadding = PaddingValues(horizontal = Spacing.gutter),
                            ) {
                                items(detail.bedroomConfig) { room ->
                                    Surface(
                                        Modifier.width(150.dp),
                                        shape = RoundedCornerShape(Radius.md),
                                        border = androidx.compose.foundation.BorderStroke(1.dp, VrboTheme.colors.divider),
                                    ) {
                                        Column(Modifier.padding(Spacing.md)) {
                                            Text(room.name, style = MaterialTheme.typography.titleSmall)
                                            Text(
                                                room.summary,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = VrboTheme.colors.muted,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                        Divider()
                    }
                }

                item("amenities") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("What this place offers", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))
                        detail.amenities.take(8).forEach { amenity ->
                            Text(
                                amenity.label,
                                style = MaterialTheme.typography.bodyLarge,
                                modifier = Modifier.padding(vertical = Spacing.xs),
                            )
                        }
                        if (detail.amenities.size > 8) {
                            OutlinedButton(
                                onClick = { sheet = "amenities" },
                                modifier = Modifier.padding(top = Spacing.sm),
                            ) {
                                Text("Show all ${detail.amenities.size} amenities")
                            }
                        }
                    }
                    Divider()
                }

                item("reviews") {
                    detail.reviews?.let { summary ->
                        ReviewSummaryBlock(summary, onOpenReviews)
                        Divider()
                    }
                }

                item("rules") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Things to know", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.sm))

                        detail.houseRules?.let { rules ->
                            DetailRow("Check-in", "After ${rules.checkInFrom}")
                            DetailRow("Check-out", "By ${rules.checkOutBy}")
                            DetailRow("Pets", if (rules.petsAllowed) "Allowed" else "Not allowed")
                            DetailRow("Smoking", if (rules.smokingAllowed) "Allowed" else "Not allowed")
                            DetailRow("Events", if (rules.eventsAllowed) "Allowed" else "Not allowed")
                        }

                        detail.stayRule?.let { rule ->
                            DetailRow("Minimum stay", Dates.nightsLabel(rule.minNights))
                        }

                        detail.cancellationPolicy?.let { policy ->
                            Spacer(Modifier.height(Spacing.md))
                            Text("Cancellation", style = MaterialTheme.typography.titleMedium)
                            Text(
                                policy.description,
                                style = MaterialTheme.typography.bodyMedium,
                                color = VrboTheme.colors.muted,
                            )
                            TextButton(onClick = { sheet = "cancellation" }) { Text("See the full policy") }
                        }
                    }
                }
            }
        }
    }

    // --- Sheets ------------------------------------------------------------

    val detail = listing.value
    if (sheet != null && detail != null) {
        ModalBottomSheet(
            onDismissRequest = { sheet = null },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        ) {
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
            ) {
                when (sheet) {
                    "description" -> {
                        item { Text("About this place", style = MaterialTheme.typography.headlineSmall) }
                        item { Spacer(Modifier.height(Spacing.md)) }
                        item { Text(detail.description, style = MaterialTheme.typography.bodyLarge) }
                    }

                    "amenities" -> {
                        item { Text("What this place offers", style = MaterialTheme.typography.headlineSmall) }
                        // Grouped by category, because a flat list of 34 lines
                        // is a wall rather than information.
                        detail.amenitiesByCategory.forEach { (category, list) ->
                            item(category) {
                                Spacer(Modifier.height(Spacing.lg))
                                Text(
                                    category.replace('_', ' ').replaceFirstChar { it.uppercase() },
                                    style = MaterialTheme.typography.titleMedium,
                                )
                                Spacer(Modifier.height(Spacing.xs))
                            }
                            items(list, key = { it.id }) { amenity ->
                                Text(
                                    amenity.label,
                                    style = MaterialTheme.typography.bodyLarge,
                                    modifier = Modifier.padding(vertical = Spacing.xs),
                                )
                            }
                        }
                    }

                    "cancellation" -> {
                        item { Text("Cancellation policy", style = MaterialTheme.typography.headlineSmall) }
                        item {
                            Text(
                                detail.cancellationPolicy?.description.orEmpty(),
                                style = MaterialTheme.typography.bodyLarge,
                                modifier = Modifier.padding(vertical = Spacing.md),
                            )
                        }
                        val tiers = detail.cancellationPolicy?.tiers.orEmpty()
                        items(tiers) { tier ->
                            DetailRow(tier.label, "${'$'}{tier.refundPct}% back")
                        }
                    }

                    "priceBreakdown" -> {
                        item { Text("Price details", style = MaterialTheme.typography.headlineSmall) }
                        val quote = detail.quote
                        if (quote != null) {
                            items(quote.displayLines()) { line ->
                                DetailRow(
                                    label = line.label,
                                    value = Money.format(line.amount, quote.currency, cents = true),
                                    caption = line.detail,
                                    valueColor = if (line.isDiscount) VrboTheme.colors.success else null,
                                )
                            }
                            item { Divider() }
                            item {
                                DetailRow(
                                    "Total",
                                    quote.formatTotal(),
                                    emphasis = true,
                                )
                            }
                            item {
                                if (quote.hasBalanceLater) {
                                    Spacer(Modifier.height(Spacing.md))
                                    Text("Payment schedule", style = MaterialTheme.typography.titleMedium)
                                    quote.schedule.forEach { entry ->
                                        DetailRow(
                                            entry.label,
                                            Money.format(entry.amount, quote.currency, cents = true),
                                            caption = Dates.medium(entry.dueDate),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                item { Spacer(Modifier.height(Spacing.xxl)) }
            }
        }
    }
}

/** "3 bed · 2.5 bath · sleeps 8" from the detail model. */
private fun PropertyDetail.sleepsLine(): String {
    val baths = if (bathrooms % 1.0 == 0.0) bathrooms.toInt().toString() else bathrooms.toString()
    return "$bedrooms bedrooms · $beds beds · $baths baths · sleeps $maxGuests"
}

/**
 * The gallery header.
 *
 * A 4:3 pager with a photo counter. Tapping opens the full gallery — a tap
 * target the size of the screen is the one interaction nobody has to learn.
 */
@Composable
private fun PhotoHeader(detail: PropertyDetail, onOpenGallery: () -> Unit) {
    val photos = detail.photos
    if (photos.isEmpty()) return

    val state = rememberPagerState(pageCount = { photos.size })

    Box(
        Modifier
            .fillMaxWidth()
            .aspectRatio(4f / 3f)
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .clickable(onClick = onOpenGallery),
    ) {
        HorizontalPager(state, Modifier.fillMaxSize()) { page ->
            AsyncImage(
                model = photos[page].url,
                contentDescription = photos[page].caption,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }

        Surface(
            Modifier
                .align(Alignment.BottomEnd)
                .padding(Spacing.md),
            color = Color.Black.copy(alpha = 0.6f),
            shape = RoundedCornerShape(Radius.pill),
        ) {
            Text(
                "${state.currentPage + 1} / ${photos.size}",
                style = MaterialTheme.typography.labelSmall,
                color = Color.White,
                modifier = Modifier.padding(horizontal = Spacing.sm, vertical = 3.dp),
            )
        }
    }
}

/** The six category scores and the star histogram. */
@Composable
private fun ReviewSummaryBlock(summary: ReviewSummary, onOpenReviews: () -> Unit) {
    Column(Modifier.padding(Spacing.gutter)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (summary.hasReviews) "%.2f".format(summary.average).trimEnd('0').trimEnd('.') else "New",
                style = MaterialTheme.typography.displayMedium,
            )
            Spacer(Modifier.width(Spacing.sm))
            Column {
                RatingLabel(summary.average, summary.count, showCount = false)
                Text(
                    "${summary.count} ${if (summary.count == 1) "review" else "reviews"}",
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.muted,
                )
            }
        }

        if (summary.hasReviews) {
            Spacer(Modifier.height(Spacing.md))
            ReviewSummary.categoryOrder.forEach { key ->
                summary.categories[key]?.let { score ->
                    Row(
                        Modifier.padding(vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            ReviewSummary.categoryLabel(key),
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.width(120.dp),
                        )
                        RatingBar((score / 5.0).toFloat(), Modifier.weight(1f))
                        Spacer(Modifier.width(Spacing.sm))
                        Text("%.1f".format(score), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }

            Spacer(Modifier.height(Spacing.md))
            OutlinedButton(onClick = onOpenReviews) {
                Text("Read all ${summary.count} reviews")
            }
        }
    }
}

/**
 * The pinned price bar.
 *
 * When there are no dates it says so and the button reads "Check availability".
 * When there are, it shows the real total and the button books. Showing a
 * nightly rate as if it were a total is the single most common lie in this
 * industry, so the two are visibly different.
 */
@Composable
private fun BookingBar(detail: PropertyDetail, onBook: () -> Unit) {
    val quote: Quote? = detail.quote

    StickyBar {
        Column {
            // A quote that came back with errors must not look bookable.
            if (quote != null && !quote.isBookable && quote.errors.isNotEmpty()) {
                InlineAlert(quote.errors.first().message, tone = "warning")
                Spacer(Modifier.height(Spacing.sm))
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    if (quote != null && quote.isBookable) {
                        Text(
                            Money.format(quote.total, quote.currency, cents = false),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "total · ${Dates.nightsLabel(quote.nights)}",
                            style = MaterialTheme.typography.bodySmall,
                            color = VrboTheme.colors.muted,
                        )
                    } else {
                        Text(
                            Money.perNight(detail.baseNightlyRate.toLong(), detail.currency),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "Add dates for a total",
                            style = MaterialTheme.typography.bodySmall,
                            color = VrboTheme.colors.muted,
                        )
                    }
                }

                Spacer(Modifier.width(Spacing.md))

                PrimaryButton(
                    label = when {
                        quote == null || !quote.isBookable -> "Check availability"
                        detail.instantBook -> "Book now"
                        else -> "Request to book"
                    },
                    onClick = onBook,
                    modifier = Modifier.width(180.dp),
                )
            }
        }
    }
}
