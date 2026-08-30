package com.vrbo.app.feature.saved

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.feature.auth.SignInPrompt
import com.vrbo.app.ui.components.OneLine
import com.vrbo.app.ui.components.PropertyCard
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.model.PropertySummary
import com.vrbo.shared.model.Wishlist
import com.vrbo.shared.state.SearchFilters

/**
 * Wishlists.
 *
 * A two-column grid of cover photos rather than a list, because a wishlist is
 * remembered visually — "the one with the blue door" — and a list of names is
 * how people lose track of what they saved.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SavedScreen(
    onOpenWishlist: (String) -> Unit,
    onOpenListing: (String) -> Unit,
    onSignIn: () -> Unit,
    onExplore: () -> Unit,
) {
    if (Services.api.token == null) {
        SignInPrompt(
            "Save the places you like",
            "Sign in to keep a list of the places you're considering — they'll be here on every device.",
            onSignIn,
        )
        return
    }

    var creating by remember { mutableStateOf(false) }
    val create = rememberAction()

    val wishlists = rememberLoader(
        emptyWhen = { list: List<Wishlist> -> list.isEmpty() },
        emptyTitle = "Nothing saved yet",
        emptyBody = "Tap the heart on a place you like and it'll be waiting here.",
    ) { Services.wishlists.all() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Saved") },
                actions = {
                    IconButton(onClick = { creating = true }) {
                        Icon(Icons.Filled.Add, contentDescription = "Create a wishlist")
                    }
                },
            )
        },
    ) { padding ->
        StateContent(
            state = wishlists.state.value,
            onRetry = wishlists::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            emptyAction = { OutlinedButton(onClick = onExplore) { Text("Start exploring") } },
        ) { lists ->
            LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                contentPadding = PaddingValues(Spacing.gutter),
                horizontalArrangement = Arrangement.spacedBy(Spacing.md),
                verticalArrangement = Arrangement.spacedBy(Spacing.lg),
            ) {
                items(lists, key = { it.id }) { list ->
                    WishlistTile(list) { onOpenWishlist(list.id) }
                }
            }
        }
    }

    if (creating) {
        var name by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { creating = false },
            title = { Text("New wishlist") },
            text = {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Name") },
                    singleLine = true,
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        create.run(onDone = { creating = false; wishlists.refresh() }) {
                            Services.wishlists.create(name.trim())
                        }
                    },
                    enabled = name.isNotBlank() && !create.busy,
                ) { Text("Create") }
            },
            dismissButton = { TextButton(onClick = { creating = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun WishlistTile(wishlist: Wishlist, onClick: () -> Unit) {
    Column(Modifier.clickable(onClick = onClick)) {
        AsyncImage(
            model = wishlist.coverPhoto,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .clip(RoundedCornerShape(Radius.md))
                .background(MaterialTheme.colorScheme.surfaceVariant),
        )
        Spacer(Modifier.height(Spacing.sm))
        OneLine(wishlist.name, style = MaterialTheme.typography.titleSmall)
        Text(
            if (wishlist.itemCount == 1) "1 saved" else "${wishlist.itemCount} saved",
            style = MaterialTheme.typography.bodySmall,
            color = VrboTheme.colors.muted,
        )
    }
}

/**
 * One wishlist.
 *
 * Reuses the search card, so a saved listing looks the same everywhere it
 * appears — including the heart, which un-saves in place rather than sending
 * anyone back to the listing to do it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WishlistScreen(
    wishlistId: String,
    onBack: () -> Unit,
    onOpenListing: (String) -> Unit,
) {
    val toggle = rememberAction()

    // No dedicated "listings in a wishlist" endpoint, so the ids on the list
    // are resolved through search. One request rather than N.
    val data = rememberLoader(
        wishlistId,
        emptyWhen = { pair: Pair<Wishlist?, List<PropertySummary>> -> pair.second.isEmpty() },
        emptyTitle = "Nothing here yet",
        emptyBody = "Save a place and it'll show up in this list.",
    ) {
        val list = Services.wishlists.all().firstOrNull { it.id == wishlistId }
        val ids = list?.propertyIds.orEmpty().toSet()
        val properties = if (ids.isEmpty()) {
            emptyList()
        } else {
            Services.search.search(SearchFilters(), limit = 100)
                .results.map { it.property }.filter { it.id in ids }
        }
        list to properties
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(data.value?.first?.name ?: "Wishlist") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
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
        ) { (_, properties) ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.xl),
            ) {
                items(properties, key = { it.id }) { property ->
                    PropertyCard(
                        property = property,
                        saved = true,
                        onClick = { onOpenListing(property.id) },
                        onToggleSave = {
                            toggle.run(onDone = { data.refresh() }) {
                                Services.wishlists.toggle(property.id, wishlistId)
                            }
                        },
                    )
                }
            }
        }
    }
}
