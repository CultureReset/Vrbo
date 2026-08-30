package com.vrbo.app.feature.account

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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.RateReview
import androidx.compose.material.icons.outlined.Settings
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.BuildConfig
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.components.StatusChip
import com.vrbo.app.ui.components.VrboCard
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.model.PendingReview
import com.vrbo.shared.model.Session

/**
 * Account.
 *
 * Also the door to the host area and to a cleaner's job list. Neither gets a
 * permanent tab: most people are neither, and a tab they can never use is dead
 * weight in a bar that only holds five.
 *
 * Reviews you owe are surfaced here rather than nagged for elsewhere. A prompt
 * on the home screen is an interruption; a card on the account screen is a
 * to-do list you chose to look at.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccountScreen(
    isHost: Boolean,
    onSignIn: () -> Unit,
    onSignUp: () -> Unit,
    onEditProfile: () -> Unit,
    onSettings: () -> Unit,
    onOpenHost: () -> Unit,
    onStartHosting: () -> Unit,
    onOpenMyJobs: () -> Unit,
    onWriteReview: (String) -> Unit,
) {
    val session = rememberLoader { Services.auth.session() }
    val pending = rememberLoader { runCatching { Services.reviews.pending() }.getOrDefault(emptyList()) }

    val user = session.value?.user

    Scaffold(topBar = { TopAppBar(title = { Text("Account") }) }) { padding ->
        LazyColumn(
            Modifier
                .fillMaxSize()
                .padding(padding),
            contentPadding = PaddingValues(bottom = Spacing.xxl),
        ) {
            item("identity") {
                if (user == null) {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Sign in to get started", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.xs))
                        Text(
                            "Book places, message hosts and keep your trips in one place.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = VrboTheme.colors.muted,
                        )
                        Spacer(Modifier.height(Spacing.lg))
                        PrimaryButton("Sign in", onSignIn)
                        Spacer(Modifier.height(Spacing.sm))
                        OutlinedButton(
                            onClick = onSignUp,
                            modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.touchTarget),
                        ) { Text("Create an account") }
                    }
                } else {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable(onClick = onEditProfile)
                            .padding(Spacing.gutter),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            Modifier
                                .size(56.dp)
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.primaryContainer),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (user.avatarUrl != null) {
                                AsyncImage(
                                    model = user.avatarUrl,
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize(),
                                )
                            } else {
                                Text(user.initials, style = MaterialTheme.typography.titleMedium)
                            }
                        }

                        Spacer(Modifier.width(Spacing.md))

                        Column(Modifier.weight(1f)) {
                            Text(user.fullName, style = MaterialTheme.typography.titleMedium)
                            Text(
                                user.email,
                                style = MaterialTheme.typography.bodySmall,
                                color = VrboTheme.colors.muted,
                            )
                            if (user.identityVerified) {
                                Spacer(Modifier.height(Spacing.xs))
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Filled.CheckCircle,
                                        contentDescription = null,
                                        tint = VrboTheme.colors.success,
                                        modifier = Modifier.size(14.dp),
                                    )
                                    Spacer(Modifier.width(Spacing.xs))
                                    Text(
                                        "Identity verified",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = VrboTheme.colors.success,
                                    )
                                }
                            }
                        }

                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
                    }
                }
                Divider()
            }

            // Reviews you owe — offered, not nagged.
            val owed = pending.value.orEmpty()
            if (owed.isNotEmpty()) {
                item("pending-header") {
                    Column(Modifier.padding(Spacing.gutter)) {
                        Text("Reviews to write", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(Spacing.xs))
                        Text(
                            "Hosts see these after you post.",
                            style = MaterialTheme.typography.bodySmall,
                            color = VrboTheme.colors.muted,
                        )
                        Spacer(Modifier.height(Spacing.md))
                    }
                }
                items(owed, key = { it.bookingId }) { review ->
                    PendingReviewCard(review) { onWriteReview(review.bookingId) }
                }
                item("pending-divider") {
                    Spacer(Modifier.height(Spacing.md))
                    Divider()
                }
            }

            item("hosting") {
                Column {
                    if (isHost) {
                        AccountRow(Icons.Outlined.Home, "Host dashboard", "Your listings, calendar and earnings", onOpenHost)
                    } else if (user != null) {
                        AccountRow(Icons.Outlined.Home, "List your place", "Earn from a property you own", onStartHosting)
                    }

                    if (isHost) {
                        AccountRow(
                            Icons.Outlined.CleaningServices,
                            "My cleaning jobs",
                            "What you're scheduled to turn over",
                            onOpenMyJobs,
                        )
                    }
                    Divider()
                }
            }

            item("settings") {
                Column {
                    if (user != null) {
                        AccountRow(Icons.Outlined.Person, "Personal details", "Name, phone, currency", onEditProfile)
                    }
                    AccountRow(Icons.Outlined.Settings, "Settings", "Notifications, privacy, sign out", onSettings)
                    Divider()
                }
            }

            item("version") {
                Text(
                    "Vrbo replica ${BuildConfig.VERSION_NAME}",
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.subtle,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(Spacing.xl),
                )
            }
        }
    }
}

@Composable
private fun PendingReviewCard(review: PendingReview, onClick: () -> Unit) {
    VrboCard(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = Spacing.gutter, vertical = Spacing.xs),
        onClick = onClick,
    ) {
        Row(Modifier.padding(Spacing.md), verticalAlignment = Alignment.CenterVertically) {
            AsyncImage(
                model = review.photo,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(52.dp)
                    .clip(RoundedCornerShape(Radius.sm))
                    .background(MaterialTheme.colorScheme.surfaceVariant),
            )
            Spacer(Modifier.width(Spacing.md))
            Column(Modifier.weight(1f)) {
                Text(review.propertyTitle, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                Text(
                    // A soft deadline is information; a countdown clock is
                    // pressure. This one is stated once and not repeated.
                    if (review.daysLeft > 0) "${review.daysLeft} days left to review" else "Review window closing",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (review.daysLeft <= 3) VrboTheme.colors.warning else VrboTheme.colors.muted,
                )
            }
            Icon(Icons.Outlined.RateReview, contentDescription = null)
        }
    }
}

@Composable
private fun AccountRow(icon: ImageVector, title: String, subtitle: String?, onClick: () -> Unit) {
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
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
    }
}

/** Personal details. Every field is optional except the name. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditProfileScreen(onBack: () -> Unit) {
    val session = rememberLoader { Services.auth.session() }
    val save = rememberAction()

    var firstName by remember { mutableStateOf("") }
    var lastName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var loaded by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }

    val user = session.value?.user
    if (user != null && !loaded) {
        firstName = user.firstName
        lastName = user.lastName
        phone = user.phone.orEmpty()
        loaded = true
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Personal details") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(Spacing.gutter),
        ) {
            OutlinedTextField(
                value = firstName,
                onValueChange = { firstName = it; saved = false },
                label = { Text("First name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(Spacing.md))
            OutlinedTextField(
                value = lastName,
                onValueChange = { lastName = it; saved = false },
                label = { Text("Last name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(Spacing.md))
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it; saved = false },
                label = { Text("Phone") },
                singleLine = true,
                supportingText = { Text("Hosts use this to reach you about a stay.") },
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(Spacing.md))
            OutlinedTextField(
                value = user?.email.orEmpty(),
                onValueChange = {},
                label = { Text("Email") },
                enabled = false,
                // Changing an email is an identity change with a verification
                // flow behind it, not a text field.
                supportingText = { Text("Contact support to change this.") },
                modifier = Modifier.fillMaxWidth(),
            )

            save.error?.let {
                Spacer(Modifier.height(Spacing.md))
                InlineAlert(it)
            }
            if (saved) {
                Spacer(Modifier.height(Spacing.md))
                InlineAlert("Saved.", tone = "success")
            }

            Spacer(Modifier.height(Spacing.xl))
            PrimaryButton(
                label = "Save changes",
                onClick = {
                    save.run(onDone = { saved = true; session.refresh() }) {
                        Services.auth.updateProfile(
                            firstName = firstName.trim(),
                            lastName = lastName.trim(),
                            phone = phone.trim().ifBlank { null },
                        )
                    }
                },
                enabled = firstName.isNotBlank() && lastName.isNotBlank(),
                loading = save.busy,
            )
        }
    }
}

/** Settings, and the sign-out that has to work even when the network does not. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(onBack: () -> Unit, onSignedOut: () -> Unit) {
    var confirmSignOut by remember { mutableStateOf(false) }
    val signOut = rememberAction()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Settings") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState()),
        ) {
            Column(Modifier.padding(Spacing.gutter)) {
                Text("Payments", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(Spacing.sm))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "This build runs on the simulated processor — no card is charged.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = VrboTheme.colors.muted,
                        modifier = Modifier.weight(1f),
                    )
                    StatusChip("Simulated", "info")
                }
            }
            Divider()

            Column(Modifier.padding(Spacing.gutter)) {
                Text("API", style = MaterialTheme.typography.headlineSmall)
                Spacer(Modifier.height(Spacing.xs))
                Text(
                    BuildConfig.API_BASE_URL,
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.muted,
                )
            }
            Divider()

            if (Services.api.token != null) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 64.dp)
                        .clickable { confirmSignOut = true }
                        .padding(Spacing.gutter),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.Logout,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.error,
                    )
                    Spacer(Modifier.width(Spacing.md))
                    Text("Sign out", color = MaterialTheme.colorScheme.error)
                }
            }
        }
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("Sign out?") },
            text = { Text("You'll need to sign in again to see your trips and messages.") },
            confirmButton = {
                TextButton(
                    onClick = {
                        signOut.run(onDone = { confirmSignOut = false; onSignedOut() }) {
                            // Clears the local token whether or not the call
                            // reaches the server — otherwise sign-out fails
                            // exactly when someone most wants it to work.
                            Services.auth.signOut()
                            Services.persistToken(null)
                        }
                    },
                ) { Text("Sign out", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text("Stay signed in") } },
        )
    }
}
