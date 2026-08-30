'use client';

/**
 * Host shell.
 *
 * Desktop gets a persistent sidebar; phones get the bottom tab bar from the
 * app chrome plus a scrollable segmented control for the sections that do not
 * fit there. An account switcher sits at the top for users who manage more
 * than one partner account.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from '@/components/session';
import { Spinner } from '@/components/ui';
import {
  Building,
  Calendar,
  Chart,
  Chat,
  Home,
  Settings,
  Sparkle,
  Star,
  Suitcase,
  Wallet,
} from '@/components/icons';

const NAV = [
  { href: '/host', label: 'Dashboard', icon: Home, exact: true },
  { href: '/host/calendar', label: 'Calendar', icon: Calendar },
  { href: '/host/reservations', label: 'Reservations', icon: Suitcase },
  { href: '/host/listings', label: 'Listings', icon: Building },
  { href: '/host/housekeeping', label: 'Housekeeping', icon: Sparkle },
  { href: '/host/inbox', label: 'Inbox', icon: Chat },
  { href: '/host/earnings', label: 'Earnings', icon: Wallet },
  { href: '/host/reviews', label: 'Reviews', icon: Star },
  { href: '/host/performance', label: 'Performance', icon: Chart },
  { href: '/host/settings', label: 'Settings', icon: Settings },
];

export default function HostLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, accounts, activeAccount, setActiveAccountId, loading } = useSession();

  // Onboarding is reachable before an account exists, so it skips the shell.
  const isOnboarding = pathname.startsWith('/host/onboarding');

  if (loading) return <Spinner label="Loading your dashboard…" />;

  if (!user) {
    return (
      <div className="container stack stack-4" style={{ maxWidth: 460, textAlign: 'center' }}>
        <h1 className="display t-2xl">Host dashboard</h1>
        <p className="dim">Sign in to manage your listings, calendar and earnings.</p>
        <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="btn btn-primary">
          Sign in
        </Link>
      </div>
    );
  }

  if (isOnboarding) return <>{children}</>;

  if (accounts.length === 0) {
    return (
      <div className="container stack stack-4" style={{ maxWidth: 520, textAlign: 'center' }}>
        <Building size={44} />
        <h1 className="display t-2xl">You don&apos;t have a listing yet</h1>
        <p className="dim">
          Set up a partner account and publish your first property. It takes about ten minutes, and you can
          leave and come back at any point.
        </p>
        <Link href="/host/onboarding" className="btn btn-primary btn-lg">
          Get started
        </Link>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="host-layout">
        <nav className="host-nav" aria-label="Host sections">
          {accounts.length > 1 && (
            <select
              className="select"
              value={activeAccount?.id ?? ''}
              onChange={(e) => setActiveAccountId(e.target.value)}
              style={{ marginBottom: 'var(--sp-3)' }}
              aria-label="Switch partner account"
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.displayName}
                </option>
              ))}
            </select>
          )}

          {NAV.map(({ href, label, icon: Icon, exact }) => {
            const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link key={href} href={href} className="host-nav-link" aria-current={active ? 'page' : undefined}>
                <Icon size={18} />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="stack stack-4" style={{ minWidth: 0 }}>
          {/* Phone: the sections that do not fit in the bottom tab bar. */}
          <div className="segmented hide-desktop">
            {NAV.map(({ href, label, exact }) => {
              const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  role="tab"
                  aria-selected={active}
                  style={{
                    flex: '0 0 auto',
                    minHeight: 38,
                    padding: '0 var(--sp-3)',
                    borderRadius: 'var(--r-sm)',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 600,
                    background: active ? 'var(--white)' : 'transparent',
                    color: active ? 'var(--ink-900)' : 'var(--ink-600)',
                    boxShadow: active ? 'var(--shadow-sm)' : 'none',
                  }}
                >
                  {label}
                </Link>
              );
            })}
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
