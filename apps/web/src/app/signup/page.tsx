'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/components/session';
import { Alert, Field } from '@/components/ui';

function SignupForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { refresh } = useSession();

  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const next = params.get('next') ?? '/';
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api.post('/auth/signup', form);
      await refresh();
      router.push(next);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields);
      } else {
        setError('Could not create your account. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container" style={{ maxWidth: 460 }}>
      <div className="stack stack-6">
        <div className="stack stack-2">
          <h1 className="display t-2xl">Create your account</h1>
          <p className="dim">One account books stays and, when you&apos;re ready, lists your own place.</p>
        </div>

        {error && <Alert kind="error">{error}</Alert>}

        <form className="stack stack-4" onSubmit={submit}>
          <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
            <Field label="First name" error={fields.firstName}>
              <input className="input" value={form.firstName} onChange={set('firstName')} required autoComplete="given-name" />
            </Field>
            <Field label="Last name" error={fields.lastName}>
              <input className="input" value={form.lastName} onChange={set('lastName')} required autoComplete="family-name" />
            </Field>
          </div>

          <Field label="Email" error={fields.email}>
            <input className="input" type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
          </Field>

          <Field label="Phone" hint="Used for check-in details only." error={fields.phone}>
            <input className="input" type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />
          </Field>

          <Field label="Password" hint="At least 8 characters." error={fields.password}>
            <input
              className="input"
              type="password"
              value={form.password}
              onChange={set('password')}
              required
              minLength={8}
              autoComplete="new-password"
            />
          </Field>

          <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="t-sm center muted">
          Already have an account?{' '}
          <Link href={`/login?next=${encodeURIComponent(next)}`} style={{ color: 'var(--blue-700)', fontWeight: 600 }}>
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupForm />
    </Suspense>
  );
}
