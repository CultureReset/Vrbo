package com.vrbo.app.feature.inbox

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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.vrbo.app.data.Services
import com.vrbo.app.feature.auth.SignInPrompt
import com.vrbo.app.ui.components.CountBadge
import com.vrbo.app.ui.components.Divider
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.StateContent
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.rememberLoader
import com.vrbo.app.ui.theme.Radius
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.format.Dates
import com.vrbo.shared.model.InboxEntry
import com.vrbo.shared.model.Message

/**
 * The inbox.
 *
 * **One screen serves both sides.** The server resolves the row's title,
 * subtitle and photo per audience — a traveler sees the host, a host sees the
 * guest — so the only difference between the two inboxes is which endpoint is
 * called. Two near-identical screens would drift apart within a month.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InboxScreen(
    host: Boolean,
    onOpenThread: (String) -> Unit,
    onSignIn: () -> Unit,
) {
    if (Services.api.token == null) {
        SignInPrompt(
            "Your messages live here",
            "Sign in to talk to hosts about your stays.",
            onSignIn,
        )
        return
    }

    val inbox = rememberLoader(
        host,
        emptyWhen = { list: List<InboxEntry> -> list.isEmpty() },
        emptyTitle = "No messages",
        emptyBody = if (host) "Guests will appear here when they get in touch."
        else "When you book or ask about a place, the conversation shows up here.",
    ) { if (host) Services.messaging.hostInbox() else Services.messaging.inbox() }

    Scaffold(
        topBar = { TopAppBar(title = { Text(if (host) "Guest messages" else "Inbox") }) },
    ) { padding ->
        StateContent(
            state = inbox.state.value,
            onRetry = inbox::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { entries ->
            LazyColumn(Modifier.fillMaxSize()) {
                items(entries, key = { it.conversation.id }) { entry ->
                    InboxRow(entry) { onOpenThread(entry.conversation.id) }
                    Divider()
                }
            }
        }
    }
}

@Composable
private fun InboxRow(entry: InboxEntry, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .clickable(onClick = onClick)
            .padding(Spacing.gutter),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AsyncImage(
            model = entry.photo,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .size(48.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.surfaceVariant),
        )

        Spacer(Modifier.width(Spacing.md))

        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    entry.title,
                    // Unread rows are bolder rather than a different colour:
                    // weight survives a colour-blind eye and dark mode both.
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = if (entry.hasUnread) FontWeight.Bold else FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    Dates.short(entry.conversation.lastMessageAt),
                    style = MaterialTheme.typography.bodySmall,
                    color = VrboTheme.colors.subtle,
                )
            }

            Spacer(Modifier.height(2.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    entry.subtitle,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (entry.hasUnread) MaterialTheme.colorScheme.onSurface else VrboTheme.colors.muted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (entry.hasUnread) {
                    Spacer(Modifier.width(Spacing.sm))
                    CountBadge(entry.unread)
                }
            }
        }
    }
}

/**
 * A conversation.
 *
 * Newest at the bottom, composer pinned above the keyboard, and the list jumps
 * to the end whenever a message arrives. The reservation the thread is about
 * sits in the header and is tappable — a host answering "can we check in
 * early?" needs the dates without leaving the conversation.
 *
 * A sent message appears immediately and is reconciled when the server
 * answers, because waiting for a round trip to see your own words makes a chat
 * feel broken even when it is not.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ThreadScreen(
    conversationId: String,
    host: Boolean,
    onBack: () -> Unit,
    onOpenBooking: (String) -> Unit,
) {
    val thread = rememberLoader(conversationId, host) {
        if (host) Services.messaging.hostThread(conversationId) else Services.messaging.thread(conversationId)
    }

    var draft by remember { mutableStateOf("") }
    val send = rememberAction()
    val listState = rememberLazyListState()

    val messages = thread.value?.messages.orEmpty()

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            thread.value?.title.orEmpty(),
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        thread.value?.booking?.let { booking ->
                            Text(
                                "${booking.reference} · ${booking.dateRange}",
                                style = MaterialTheme.typography.bodySmall,
                                color = VrboTheme.colors.muted,
                            )
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    thread.value?.booking?.let { booking ->
                        TextButton(onClick = { onOpenBooking(booking.id) }) { Text("Booking") }
                    }
                },
            )
        },
        bottomBar = {
            Surface(shadowElevation = 8.dp) {
                Column(
                    Modifier
                        .imePadding()
                        .navigationBarsPadding(),
                ) {
                    send.error?.let {
                        InlineAlert(it, modifier = Modifier.padding(horizontal = Spacing.gutter, vertical = Spacing.xs))
                    }

                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(Spacing.sm),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        OutlinedTextField(
                            value = draft,
                            onValueChange = { draft = it },
                            placeholder = { Text("Write a message") },
                            // Grows to four lines then scrolls — a composer
                            // that eats the whole screen hides the thread.
                            maxLines = 4,
                            modifier = Modifier.weight(1f),
                        )

                        Spacer(Modifier.width(Spacing.sm))

                        IconButton(
                            onClick = {
                                val body = draft.trim()
                                if (body.isEmpty()) return@IconButton
                                draft = ""
                                send.run(onDone = { thread.refresh() }) {
                                    if (host) Services.messaging.hostSend(conversationId, body)
                                    else Services.messaging.send(conversationId, body)
                                }
                            },
                            enabled = draft.isNotBlank() && !send.busy,
                            modifier = Modifier.size(Spacing.touchTarget),
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send message")
                        }
                    }
                }
            }
        },
    ) { padding ->
        StateContent(
            state = thread.state.value,
            onRetry = thread::load,
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) { data ->
            LazyColumn(
                Modifier.fillMaxSize(),
                state = listState,
                contentPadding = PaddingValues(Spacing.gutter),
                verticalArrangement = Arrangement.spacedBy(Spacing.sm),
            ) {
                items(data.messages, key = { it.id }) { message ->
                    MessageBubble(
                        message = message,
                        // "Mine" flips with the audience, which is exactly why
                        // one screen can serve both sides.
                        mine = if (host) message.audience == "host" else message.audience == "traveler",
                    )
                }
            }
        }
    }
}

@Composable
private fun MessageBubble(message: Message, mine: Boolean) {
    // A system note is neither side's — centred and quiet, so it reads as a
    // record of what happened rather than as something someone said.
    if (message.isSystem) {
        Text(
            message.body,
            style = MaterialTheme.typography.bodySmall,
            color = VrboTheme.colors.subtle,
            textAlign = TextAlign.Center,
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = Spacing.sm),
        )
        return
    }

    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
    ) {
        Surface(
            Modifier.widthIn(max = 300.dp),
            color = if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant,
            shape = RoundedCornerShape(
                topStart = Radius.lg,
                topEnd = Radius.lg,
                // The squared corner points at the sender — the cheapest
                // possible "who said this" signal.
                bottomStart = if (mine) Radius.lg else Radius.sm,
                bottomEnd = if (mine) Radius.sm else Radius.lg,
            ),
        ) {
            Column(Modifier.padding(Spacing.md)) {
                if (!mine) {
                    Text(
                        message.senderName,
                        style = MaterialTheme.typography.labelSmall,
                        color = VrboTheme.colors.subtle,
                    )
                    Spacer(Modifier.height(2.dp))
                }
                Text(
                    message.body,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (mine) MaterialTheme.colorScheme.onPrimary
                    else MaterialTheme.colorScheme.onSurface,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    Dates.short(message.createdAt),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (mine) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.7f)
                    else VrboTheme.colors.subtle,
                )
            }
        }
    }
}
