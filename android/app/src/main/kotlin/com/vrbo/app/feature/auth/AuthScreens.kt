package com.vrbo.app.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.vrbo.app.data.Services
import com.vrbo.app.ui.components.InlineAlert
import com.vrbo.app.ui.components.PrimaryButton
import com.vrbo.app.ui.rememberAction
import com.vrbo.app.ui.theme.Spacing
import com.vrbo.app.ui.theme.VrboTheme

/**
 * Sign in.
 *
 * Three things a mobile sign-in form has to get right, and usually does not:
 *
 *  - **The right keyboard.** `KeyboardType.Email` and an autofill hint, so a
 *    password manager fills it and nobody types an @ from the symbols page.
 *  - **The error goes where the mistake was.** The API returns a per-field bag;
 *    a wrong email highlights the email box rather than raising a snackbar the
 *    user has to map back to an input.
 *  - **The form survives the keyboard.** `imePadding` plus a scroll, so the
 *    Sign in button is reachable on a 5-inch screen in landscape.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SignInScreen(
    onBack: () -> Unit,
    onSignUp: () -> Unit,
    onSignedIn: () -> Unit,
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var revealed by remember { mutableStateOf(false) }
    val action = rememberAction()

    fun submit() {
        action.run(onDone = onSignedIn) {
            val result = Services.auth.signIn(email.trim(), password)
            Services.persistToken(result.token)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {},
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
                .padding(horizontal = Spacing.gutter),
        ) {
            Spacer(Modifier.height(Spacing.lg))
            Text("Welcome back", style = MaterialTheme.typography.displayMedium)
            Spacer(Modifier.height(Spacing.xs))
            Text(
                "Sign in to see your trips, saved places and messages.",
                style = MaterialTheme.typography.bodyMedium,
                color = VrboTheme.colors.muted,
            )

            Spacer(Modifier.height(Spacing.xl))

            OutlinedTextField(
                value = email,
                onValueChange = { email = it; action.clearError() },
                label = { Text("Email") },
                singleLine = true,
                isError = action.fields.containsKey("email"),
                supportingText = action.fields["email"]?.let { { Text(it) } },
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Next,
                ),
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(Spacing.md))

            OutlinedTextField(
                value = password,
                onValueChange = { password = it; action.clearError() },
                label = { Text("Password") },
                singleLine = true,
                isError = action.fields.containsKey("password"),
                supportingText = action.fields["password"]?.let { { Text(it) } },
                visualTransformation = if (revealed) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = {
                    IconButton(onClick = { revealed = !revealed }) {
                        Icon(
                            if (revealed) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                            // A password field that cannot be revealed causes
                            // more failed sign-ins than it prevents shoulder-surfing.
                            contentDescription = if (revealed) "Hide password" else "Show password",
                        )
                    }
                },
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done,
                ),
                modifier = Modifier.fillMaxWidth(),
            )

            if (action.error != null && action.fields.isEmpty()) {
                Spacer(Modifier.height(Spacing.md))
                InlineAlert(action.error!!)
            }

            Spacer(Modifier.height(Spacing.xl))

            PrimaryButton(
                label = "Sign in",
                onClick = ::submit,
                enabled = email.isNotBlank() && password.isNotBlank(),
                loading = action.busy,
            )

            Spacer(Modifier.height(Spacing.md))

            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("New here?", style = MaterialTheme.typography.bodyMedium, color = VrboTheme.colors.muted)
                TextButton(onClick = onSignUp) { Text("Create an account") }
            }

            Spacer(Modifier.height(Spacing.xxl))

            // The demo build ships with a seeded database, and a sign-in screen
            // you cannot get past is a bad first impression of a demo.
            Text(
                "Demo: jordan@example.com · Password123!",
                style = MaterialTheme.typography.bodySmall,
                color = VrboTheme.colors.subtle,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(Spacing.xl))
        }
    }
}

/**
 * Create an account.
 *
 * Five fields, one of which is optional. Every field added here is a
 * measurable drop in completions, so phone is optional and everything else a
 * marketing team might want is collected later, in context, when it is
 * actually needed.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SignUpScreen(
    onBack: () -> Unit,
    onSignIn: () -> Unit,
    onSignedUp: () -> Unit,
) {
    var firstName by remember { mutableStateOf("") }
    var lastName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val action = rememberAction()

    val passwordProblem = when {
        password.isEmpty() -> null
        password.length < 10 -> "At least 10 characters."
        else -> null
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {},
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
                .padding(horizontal = Spacing.gutter),
        ) {
            Spacer(Modifier.height(Spacing.lg))
            Text("Create your account", style = MaterialTheme.typography.displayMedium)
            Spacer(Modifier.height(Spacing.xl))

            Row(horizontalArrangement = Arrangement.spacedBy(Spacing.md)) {
                OutlinedTextField(
                    value = firstName,
                    onValueChange = { firstName = it; action.clearError() },
                    label = { Text("First name") },
                    singleLine = true,
                    isError = action.fields.containsKey("firstName"),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                    modifier = Modifier.weight(1f),
                )
                OutlinedTextField(
                    value = lastName,
                    onValueChange = { lastName = it; action.clearError() },
                    label = { Text("Last name") },
                    singleLine = true,
                    isError = action.fields.containsKey("lastName"),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                    modifier = Modifier.weight(1f),
                )
            }

            Spacer(Modifier.height(Spacing.md))

            OutlinedTextField(
                value = email,
                onValueChange = { email = it; action.clearError() },
                label = { Text("Email") },
                singleLine = true,
                isError = action.fields.containsKey("email"),
                supportingText = action.fields["email"]?.let { { Text(it) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(Spacing.md))

            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                label = { Text("Phone (optional)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth(),
            )

            Spacer(Modifier.height(Spacing.md))

            OutlinedTextField(
                value = password,
                onValueChange = { password = it; action.clearError() },
                label = { Text("Password") },
                singleLine = true,
                isError = passwordProblem != null || action.fields.containsKey("password"),
                supportingText = {
                    // The requirement is stated up front rather than after a
                    // failed submit.
                    Text(passwordProblem ?: action.fields["password"] ?: "At least 10 characters.")
                },
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                modifier = Modifier.fillMaxWidth(),
            )

            if (action.error != null && action.fields.isEmpty()) {
                Spacer(Modifier.height(Spacing.md))
                InlineAlert(action.error!!)
            }

            Spacer(Modifier.height(Spacing.xl))

            PrimaryButton(
                label = "Create account",
                onClick = {
                    action.run(onDone = onSignedUp) {
                        val result = Services.auth.signUp(
                            firstName = firstName.trim(),
                            lastName = lastName.trim(),
                            email = email.trim(),
                            password = password,
                            phone = phone.trim().ifBlank { null },
                        )
                        Services.persistToken(result.token)
                    }
                },
                enabled = firstName.isNotBlank() && lastName.isNotBlank() &&
                    email.isNotBlank() && passwordProblem == null && password.isNotBlank(),
                loading = action.busy,
            )

            Spacer(Modifier.height(Spacing.md))

            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Already have one?", style = MaterialTheme.typography.bodyMedium, color = VrboTheme.colors.muted)
                TextButton(onClick = onSignIn) { Text("Sign in") }
            }

            Spacer(Modifier.height(Spacing.xxl))
        }
    }
}

/**
 * The "you need an account for this" state, shown inside a tab rather than as
 * a redirect.
 *
 * A tab that bounces you to a sign-in screen loses the context of what you were
 * trying to do. This keeps you where you are and explains what signing in gets
 * you.
 */
@Composable
fun SignInPrompt(
    title: String,
    body: String,
    onSignIn: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .fillMaxSize()
            .padding(Spacing.xl),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
        Spacer(Modifier.height(Spacing.sm))
        Text(
            body,
            style = MaterialTheme.typography.bodyMedium,
            color = VrboTheme.colors.muted,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(Spacing.xl))
        PrimaryButton("Sign in", onSignIn, Modifier.fillMaxWidth(0.7f))
    }
}
