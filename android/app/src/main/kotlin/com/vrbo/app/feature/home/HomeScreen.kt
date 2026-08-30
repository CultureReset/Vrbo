package com.vrbo.app.feature.home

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.LoadingPane
import com.vrbo.app.ui.components.OneLine
import com.vrbo.app.ui.components.PropertyCardCompact
import com.vrbo.app.ui.components.SectionHeader
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.Destination
import com.vrbo.shared.model.SearchResult
import com.vrbo.shared.state.SearchFilters

/**
 * Explore — the first screen, and the one that has to work with zero input.
 *
 * A traveler opening the app usually does not have a destination yet, so this
 * screen is browsing rather than searching. The search bar is a **button**, not
 * a text field: tapping it opens the search screen where the keyboard, the
 * calendar and the guest picker all live together. A live text field here means
 * the keyboard covers the content the moment anyone touches it.
 */
@Composable
fun HomeScreen(
    onSearch: (String) -> Unit,
    onOpenListing: (String) -> Unit,
    onOpenSearch: () -> Unit,
) {
    val destinations = rememberLoader(
        emptyWhen = { list: List<Destination> -> list.isEmpty() },
        emptyTitle = "Nothing to explore yet",
    ) { Services.search.destinations() }

    val featured = rememberLoader { Services.search.search(SearchFilters(), limit = 10).results }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = Spacing.xxl),
    ) {
        item("search") {
            Column {
                Spacer(Modifier.height(Spacing.sm))
                SearchBarButton(onClick = onOpenSearch)
                Spacer(Modifier.height(Spacing.lg))
            }
        }

        item("destinations-header") {
            SectionHeader("Where to next")
            Spacer(Modifier.height(Spacing.md))
        }

        item("destinations") {
            StateContent(
                state = destinations.state.value,
                onRetry = destinations::load,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 180.dp),
            ) { list ->
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                    contentPadding = PaddingValues(horizontal = Spacing.gutter),
                ) {
                    items(list.size, key = { list[it].name }) { index ->
                        DestinationCard(list[index], onClick = { onSearch(list[index].searchTerm) })
                    }
                }
            }
            Spacer(Modifier.height(Spacing.xl))
        }

        item("featured-header") {
            SectionHeader("Places people are booking", actionLabel = "See all", onAction = onOpenSearch)
            Spacer(Modifier.height(Spacing.md))
        }

        item("featured") {
            when (val state = featured.state.value) {
                is com.vrbo.shared.state.UiState.Content -> {
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                        contentPadding = PaddingValues(horizontal = Spacing.gutter),
                    ) {
                        val results: List<SearchResult> = state.value
                        items(results.size, key = { results[it].property.id }) { index ->
                            PropertyCardCompact(
                                property = results[index].property,
                                onClick = { onOpenListing(results[index].property.id) },
                            )
                        }
                    }
                }
                else -> Box(Modifier.fillMaxWidth().height(220.dp)) { LoadingPane() }
            }
        }
    }
}

/**
 * The search entry point.
 *
 * Looks like a field, behaves like a button. Given a `role = Button` semantic
 * so a screen reader announces it correctly rather than promising an editable
 * text box that is not there.
 */
@Composable
private fun SearchBarButton(onClick: () -> Unit) {
    Surface(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = Spacing.gutter)
            .heightIn(min = Spacing.touchTarget)
            .clip(RoundedCornerShape(Radius.pill))
            .clickable(onClick = onClick)
            .semantics {
                contentDescription = "Search for a place to stay"
                role = Role.Button
            },
        shape = RoundedCornerShape(Radius.pill),
        color = MaterialTheme.colorScheme.surface,
        shadowElevation = 3.dp,
        border = androidx.compose.foundation.BorderStroke(1.dp, VrboTheme.colors.divider),
    ) {
        Row(
            Modifier.padding(horizontal = Spacing.lg, vertical = Spacing.md),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Spacing.md),
        ) {
            Icon(Icons.Filled.Search, contentDescription = null, Modifier.size(20.dp))
            Column {
                Text("Where to?", style = MaterialTheme.typography.titleSmall)
                Text(
                    "Anywhere · Any week · Add guests",
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.muted,
                )
            }
        }
    }
}

/**
 * A destination tile.
 *
 * A photo with a gradient scrim under the text, because white type on an
 * arbitrary photograph is unreadable about a third of the time and the
 * gradient makes it reliable without dimming the whole image.
 */
@Composable
private fun DestinationCard(destination: Destination, onClick: () -> Unit) {
    Column(
        Modifier
            .width(160.dp)
            .clickable(onClick = onClick)
            .semantics(mergeDescendants = true) {
                contentDescription = "${destination.name}, ${destination.listingsLabel}, " +
                    "from ${Money.format(destination.fromRate, cents = false)} a night"
            },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .clip(RoundedCornerShape(Radius.md))
                .background(MaterialTheme.colorScheme.surfaceVariant),
        ) {
            AsyncImage(
                model = destination.photo,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0.5f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.65f),
                        ),
                    ),
            )
            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .padding(Spacing.sm),
            ) {
                OneLine(destination.city, style = MaterialTheme.typography.titleSmall, color = Color.White)
                Text(
                    destination.region,
                    style = MaterialTheme.typography.bodySmall,
                    color = Color.White.copy(alpha = 0.85f),
                )
            }
        }

        Spacer(Modifier.height(Spacing.xs))

        Text(
            "From ${Money.format(destination.fromRate, cents = false)}",
            style = MaterialTheme.typography.bodySmall,
            fontWeight = FontWeight.SemiBold,
        )
        Text(
            destination.listingsLabel,
            style = MaterialTheme.typography.bodySmall,
            color = VrboTheme.colors.muted,
        )
    }
}
