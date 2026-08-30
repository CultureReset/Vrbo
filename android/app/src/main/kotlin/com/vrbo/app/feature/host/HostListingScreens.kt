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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.DetailRow
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StatusChip
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Money
import com.vrbo.shared.model.HostListing
import com.vrbo.shared.model.RateRule

/**
 * The host's portfolio.
 *
 * Each row carries the two counts that decide whether it needs attention —
 * upcoming stays and waiting requests — so a host with twelve listings can see
 * which one to open without opening any of them.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostListingsScreen(onOpenListing: (String) -> Unit) {
    val listings = rememberLoader(
        emptyWhen = { list: List<HostListing> -> list.isEmpty() },
        emptyTitle = "No listings yet",
        emptyBody = "Add a property to start taking bookings.",
    ) { Services.host.properties() }

    Scaffold(topBar = { TopAppBar(title = { Text("Listings") }) }) { padding ->
        StateContent(
            state = listings.state.value,
            onRetry = listings::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { list ->
            LazyColumn(Modifier.fillMaxSize()) {
                items(list, key = { it.id }) { listing ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 88.dp)
                            .clickable { onOpenListing(listing.id) }
                            .padding(Spacing.gutter),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        AsyncImage(
                            model = listing.photo,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(64.dp)
                                .clip(RoundedCornerShape(Radius.sm))
                                .background(MaterialTheme.colorScheme.surfaceVariant),
                        )

                        Spacer(Modifier.width(Spacing.md))

                        Column(Modifier.weight(1f)) {
                            Text(
                                listing.title,
                                style = MaterialTheme.typography.titleSmall,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                listing.property.location,
                                style = MaterialTheme.typography.bodySmall,
                                color = VrboTheme.colors.muted,
                            )
                            Spacer(Modifier.height(Spacing.xs))
                            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.xs)) {
                                StatusChip(
                                    if (listing.isPublished) "Live" else "Draft",
                                    if (listing.isPublished) "success" else "neutral",
                                )
                                if (listing.pending > 0) {
                                    StatusChip("${listing.pending} waiting", "warning")
                                }
                                if (listing.upcoming > 0) {
                                    StatusChip("${listing.upcoming} upcoming", "info")
                                }
                            }
                        }

                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
                    }
                    Divider()
                }
            }
        }
    }
}

/**
 * The listing editor.
 *
 * A hub rather than a single long form. Everything a host might change lives
 * behind a labelled row, and the four fields they change *often* — title,
 * headline, base rate, cleaning fee — are editable inline. A phone form with
 * forty fields is a form nobody finishes.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostListingEditorScreen(
    propertyId: String,
    onBack: () -> Unit,
    onOpenCalendar: () -> Unit,
    onOpenRates: () -> Unit,
    onPreview: () -> Unit,
) {
    val listing = rememberLoader(propertyId) { Services.host.property(propertyId) }
    val save = rememberAction()
    val publish = rememberAction()

    var title by remember { mutableStateOf("") }
    var headline by remember { mutableStateOf("") }
    var baseRate by remember { mutableStateOf("") }
    var cleaningFee by remember { mutableStateOf("") }
    var loaded by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }

    listing.value?.let { detail ->
        if (!loaded) {
            title = detail.title
            headline = detail.headline
            baseRate = (detail.baseNightlyRate / 100).toString()
            cleaningFee = (detail.cleaningFee / 100).toString()
            loaded = true
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Edit listing") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = { TextButton(onClick = onPreview) { Text("Preview") } },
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
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .imePadding(),
            ) {
                AsyncImage(
                    model = detail.photos.firstOrNull()?.url,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(160.dp)
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                )

                Column(Modifier.padding(Spacing.gutter)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StatusChip(
                            if (detail.status == "published") "Live" else detail.status.replaceFirstChar { it.uppercase() },
                            if (detail.status == "published") "success" else "neutral",
                        )
                        Spacer(Modifier.weight(1f))
                        Text(
                            detail.reference,
                            style = MaterialTheme.typography.labelSmall,
                            color = VrboTheme.colors.subtle,
                        )
                    }

                    Spacer(Modifier.height(Spacing.lg))

                    OutlinedTextField(
                        value = title,
                        onValueChange = { title = it; saved = false },
                        label = { Text("Title") },
                        supportingText = { Text("${title.length}/80 — this is the headline in search") },
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Spacer(Modifier.height(Spacing.md))

                    OutlinedTextField(
                        value = headline,
                        onValueChange = { headline = it; saved = false },
                        label = { Text("Headline") },
                        supportingText = { Text("The one line under the title.") },
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Spacer(Modifier.height(Spacing.md))

                    Row(horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                        OutlinedTextField(
                            value = baseRate,
                            onValueChange = { baseRate = it.filter(Char::isDigit); saved = false },
                            label = { Text("Base rate") },
                            prefix = { Text("$") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = cleaningFee,
                            onValueChange = { cleaningFee = it.filter(Char::isDigit); saved = false },
                            label = { Text("Cleaning fee") },
                            prefix = { Text("$") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(1f),
                        )
                    }

                    save.error?.let {
                        Spacer(Modifier.height(Spacing.md))
                        InlineAlert(it)
                    }
                    if (saved) {
                        Spacer(Modifier.height(Spacing.md))
                        InlineAlert("Saved.", tone = "success")
                    }

                    Spacer(Modifier.height(Spacing.lg))

                    PrimaryButton(
                        label = "Save changes",
                        onClick = {
                            save.run(onDone = { saved = true; listing.refresh() }) {
                                Services.host.updateProperty(
                                    propertyId,
                                    mapOf(
                                        "title" to title.trim(),
                                        "headline" to headline.trim(),
                                        // Dollars in the field, minor units on
                                        // the wire — converted exactly once.
                                        "baseNightlyRate" to baseRate.toIntOrNull()?.times(100),
                                        "cleaningFee" to cleaningFee.toIntOrNull()?.times(100),
                                    ),
                                )
                            }
                        },
                        loading = save.busy,
                    )
                }

                Divider()

                Column {
                    EditorRow("Calendar & availability", "Rates, blocks and minimum stays", onOpenCalendar)
                    EditorRow("Pricing rules", "Seasonal rates and length-of-stay discounts", onOpenRates)
                    EditorRow("Photos", "${detail.photos.size} photos", {})
                    EditorRow("Amenities", "${detail.amenities.size} selected", {})
                    EditorRow("House rules", "Check-in, pets, smoking, events", {})
                    EditorRow("Stay rules", "Minimum stay, notice, booking window", {})
                    EditorRow("Fees & taxes", "${detail.fees.size} fees · ${detail.taxes.size} taxes", {})
                    EditorRow("Channels", "Sync with other calendars", {})
                }

                Divider()

                Column(Modifier.padding(Spacing.gutter)) {
                    publish.error?.let {
                        InlineAlert(it)
                        Spacer(Modifier.height(Spacing.sm))
                    }
                    OutlinedButton(
                        onClick = {
                            publish.run(onDone = { listing.refresh() }) {
                                if (detail.status == "published") Services.host.unpublish(propertyId)
                                else Services.host.publish(propertyId)
                            }
                        },
                        enabled = !publish.busy,
                        modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                    ) {
                        Text(if (detail.status == "published") "Unpublish this listing" else "Publish this listing")
                    }
                    Spacer(Modifier.height(Spacing.xxl))
                }
            }
        }
    }
}

@Composable
private fun EditorRow(title: String, subtitle: String, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 60.dp)
            .clickable(onClick = onClick)
            .padding(horizontal = Spacing.gutter, vertical = Spacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
    }
}

/**
 * Pricing rules.
 *
 * The rules that layer over the base rate, in priority order — because that
 * order is *why* a given night costs what it does, and a host debugging a
 * price needs to see the stack rather than the result.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HostRatesScreen(propertyId: String, onBack: () -> Unit) {
    val rules = rememberLoader(
        propertyId,
        emptyWhen = { list: List<RateRule> -> list.isEmpty() },
        emptyTitle = "No pricing rules",
        emptyBody = "Every night uses the base rate. Add a rule for weekends or a season.",
    ) { Services.host.rateRules(propertyId) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Pricing rules") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = rules.state.value,
            onRetry = rules::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { list ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.md),
            ) {
                item("explainer") {
                    Text(
                        "Rules apply in priority order — the highest priority that matches a night sets its rate.",
                        style = MaterialTheme.typography.bodySmall,
                        color = VrboTheme.colors.muted,
                    )
                }

                items(list, key = { it.id }) { rule ->
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(rule.name, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                            StatusChip(if (rule.enabled) "On" else "Off", if (rule.enabled) "success" else "neutral")
                        }
                        DetailRow(
                            rule.kind.replace('_', ' ').replaceFirstChar { it.uppercase() },
                            Money.format(rule.amount, cents = false),
                            caption = listOfNotNull(
                                rule.startsOn?.let { "from $it" },
                                rule.endsOn?.let { "to $it" },
                                rule.minNights?.let { "min $it nights" },
                                "priority ${rule.priority}",
                            ).joinToString(" · "),
                        )
                        Divider()
                    }
                }
            }
        }
    }
}
