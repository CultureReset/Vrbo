package com.vrbo.app.feature.search

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.ChipRail
import com.vrbo.app.ui.components.CountBadge
import com.vrbo.app.ui.components.DateSummaryStrip
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.FilterPill
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.PropertyCard
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.components.StayCalendar
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.model.Guests
import com.vrbo.shared.model.SearchPage
import com.vrbo.shared.state.DateSelection
import com.vrbo.shared.state.SearchFilters

/**
 * Search.
 *
 * The screen is driven entirely by one [SearchFilters] value. Changing it is
 * the loader's key, so every control — the query, a chip, the sort, the date
 * picker — re-runs the search by the same path. There is no "apply" plumbing
 * and no way for the chip row to disagree with what was actually searched.
 *
 * Filters are edited in a **copy** inside the sheet. Cancel discards it by not
 * assigning, so there is no undo logic anywhere in the file.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchScreen(
    initialQuery: String,
    onOpenListing: (id: String, checkIn: String?, checkOut: String?, adults: Int) -> Unit,
    onBack: () -> Unit,
) {
    var filters by remember { mutableStateOf(SearchFilters(destination = initialQuery)) }
    var query by remember { mutableStateOf(initialQuery) }
    var showFilters by remember { mutableStateOf(false) }
    var showDates by remember { mutableStateOf(false) }
    var showGuests by remember { mutableStateOf(false) }
    var showSort by remember { mutableStateOf(false) }

    val focus = remember { FocusRequester() }

    val results = rememberLoader(
        filters,
        emptyWhen = { page: SearchPage -> page.results.isEmpty() },
        emptyTitle = "No places match",
        emptyBody = "Try widening the dates, or clearing a filter or two.",
    ) { Services.search.search(filters, limit = 30) }

    Scaffold(
        topBar = {
            Column {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Spacing.sm, vertical = Spacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }

                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = { Text("Where to?") },
                        singleLine = true,
                        leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                        trailingIcon = {
                            if (query.isNotEmpty()) {
                                IconButton(onClick = {
                                    query = ""
                                    filters = filters.copy(destination = "")
                                }) {
                                    Icon(Icons.Filled.Close, contentDescription = "Clear search")
                                }
                            }
                        },
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(
                            // Search runs on submit, not on every keystroke: a
                            // request per character is a request per character.
                            onSearch = { filters = filters.copy(destination = query.trim()) },
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .focusRequester(focus),
                    )
                }

                // The three things that live in the search bar, always visible.
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Spacing.gutter),
                    horizontalArrangement = Arrangement.spacedBy(Spacing.sm),
                ) {
                    FilterPill(
                        label = if (filters.hasDates) Dates.range(filters.checkIn, filters.checkOut) else "Any week",
                        selected = filters.hasDates,
                        onClick = { showDates = true },
                        modifier = Modifier.weight(1f),
                    )
                    FilterPill(
                        label = filters.guests.label,
                        selected = filters.guests.counted != 2,
                        onClick = { showGuests = true },
                        modifier = Modifier.weight(1f),
                    )
                    FilterPill(
                        label = "Filters",
                        selected = filters.hasFilters,
                        onClick = { showFilters = true },
                        trailing = {
                            if (filters.activeCount > 0) CountBadge(filters.activeCount)
                            else Icon(Icons.Outlined.Tune, contentDescription = null, Modifier.size(16.dp))
                        },
                    )
                }

                // The removable chips, only when there is something to remove.
                if (filters.hasFilters) {
                    Spacer(Modifier.height(Spacing.sm))
                    val chips = filters.activeChips()
                    ChipRail(chips, key = { it.key }) { chip ->
                        FilterPill(
                            label = chip.label,
                            selected = true,
                            onClick = { filters = chip.remove() },
                            trailing = { Icon(Icons.Filled.Close, contentDescription = "Remove", Modifier.size(14.dp)) },
                        )
                    }
                }

                Spacer(Modifier.height(Spacing.sm))
                Divider()
            }
        },
    ) { padding ->
        StateContent(
            state = results.state.value,
            onRetry = results::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            emptyAction = {
                if (filters.hasFilters) {
                    TextButton(onClick = { filters = filters.clearFilters() }) { Text("Clear filters") }
                }
            },
        ) { page ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.xl),
            ) {
                item("count") {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (page.total == 1) "1 place" else "${page.total} places",
                            style = MaterialTheme.typography.bodyMedium,
                            color = VrboTheme.colors.muted,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = { showSort = true }) {
                            Text(SearchFilters.sortOptions.first { it.first == filters.sort }.second)
                        }
                    }
                }

                items(page.results.size, key = { page.results[it].property.id }) { index ->
                    val result = page.results[index]
                    PropertyCard(
                        property = result.property,
                        quote = result.quote,
                        onClick = {
                            onOpenListing(
                                result.property.id,
                                filters.checkIn,
                                filters.checkOut,
                                filters.guests.adults,
                            )
                        },
                    )
                }
            }
        }
    }

    // --- Sheets ------------------------------------------------------------

    if (showDates) {
        ModalBottomSheet(
            onDismissRequest = { showDates = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        ) {
            var selection by remember {
                mutableStateOf(DateSelection(Dates.parse(filters.checkIn), Dates.parse(filters.checkOut)))
            }

            Column(Modifier.fillMaxSize()) {
                DateSummaryStrip(selection, onClear = { selection = selection.clear() })
                Divider()
                StayCalendar(
                    selection = selection,
                    onSelect = { selection = it },
                    modifier = Modifier.weight(1f),
                )
                Divider()
                Box(Modifier.padding(Spacing.gutter)) {
                    PrimaryButton(
                        label = if (selection.isComplete) "Apply dates" else "Skip dates",
                        onClick = {
                            val (checkIn, checkOut) = selection.toIso()
                            filters = filters.copy(checkIn = checkIn, checkOut = checkOut)
                            showDates = false
                        },
                    )
                }
            }
        }
    }

    if (showGuests) {
        ModalBottomSheet(onDismissRequest = { showGuests = false }) {
            var guests by remember { mutableStateOf(filters.guests) }

            Column(Modifier.padding(horizontal = Spacing.gutter).padding(bottom = Spacing.xl)) {
                Text("Guests", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(Spacing.lg))

                GuestStepper("Adults", "Ages 13 or above", guests.adults, min = 1) {
                    guests = guests.copy(adults = it)
                }
                GuestStepper("Children", "Ages 2–12", guests.children) {
                    guests = guests.copy(children = it)
                }
                // Stated explicitly, because a family with a baby otherwise
                // assumes they are over the limit and does not book.
                GuestStepper("Infants", "Under 2 — don't count toward the limit", guests.infants) {
                    guests = guests.copy(infants = it)
                }
                GuestStepper("Pets", "Where the place allows them", guests.pets) {
                    guests = guests.copy(pets = it)
                }

                Spacer(Modifier.height(Spacing.lg))
                PrimaryButton("Apply", onClick = {
                    filters = filters.copy(guests = guests)
                    showGuests = false
                })
            }
        }
    }

    if (showSort) {
        ModalBottomSheet(onDismissRequest = { showSort = false }) {
            Column(Modifier.padding(bottom = Spacing.xl)) {
                Text(
                    "Sort by",
                    style = MaterialTheme.typography.headlineSmall,
                    modifier = Modifier.padding(horizontal = Spacing.gutter),
                )
                Spacer(Modifier.height(Spacing.md))
                SearchFilters.sortOptions.forEach { (value, label) ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = Spacing.touchTarget)
                            .clickable {
                                filters = filters.copy(sort = value)
                                showSort = false
                            }
                            .padding(horizontal = Spacing.gutter, vertical = Spacing.md),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                        if (filters.sort == value) {
                            Icon(
                                Icons.Filled.Check,
                                contentDescription = "Selected",
                                tint = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                }
            }
        }
    }

    if (showFilters) {
        FilterSheet(
            initial = filters,
            onDismiss = { showFilters = false },
            onApply = { filters = it; showFilters = false },
        )
    }
}

/**
 * A guest counter.
 *
 * Both buttons stay in the layout when disabled rather than disappearing —
 * a control that vanishes at zero makes the row jump and the next tap land on
 * the wrong thing.
 */
@Composable
private fun GuestStepper(
    label: String,
    caption: String,
    value: Int,
    min: Int = 0,
    max: Int = 16,
    onChange: (Int) -> Unit,
) {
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
            modifier = Modifier
                .widthIn(min = 32.dp)
                .semantics { contentDescription = "$label: $value" },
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

/**
 * The filter sheet.
 *
 * Edits a copy. Cancel is "don't assign", Apply is "assign" — which is why
 * there is no undo logic anywhere in this file.
 */
@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun FilterSheet(
    initial: SearchFilters,
    onDismiss: () -> Unit,
    onApply: (SearchFilters) -> Unit,
) {
    var draft by remember { mutableStateOf(initial) }
    val amenities = rememberLoader { Services.search.amenities() }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = Spacing.gutter, vertical = Spacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Filters", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
                TextButton(onClick = { draft = draft.clearFilters() }, enabled = draft.hasFilters) {
                    Text("Clear all")
                }
            }
            Divider()

            Column(
                Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Spacing.gutter),
            ) {
                Spacer(Modifier.height(Spacing.lg))

                Text("Price per night", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(Spacing.sm))
                // Money is minor units everywhere, so the slider works in
                // dollars and multiplies once on the way out.
                var maxDollars by remember { mutableStateOf((draft.maxPrice ?: 100_000) / 100f) }
                Text(
                    if (maxDollars >= 1000f) "Any price" else "Up to $${maxDollars.toInt()}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = VrboTheme.colors.muted,
                )
                Slider(
                    value = maxDollars,
                    onValueChange = { maxDollars = it },
                    onValueChangeFinished = {
                        draft = draft.copy(maxPrice = if (maxDollars >= 1000f) null else (maxDollars * 100).toInt())
                    },
                    valueRange = 50f..1000f,
                )

                Spacer(Modifier.height(Spacing.lg))
                Text("Bedrooms", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(Spacing.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    listOf<Int?>(null, 1, 2, 3, 4, 5).forEach { n ->
                        FilterPill(
                            label = n?.let { "$it+" } ?: "Any",
                            selected = draft.bedrooms == n,
                            onClick = { draft = draft.copy(bedrooms = n) },
                        )
                    }
                }

                Spacer(Modifier.height(Spacing.lg))
                Text("Property type", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(Spacing.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    listOf("house", "condo", "cabin", "villa").forEach { type ->
                        FilterPill(
                            label = type.replaceFirstChar { it.uppercase() },
                            selected = type in draft.propertyTypes,
                            onClick = { draft = draft.togglePropertyType(type) },
                        )
                    }
                }

                Spacer(Modifier.height(Spacing.lg))
                ToggleRow(
                    "Instant Book",
                    "Book without waiting for the host to accept",
                    draft.instantBook,
                ) { draft = draft.copy(instantBook = it) }

                ToggleRow("Pets allowed", "Bring the dog", draft.petsAllowed) {
                    draft = draft.copy(petsAllowed = it)
                }

                Spacer(Modifier.height(Spacing.lg))
                Text("Amenities", style = MaterialTheme.typography.titleMedium)
                Spacer(Modifier.height(Spacing.sm))

                val amenityList = amenities.value.orEmpty().take(24)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(Spacing.sm)) {
                    amenityList.forEach { (code, label) ->
                        FilterPill(
                            label = label,
                            selected = code in draft.amenities,
                            onClick = { draft = draft.toggleAmenity(code) },
                        )
                    }
                }

                Spacer(Modifier.height(Spacing.xxl))
            }

            Divider()
            Box(Modifier.padding(Spacing.gutter)) {
                PrimaryButton("Show places", onClick = { onApply(draft) })
            }
        }
    }
}

@Composable
private fun ToggleRow(label: String, caption: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = Spacing.touchTarget)
            .clickable { onChange(!checked) }
            .padding(vertical = Spacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleSmall)
            Text(caption, style = MaterialTheme.typography.bodySmall, color = VrboTheme.colors.muted)
        }
        // The row is the target; the switch does not steal it, which is why
        // it has no onCheckedChange of its own.
        Switch(checked = checked, onCheckedChange = null)
    }
}
