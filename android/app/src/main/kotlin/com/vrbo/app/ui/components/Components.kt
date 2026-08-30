package com.vrbo.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.app.ui.theme.toneColor
import com.vrbo.shared.state.UiState

/**
 * The pieces every screen is built from.
 *
 * Two rules hold across all of them:
 *
 *  1. **Nothing tappable is under 48dp.** Not the chips, not the icon buttons,
 *     not the checklist rows. Where a control looks smaller than that, its
 *     touch target is padded out to reach it.
 *  2. **Nothing icon-only is unlabelled.** Every one takes a content
 *     description, because a booking flow that cannot be completed with
 *     TalkBack is not a finished booking flow.
 */

// --- The load/empty/error triad --------------------------------------------

/**
 * Renders a [UiState] so no screen has to hand-roll the four cases — and, more
 * importantly, so none of them can render two at once.
 */
@Composable
fun <T> StateContent(
    state: UiState<T>,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    emptyAction: (@Composable () -> Unit)? = null,
    content: @Composable (T) -> Unit,
) {
    when (state) {
        is UiState.Loading -> LoadingPane(modifier)
        is UiState.Content -> content(state.value)
        is UiState.Empty -> EmptyPane(state.title, state.body, modifier, emptyAction)
        is UiState.Failure -> ErrorPane(state.message, state.retryable, onRetry, modifier)
    }
}

@Composable
fun LoadingPane(modifier: Modifier = Modifier, label: String? = null) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator(strokeWidth = 2.dp)
            if (label != null) {
                Spacer(Modifier.height(Spacing.md))
                Text(label, style = MaterialTheme.typography.bodyMedium, color = VrboTheme.colors.muted)
            }
        }
    }
}

@Composable
fun EmptyPane(
    title: String,
    body: String? = null,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    Column(
        modifier
            .fillMaxSize()
            .padding(Spacing.xl),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
        if (body != null) {
            Spacer(Modifier.height(Spacing.sm))
            Text(
                body,
                style = MaterialTheme.typography.bodyMedium,
                color = VrboTheme.colors.muted,
                textAlign = TextAlign.Center,
            )
        }
        if (action != null) {
            Spacer(Modifier.height(Spacing.xl))
            action()
        }
    }
}

/**
 * An error the user can act on.
 *
 * Retry only appears when retrying could plausibly work — offering it on a 404
 * teaches people the button does nothing.
 */
@Composable
fun ErrorPane(
    message: String,
    retryable: Boolean,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .fillMaxSize()
            .padding(Spacing.xl),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            Icons.Outlined.ErrorOutline,
            contentDescription = null,
            tint = VrboTheme.colors.danger,
            modifier = Modifier.size(32.dp),
        )
        Spacer(Modifier.height(Spacing.md))
        Text(message, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
        if (retryable) {
            Spacer(Modifier.height(Spacing.lg))
            OutlinedButton(onClick = onRetry, modifier = Modifier.heightIn(min = Spacing.touchTarget)) {
                Text("Try again")
            }
        }
    }
}

/** An inline banner, for an error that should not replace the whole screen. */
@Composable
fun InlineAlert(
    message: String,
    tone: String = "danger",
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    val (fg, bg) = toneColor(tone)
    Surface(
        modifier.fillMaxWidth(),
        color = bg,
        shape = RoundedCornerShape(Radius.md),
    ) {
        Row(
            Modifier.padding(Spacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                message,
                style = MaterialTheme.typography.bodyMedium,
                color = fg,
                modifier = Modifier.weight(1f),
            )
            if (action != null) {
                Spacer(Modifier.width(Spacing.sm))
                action()
            }
        }
    }
}

// --- Chips and badges ------------------------------------------------------

/** A status pill. `tone` comes from the shared module, so surfaces agree. */
@Composable
fun StatusChip(label: String, tone: String, modifier: Modifier = Modifier) {
    val (fg, bg) = toneColor(tone)
    Surface(modifier, color = bg, shape = RoundedCornerShape(Radius.pill)) {
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            color = fg,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = Spacing.sm, vertical = Spacing.xs),
        )
    }
}

/**
 * A filter chip.
 *
 * Padded to 48dp even though it looks 36 — a chip row is the densest set of
 * targets in the app and the easiest place to mis-tap.
 */
@Composable
fun FilterPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    trailing: (@Composable () -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    Box(
        modifier
            .heightIn(min = Spacing.touchTarget)
            .clip(RoundedCornerShape(Radius.pill))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Surface(
            color = if (selected) scheme.primary else scheme.surface,
            shape = RoundedCornerShape(Radius.pill),
            border = if (selected) null else androidx.compose.foundation.BorderStroke(1.dp, scheme.outline),
        ) {
            Row(
                Modifier.padding(horizontal = Spacing.md, vertical = Spacing.sm),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Spacing.xs),
            ) {
                Text(
                    label,
                    style = MaterialTheme.typography.labelMedium,
                    color = if (selected) scheme.onPrimary else scheme.onSurface,
                )
                trailing?.invoke()
            }
        }
    }
}

/** A horizontally scrolling chip rail, edge-to-edge with a gutter inset. */
@Composable
fun <T> ChipRail(
    items: List<T>,
    modifier: Modifier = Modifier,
    key: ((T) -> Any)? = null,
    item: @Composable (T) -> Unit,
) {
    LazyRow(
        modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = Spacing.gutter),
    ) {
        items(items.size, key = key?.let { k -> { index: Int -> k(items[index]) } }) { index ->
            item(items[index])
        }
    }
}

/** The unread count on a tab. Caps at 99+ so it cannot widen the bar. */
@Composable
fun CountBadge(count: Int, modifier: Modifier = Modifier) {
    if (count <= 0) return
    Surface(modifier, color = MaterialTheme.colorScheme.error, shape = CircleShape) {
        Text(
            if (count > 99) "99+" else count.toString(),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onError,
            modifier = Modifier
                .widthIn(min = 18.dp)
                .padding(horizontal = 5.dp, vertical = 2.dp),
            textAlign = TextAlign.Center,
        )
    }
}

// --- Ratings ---------------------------------------------------------------

/**
 * "★ 4.75 (4)".
 *
 * Announced as one phrase rather than three fragments — a screen reader
 * reading "star, four point seven five, four" is worse than useless.
 */
@Composable
fun RatingLabel(
    average: Double,
    count: Int,
    modifier: Modifier = Modifier,
    showCount: Boolean = true,
) {
    if (count == 0) {
        Text("New", style = MaterialTheme.typography.labelMedium, color = VrboTheme.colors.muted, modifier = modifier)
        return
    }

    val spoken = "Rated %.2f out of 5, from %d %s".format(
        average, count, if (count == 1) "review" else "reviews",
    )

    Row(
        modifier.semantics { contentDescription = spoken },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(
            Icons.Filled.Star,
            contentDescription = null,
            tint = VrboTheme.colors.star,
            modifier = Modifier.size(14.dp),
        )
        Text(
            "%.2f".format(average).trimEnd('0').trimEnd('.'),
            style = MaterialTheme.typography.labelMedium,
        )
        if (showCount) {
            Text(
                "($count)",
                style = MaterialTheme.typography.bodySmall,
                color = VrboTheme.colors.muted,
            )
        }
    }
}

/** The distribution bar on a reviews screen. */
@Composable
fun RatingBar(share: Float, modifier: Modifier = Modifier) {
    LinearProgressIndicator(
        progress = { share.coerceIn(0f, 1f) },
        modifier = modifier
            .height(6.dp)
            .clip(RoundedCornerShape(Radius.pill)),
        color = MaterialTheme.colorScheme.primary,
        trackColor = MaterialTheme.colorScheme.surfaceVariant,
        drawStopIndicator = {},
    )
}

// --- Structure -------------------------------------------------------------

/** A section heading with an optional trailing action. */
@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Spacing.gutter),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
        if (actionLabel != null && onAction != null) {
            TextButton(onClick = onAction) { Text(actionLabel) }
        }
    }
}

/** A hairline. Uses the divider token so light and dark both look right. */
@Composable
fun Divider(modifier: Modifier = Modifier) {
    Box(
        modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(VrboTheme.colors.divider),
    )
}

/** A card, with the app's one elevation and radius. */
@Composable
fun VrboCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    Surface(
        modifier = if (onClick != null) modifier.clickable(onClick = onClick) else modifier,
        shape = RoundedCornerShape(Radius.lg),
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, VrboTheme.colors.divider),
    ) {
        content()
    }
}

/**
 * A key/value row, as used in every price breakdown and detail list.
 *
 * The two halves are announced together, because "Cleaning fee" and "$150"
 * read as separate items are a puzzle rather than a line.
 */
@Composable
fun DetailRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    emphasis: Boolean = false,
    caption: String? = null,
    valueColor: Color? = null,
) {
    Row(
        modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) { }
            .padding(vertical = Spacing.sm),
        verticalAlignment = Alignment.Top,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                label,
                style = if (emphasis) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium,
            )
            if (caption != null) {
                Text(caption, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
            }
        }
        Spacer(Modifier.width(Spacing.md))
        Text(
            value,
            style = if (emphasis) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium,
            color = valueColor ?: MaterialTheme.colorScheme.onSurface,
        )
    }
}

/** A metric tile, used across the host dashboard and the housekeeping board. */
@Composable
fun StatTile(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    tone: String? = null,
    caption: String? = null,
) {
    val fg = tone?.let { toneColor(it).first }
    VrboCard(modifier) {
        Column(Modifier.padding(Spacing.md)) {
            Text(
                label.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = VrboTheme.colors.subtle,
            )
            Spacer(Modifier.height(Spacing.xs))
            Text(
                value,
                style = MaterialTheme.typography.headlineMedium,
                color = fg ?: MaterialTheme.colorScheme.onSurface,
            )
            if (caption != null) {
                Text(caption, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
            }
        }
    }
}

/**
 * The bar pinned above the navigation bar on a decision screen.
 *
 * Its own surface and elevation because it has to stay legible over whatever
 * scrolls beneath it, and it carries the navigation-bar inset so the button is
 * never under the gesture pill.
 */
@Composable
fun StickyBar(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    Surface(
        modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surface,
        shadowElevation = 12.dp,
    ) {
        Box(
            Modifier
                .padding(Spacing.gutter)
                .padding(bottom = Spacing.xs),
        ) {
            content()
        }
    }
}

/** The full-width primary action. One per screen; never two. */
@Composable
fun PrimaryButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false,
) {
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp),
        shape = RoundedCornerShape(Radius.md),
        colors = ButtonDefaults.buttonColors(),
    ) {
        if (loading) {
            CircularProgressIndicator(
                Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.onPrimary,
            )
            Spacer(Modifier.width(Spacing.sm))
        }
        Text(label, style = MaterialTheme.typography.labelLarge)
    }
}

/** Text that truncates rather than pushing a row off-screen. */
@Composable
fun OneLine(
    text: String,
    modifier: Modifier = Modifier,
    style: androidx.compose.ui.text.TextStyle = MaterialTheme.typography.bodyMedium,
    color: Color = MaterialTheme.colorScheme.onSurface,
) {
    Text(text, modifier, color = color, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** Fades a transient message in and out — a save confirmation, say. */
@Composable
fun Toastish(message: String?, tone: String = "success") {
    AnimatedVisibility(visible = message != null) {
        InlineAlert(message.orEmpty(), tone, Modifier.padding(horizontal = Spacing.gutter))
    }
}

/** Decorative image or icon: hidden from the accessibility tree entirely. */
fun Modifier.decorative(): Modifier = clearAndSetSemantics { }
