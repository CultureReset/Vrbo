'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/components/session';
import { Alert, Field } from '@/components/ui';

/** Demo identities, so the platform can be explored without hunting for seeds. */
const DEMO_ACCOUNTS = [
  { label: 'Traveler', email: 'jordan@example.com', note: 'Trips, saved lists, messages' },
  { label: 'Host — property manager', email: 'priya@coastalescapes.example', note: '3 coastal listings' },
  { label: 'Host — individual owner', email: 'marla@whitfieldstays.example', note: '2 listings' },
  { label: 'Staff — scoped access', email: 'coord@summitstays.example', note: 'Only 2 of 3 listings' },
  { label: 'Admin', email: 'admin@vrbo.local', note: 'Marketplace console' },
];

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { refresh } = useSession();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const next = params.get('next') ?? '/';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api.post('/auth/login', { email, password });
      await refresh();
      router.push(next);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields);
      } else {
        setError('Could not sign in. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container" style={{ maxWidth: 460 }}>
      <div className="stack stack-6">
        <div className="stack stack-2">
          <h1 className="display t-2xl">Welcome back</h1>
          <p className="dim">Sign in to manage trips, saved stays and messages.</p>
        </div>

        {error && <Alert kind="error">{error}</Alert>}

        <form className="stack stack-4" onSubmit={submit}>
          <Field label="Email" error={fields.email}>
            <input
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              aria-invalid={Boolean(fields.email)}
            />
          </Field>

          <Field label="Password" error={fields.password}>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>

          <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="t-sm center muted">
          New here?{' '}
          <Link href={`/signup?next=${encodeURIComponent(next)}`} style={{ color: 'var(--blue-700)', fontWeight: 600 }}>
            Create an account
          </Link>
        </p>

        <div className="card card-pad stack stack-3">
          <div>
            <div className="semibold">Demo accounts</div>
            <div className="t-xs muted">All use the password Password123!</div>
          </div>
          <div className="stack stack-2">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                className="row-between"
                style={{ padding: 'var(--sp-3)', border: '1px solid var(--ink-200)', borderRadius: 'var(--r-md)', textAlign: 'left' }}
                onClick={() => {
                  setEmail(account.email);
                  setPassword('Password123!');
                }}
              >
                <span className="stack" style={{ gap: 0 }}>
                  <span className="semibold t-sm">{account.label}</span>
                  <span className="t-xs muted">{account.note}</span>
                </span>
                <span className="badge">Use</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
