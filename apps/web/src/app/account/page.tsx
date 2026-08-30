'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, ApiError } from '@/lib/api';
import { longDate } from '@/lib/format';
import { useSession } from '@/components/session';
import { Alert, Avatar, Empty, Field, Spinner } from '@/components/ui';
import { Building, Check, Logout, Shield, User as UserIcon } from '@/components/icons';

export default function AccountPage() {
  const { user, accounts, loading, refresh, signOut } = useSession();

  const [profile, setProfile] = useState({ firstName: '', lastName: '', phone: '' });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) setProfile({ firstName: user.firstName, lastName: user.lastName, phone: user.phone ?? '' });
  }, [user]);

  if (loading) return <Spinner />;

  if (!user) {
    return (
      <div className="container">
        <Empty
          icon={<UserIcon size={48} />}
          title="You're signed out"
          body="Sign in to manage your profile, trips and listings."
          action={
            <Link href="/login?next=/account" className="btn btn-primary">
              Sign in
            </Link>
          }
        />
      </div>
    );
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await api.patch('/auth/me', profile);
      await refresh();
      setSaved('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await api.post('/auth/password', passwords);
      setPasswords({ currentPassword: '', newPassword: '' });
      setSaved('Password changed. Other devices have been signed out.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change your password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container stack stack-6" style={{ maxWidth: 640 }}>
      <h1 className="display t-2xl">Account</h1>

      {saved && (
        <Alert kind="ok">
          <Check size={18} />
          <span>{saved}</span>
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}

      <section className="card card-pad row" style={{ gap: 'var(--sp-4)' }}>
        <Avatar src={user.avatarUrl} name={`${user.firstName} ${user.lastName}`} size={56} />
        <div className="grow">
          <div className="strong t-lg">
            {user.firstName} {user.lastName}
          </div>
          <div className="t-sm muted">{user.email}</div>
          <div className="t-xs muted">Member since {longDate(user.createdAt.slice(0, 10))}</div>
        </div>
        {user.identityVerifiedAt && (
          <span className="badge badge-ok">
            <Shield size={13} /> Verified
          </span>
        )}
      </section>

      {accounts.length > 0 && (
        <section className="card card-pad stack stack-3">
          <h2 className="t-lg semibold">Partner accounts</h2>
          {accounts.map((account) => (
            <Link key={account.id} href="/host" className="row-between panel">
              <span className="stack" style={{ gap: 0 }}>
                <span className="semibold">{account.displayName}</span>
                <span className="t-xs muted">
                  Your role: {account.role}
                  {account.scopedPropertyIds.length > 0 && ` · ${account.scopedPropertyIds.length} listings`}
                </span>
              </span>
              <span className="t-sm" style={{ color: 'var(--blue-700)' }}>
                Open →
              </span>
            </Link>
          ))}
        </section>
      )}

      {accounts.length === 0 && (
        <Link href="/host/onboarding" className="card card-pad row" style={{ gap: 'var(--sp-3)' }}>
          <Building size={22} />
          <span className="grow">
            <span className="semibold" style={{ display: 'block' }}>
              List your property
            </span>
            <span className="t-sm muted">Earn from a place you already own.</span>
          </span>
          <span style={{ color: 'var(--blue-700)' }}>→</span>
        </Link>
      )}

      <form className="card card-pad stack stack-4" onSubmit={saveProfile}>
        <h2 className="t-lg semibold">Personal details</h2>
        <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="First name">
            <input className="input" value={profile.firstName} onChange={(e) => setProfile({ ...profile, firstName: e.target.value })} />
          </Field>
          <Field label="Last name">
            <input className="input" value={profile.lastName} onChange={(e) => setProfile({ ...profile, lastName: e.target.value })} />
          </Field>
        </div>
        <Field label="Phone">
          <input className="input" type="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
        </Field>
        <button className="btn btn-primary" disabled={busy}>
          Save changes
        </button>
      </form>

      <form className="card card-pad stack stack-4" onSubmit={changePassword}>
        <h2 className="t-lg semibold">Password</h2>
        <Field label="Current password">
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={passwords.currentPassword}
            onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
            required
          />
        </Field>
        <Field label="New password" hint="At least 8 characters. Signs out your other devices.">
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={passwords.newPassword}
            onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
            required
          />
        </Field>
        <button className="btn btn-secondary" disabled={busy}>
          Change password
        </button>
      </form>

      <button className="btn btn-ghost btn-block" onClick={() => void signOut()}>
        <Logout size={18} /> Sign out
      </button>
    </div>
  );
}
