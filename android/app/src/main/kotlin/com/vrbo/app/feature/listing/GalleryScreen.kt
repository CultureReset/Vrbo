package com.vrbo.app.feature.listing

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.RatingBar
import com.vrbo.app.ui.components.RatingLabel
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.model.Review
import com.vrbo.shared.model.ReviewSummary

/**
 * The full-screen photo gallery.
 *
 * Black background regardless of theme — the photos are the content, and a
 * light chrome around them changes how they read. Pinch-to-zoom is bounded and
 * springs back, because a photo left at 4× with no way home is a trap.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GalleryScreen(propertyId: String, onBack: () -> Unit) {
    val listing = rememberLoader(propertyId) { Services.listings.detail(propertyId) }

    Scaffold(
        containerColor = Color.Black,
        topBar = {
            TopAppBar(
                title = {},
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = Color.White)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
            )
        },
    ) { padding ->
        StateContent(
            state = listing.state.value,
            onRetry = listing::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { detail ->
            val photos = detail.photos
            if (photos.isEmpty()) return@StateContent

            val pager = rememberPagerState(pageCount = { photos.size })

            Column(Modifier.fillMaxSize()) {
                HorizontalPager(pager, Modifier.weight(1f)) { page ->
                    ZoomableImage(photos[page].url, photos[page].caption)
                }

                Column(Modifier.padding(Spacing.gutter)) {
                    Text(
                        "${pager.currentPage + 1} of ${photos.size}",
                        style = MaterialTheme.typography.labelMedium,
                        color = Color.White.copy(alpha = 0.7f),
                        modifier = Modifier.fillMaxWidth(),
                        textAlign = TextAlign.Center,
                    )
                    photos[pager.currentPage].caption?.let { caption ->
                        Spacer(Modifier.height(Spacing.xs))
                        Text(
                            caption,
                            style = MaterialTheme.typography.bodyMedium,
                            color = Color.White,
                            modifier = Modifier.fillMaxWidth(),
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}

/**
 * Pinch to zoom, drag to pan.
 *
 * Zoom is clamped to 1–4×, and the pan offset is discarded when the scale
 * returns to 1 — otherwise a photo can be zoomed out while off-centre and left
 * as a blank screen with no way to recover it.
 */
@Composable
private fun ZoomableImage(url: String, caption: String?) {
    var scale by remember { mutableFloatStateOf(1f) }
    var offsetX by remember { mutableFloatStateOf(0f) }
    var offsetY by remember { mutableFloatStateOf(0f) }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .pointerInput(url) {
                detectTransformGestures { _, pan, zoom, _ ->
                    scale = (scale * zoom).coerceIn(1f, 4f)
                    if (scale > 1f) {
                        offsetX += pan.x
                        offsetY += pan.y
                    } else {
                        offsetX = 0f
                        offsetY = 0f
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        AsyncImage(
            model = url,
            contentDescription = caption,
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer(scaleX = scale, scaleY = scale, translationX = offsetX, translationY = offsetY),
        )
    }
}

/**
 * All reviews for a listing.
 *
 * The summary sits at the top as a sticky-ish header item, then the reviews.
 * The host's response is nested under the review it answers rather than
 * appearing as its own entry, because a reply that floats free reads as a
 * second opinion.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReviewsScreen(propertyId: String, onBack: () -> Unit) {
    val data = rememberLoader(
        propertyId,
        emptyWhen = { pair: Pair<ReviewSummary, List<Review>> -> pair.first.count == 0 },
        emptyTitle = "No reviews yet",
        emptyBody = "This place hasn't been reviewed. Be the first once you've stayed.",
    ) { Services.listings.reviews(propertyId, limit = 50) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Reviews") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            Icons.Filled.Close,
                            contentDescription = "Close",
                        )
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
        ) { (summary, reviews) ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.xl),
            ) {
                item("summary") {
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "%.2f".format(summary.average).trimEnd('0').trimEnd('.'),
                                style = MaterialTheme.typography.displayLarge,
                            )
                            Spacer(Modifier.width(Spacing.md))
                            Text(
                                "${summary.count} ${if (summary.count == 1) "review" else "reviews"}",
                                style = MaterialTheme.typography.bodyMedium,
                                color = VrboTheme.colors.muted,
                            )
                        }

                        Spacer(Modifier.height(Spacing.md))

                        // Highest star first — the shape of the distribution is
                        // what people read, and it reads top-down.
                        (5 downTo 1).forEach { star ->
                            Row(
                                Modifier.padding(vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("$star", style = MaterialTheme.typography.bodySmall, modifier = Modifier.width(16.dp))
                                Spacer(Modifier.width(Spacing.sm))
                                RatingBar(summary.share(star), Modifier.weight(1f))
                                Spacer(Modifier.width(Spacing.sm))
                                Text(
                                    "${summary.distribution[star] ?: 0}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = VrboTheme.colors.muted,
                                    modifier = Modifier.width(24.dp),
                                )
                            }
                        }
                    }
                }

                items(reviews, key = { it.id }) { review -> ReviewCard(review) }
            }
        }
    }
}

@Composable
fun ReviewCard(review: Review, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    review.author?.name ?: "Guest",
                    style = MaterialTheme.typography.titleSmall,
                )
                Text(
                    review.stayLabel.ifBlank { Dates.medium(review.createdAt) },
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.muted,
                )
            }
            RatingLabel(review.overall.toDouble(), 1, showCount = false)
        }

        if (review.title.isNotBlank()) {
            Spacer(Modifier.height(Spacing.sm))
            Text(review.title, style = MaterialTheme.typography.titleSmall)
        }

        Spacer(Modifier.height(Spacing.xs))
        Text(review.body, style = MaterialTheme.typography.bodyMedium)

        // The host's reply belongs *under* the review, indented, so it reads as
        // an answer rather than as a second review.
        if (review.hasResponse) {
            Spacer(Modifier.height(Spacing.md))
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(start = Spacing.md)
                    .background(MaterialTheme.colorScheme.surfaceVariant)
                    .padding(Spacing.md),
            ) {
                Text("Response from the host", style = MaterialTheme.typography.labelMedium)
                Spacer(Modifier.height(Spacing.xs))
                Text(review.response.orEmpty(), style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
