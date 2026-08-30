package com.vrbo.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.R
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.PropertySummary
import com.vrbo.shared.model.Quote

/**
 * The search card — the single most-rendered component in the app.
 *
 * Four decisions in it:
 *
 *  - **The photos swipe.** A traveler scanning results wants to see the place,
 *    not tap into it and back out. A pager inside a scrolling list is the one
 *    place nested gestures are worth the trouble.
 *  - **The image reserves its space.** A fixed 4:3 box means the list does not
 *    reflow as photos arrive, which is what makes a fast scroll feel stable.
 *  - **The price shows the total when dates are set.** "$1,810 total" is the
 *    number someone is deciding on; "$275 night" is the number they compare.
 *    Which one is shown depends on whether they have told us the dates.
 *  - **The whole card is one accessibility node.** A screen reader should say
 *    the place, then let you act on it — not read out nine fragments.
 */
@Composable
fun PropertyCard(
    property: PropertySummary,
    modifier: Modifier = Modifier,
    quote: Quote? = null,
    saved: Boolean = false,
    onClick: () -> Unit,
    onToggleSave: (() -> Unit)? = null,
) {
    val spoken = buildString {
        append(property.title)
        append(". ").append(property.location)
        append(". ").append(property.sleepsLine)
        if (property.hasRating) append(". Rated %.2f from %d reviews".format(property.ratingAvg, property.ratingCount))
        append(". ").append(priceLine(property, quote))
        if (property.instantBook) append(". Instant Book")
    }

    Column(
        modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = spoken },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(4f / 3f)
                .clip(RoundedCornerShape(Radius.lg))
                .background(MaterialTheme.colorScheme.surfaceVariant),
        ) {
            PhotoPager(property.photos, property.title)

            if (property.instantBook) {
                Surface(
                    Modifier
                        .align(Alignment.TopStart)
                        .padding(Spacing.sm),
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(Radius.pill),
                ) {
                    Row(
                        Modifier.padding(horizontal = Spacing.sm, vertical = 3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Icon(Icons.Outlined.Bolt, null, Modifier.size(12.dp))
                        Text("Instant Book", style = MaterialTheme.typography.labelSmall)
                    }
                }
            }

            if (onToggleSave != null) {
                IconButton(
                    onClick = onToggleSave,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(Spacing.xs)
                        .size(Spacing.touchTarget),
                ) {
                    Icon(
                        if (saved) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
                        contentDescription = stringResource(if (saved) R.string.cd_unsave else R.string.cd_save),
                        tint = if (saved) MaterialTheme.colorScheme.error else Color.White,
                    )
                }
            }
        }

        Spacer(Modifier.height(Spacing.sm))

        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                property.title,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(Spacing.sm))
            RatingLabel(property.ratingAvg, property.ratingCount, showCount = false)
        }

        Text(
            property.location,
            style = MaterialTheme.typography.bodySmall,
            color = VrboTheme.colors.muted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            property.sleepsLine,
            style = MaterialTheme.typography.bodySmall,
            color = VrboTheme.colors.muted,
        )

        Spacer(Modifier.height(Spacing.xs))

        Text(
            priceLine(property, quote),
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

/**
 * With dates, the total. Without them, the nightly rate.
 *
 * A total quoted for dates the traveler did not choose is a lie they will
 * discover at checkout, so it only appears once they have chosen.
 */
private fun priceLine(property: PropertySummary, quote: Quote?): String = when {
    quote != null && quote.isBookable ->
        "${Money.format(quote.total, quote.currency, cents = false)} total · ${quote.nights} nights"
    else -> Money.perNight(property.baseNightlyRate.toLong(), property.currency)
}

/**
 * The swipeable photo strip, with dots.
 *
 * Dots rather than a counter: at five photos a counter is more precise than
 * anyone needs, and the dots read at a glance while scrolling.
 */
@Composable
private fun PhotoPager(photos: List<String>, title: String) {
    if (photos.isEmpty()) return

    val state = rememberPagerState(pageCount = { photos.size.coerceAtMost(8) })

    HorizontalPager(state, Modifier.fillMaxSize()) { page ->
        AsyncImage(
            model = photos[page],
            // The card's own description already names the place; describing
            // each photo again just makes the node longer.
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
    }

    if (state.pageCount > 1) {
        Row(
            Modifier
                .fillMaxSize()
                .padding(bottom = Spacing.sm),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.Bottom,
        ) {
            repeat(state.pageCount) { index ->
                Box(
                    Modifier
                        .padding(horizontal = 2.dp)
                        .size(if (index == state.currentPage) 6.dp else 5.dp)
                        .clip(CircleShape)
                        .background(if (index == state.currentPage) Color.White else Color.White.copy(alpha = 0.55f)),
                )
            }
        }
    }
}

/** The narrow variant, for horizontal rails on the home screen. */
@Composable
fun PropertyCardCompact(
    property: PropertySummary,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .width(220.dp)
            .clickable(onClick = onClick)
            .semantics(mergeDescendants = true) {
                contentDescription = "${property.title}, ${property.location}, " +
                    Money.perNight(property.baseNightlyRate.toLong(), property.currency)
            },
    ) {
        AsyncImage(
            model = property.photos.firstOrNull(),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(4f / 3f)
                .clip(RoundedCornerShape(Radius.md))
                .background(MaterialTheme.colorScheme.surfaceVariant),
        )
        Spacer(Modifier.height(Spacing.xs))
        OneLine(property.title, style = MaterialTheme.typography.titleSmall)
        OneLine(property.location, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
        Text(
            Money.perNight(property.baseNightlyRate.toLong(), property.currency),
            style = MaterialTheme.typography.bodySmall,
            fontWeight = FontWeight.SemiBold,
        )
    }
}
