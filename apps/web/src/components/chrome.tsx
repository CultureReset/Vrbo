'use client';

/**
 * App chrome: the top header and the bottom tab bar.
 *
 * The tab bar is the primary navigation below 768px — five destinations, each
 * a 60px target, always within thumb reach. Above 768px it disappears and the
 * header takes over. The set of tabs changes for hosts, because a host's
 * primary job is not searching for stays.
 */

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useSession } from './session';
import { Sheet, Avatar } from './ui';
import {
  Building,
  Calendar,
  Chart,
  Chat,
  Heart,
  Home,
  Logout,
  Search,
  Settings,
  Suitcase,
  User,
  Wallet,
} from './icons';

type Tab = {
  href: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  /** Also highlight this tab for nested routes under these prefixes. */
  match?: string[];
};

export function Header() {
  const { user, accounts, activeAccount, signOut, loading } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const isHostArea = pathname.startsWith('/host');
  const isAdminArea = pathname.startsWith('/admin');

  return (
    <header className="header">
      <div className="container header-inner">
        <Link href={isHostArea ? '/host' : '/'} className="logo row" style={{ gap: 0 }}>
          <span className="logo-mark">V</span>
          <span className="hide-mobile">Vrbo</span>
        </Link>

        <nav className="nav-links" aria-label="Primary">
          {isAdminArea ? (
            <>
              <NavLink href="/admin" label="Console" exact />
              <NavLink href="/host" label="Host" />
              <NavLink href="/" label="Site" exact />
            </>
          ) : isHostArea ? null : (
            <>
              <NavLink href="/search" label="Search" />
              <NavLink href="/trips" label="Trips" />
              <NavLink href="/saved" label="Saved" />
              <NavLink href="/inbox" label="Inbox" />
            </>
          )}
        </nav>

        <div className="grow" />

        {!isHostArea && accounts.length > 0 && (
          <Link href="/host" className="btn btn-ghost btn-sm hide-mobile">
            Host dashboard
          </Link>
        )}
        {!isHostArea && accounts.length === 0 && !loading && (
          <Link href="/host/onboarding" className="btn btn-ghost btn-sm hide-mobile">
            List your property
          </Link>
        )}
        {isHostArea && (
          <Link href="/" className="btn btn-ghost btn-sm hide-mobile">
            View site
          </Link>
        )}

        {loading ? (
          <span className="skeleton" style={{ width: 36, height: 36, borderRadius: '50%' }} />
        ) : user ? (
          <button
            className="icon-btn"
            onClick={() => setMenuOpen(true)}
            aria-label="Account menu"
            style={{ padding: 0 }}
          >
            <Avatar src={user.avatarUrl} name={`${user.firstName} ${user.lastName}`} size={34} />
          </button>
        ) : (
          <div className="row" style={{ gap: 'var(--sp-2)' }}>
            <Link href="/login" className="btn btn-ghost btn-sm">
              Sign in
            </Link>
            <Link href="/signup" className="btn btn-primary btn-sm hide-mobile">
              Sign up
            </Link>
          </div>
        )}
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Account">
        {user && (
          <div className="stack stack-4">
            <div className="row">
              <Avatar src={user.avatarUrl} name={`${user.firstName} ${user.lastName}`} size={48} />
              <div className="grow">
                <div className="strong">
                  {user.firstName} {user.lastName}
                </div>
                <div className="t-sm muted">{user.email}</div>
              </div>
            </div>

            {accounts.length > 0 && activeAccount && (
              <div className="panel">
                <div className="uppercase muted" style={{ marginBottom: 'var(--sp-2)' }}>
                  Partner account
                </div>
                <div className="strong">{activeAccount.displayName}</div>
                <div className="t-xs muted">Your role: {activeAccount.role}</div>
              </div>
            )}

            <div className="stack stack-1">
              <MenuLink href="/trips" icon={<Suitcase size={18} />} label="My trips" onGo={() => setMenuOpen(false)} />
              <MenuLink href="/saved" icon={<Heart size={18} />} label="Saved" onGo={() => setMenuOpen(false)} />
              <MenuLink href="/inbox" icon={<Chat size={18} />} label="Inbox" onGo={() => setMenuOpen(false)} />
              <MenuLink href="/account" icon={<Settings size={18} />} label="Account settings" onGo={() => setMenuOpen(false)} />
              {accounts.length > 0 ? (
                <MenuLink href="/host" icon={<Building size={18} />} label="Host dashboard" onGo={() => setMenuOpen(false)} />
              ) : (
                <MenuLink href="/host/onboarding" icon={<Building size={18} />} label="List your property" onGo={() => setMenuOpen(false)} />
              )}
              {user.roles.includes('admin') && (
                <MenuLink href="/admin" icon={<Chart size={18} />} label="Admin console" onGo={() => setMenuOpen(false)} />
              )}
            </div>

            <button
              className="btn btn-secondary btn-block"
              onClick={() => {
                setMenuOpen(false);
                void signOut();
              }}
            >
              <Logout size={18} /> Sign out
            </button>
          </div>
        )}
      </Sheet>
    </header>
  );
}

function NavLink({ href, label, exact }: { href: string; label: string; exact?: boolean }) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link href={href} className="nav-link" aria-current={active ? 'page' : undefined}>
      {label}
    </Link>
  );
}

function MenuLink({
  href,
  icon,
  label,
  onGo,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  onGo(): void;
}) {
  return (
    <Link href={href} className="host-nav-link" onClick={onGo}>
      {icon}
      {label}
    </Link>
  );
}

// ---------------------------------------------------------------------------

export function TabBar() {
  const pathname = usePathname();
  const { user, accounts, unread } = useSession();

  // Auth screens are full-bleed; a tab bar there is noise.
  if (pathname === '/login' || pathname === '/signup') return null;

  // Screens that own the bottom edge get it to themselves. Stacking a booking
  // bar or a message composer on top of the tab bar would burn 120px of a
  // phone screen and bury the primary action under secondary navigation.
  const OWNS_BOTTOM_BAR = [/^\/stays\/[^/]+$/, /^\/book\/[^/]+$/, /^\/inbox\/[^/]+$/, /^\/host\/inbox\/[^/]+$/];
  if (OWNS_BOTTOM_BAR.some((pattern) => pattern.test(pathname))) return null;

  const isHostArea = pathname.startsWith('/host') || pathname.startsWith('/admin');

  const travelerTabs: Tab[] = [
    { href: '/', label: 'Explore', icon: <Search className="tab-icon" size={22} /> },
    { href: '/saved', label: 'Saved', icon: <Heart className="tab-icon" size={22} /> },
    { href: '/trips', label: 'Trips', icon: <Suitcase className="tab-icon" size={22} />, match: ['/trips'] },
    { href: '/inbox', label: 'Inbox', icon: <Chat className="tab-icon" size={22} />, badge: unread.traveler },
    { href: user ? '/account' : '/login', label: user ? 'Account' : 'Sign in', icon: <User className="tab-icon" size={22} /> },
  ];

  const hostTabs: Tab[] = [
    { href: '/host', label: 'Today', icon: <Home className="tab-icon" size={22} /> },
    { href: '/host/calendar', label: 'Calendar', icon: <Calendar className="tab-icon" size={22} /> },
    { href: '/host/reservations', label: 'Bookings', icon: <Suitcase className="tab-icon" size={22} /> },
    { href: '/host/inbox', label: 'Inbox', icon: <Chat className="tab-icon" size={22} />, badge: unread.host },
    { href: '/host/earnings', label: 'Earnings', icon: <Wallet className="tab-icon" size={22} /> },
  ];

  const tabs = isHostArea && accounts.length > 0 ? hostTabs : travelerTabs;

  return (
    <nav className="tabbar" aria-label="Main">
      {tabs.map((tab) => {
        const active =
          tab.href === '/' || tab.href === '/host'
            ? pathname === tab.href
            : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

        return (
          <Link key={tab.href} href={tab.href} className="tab" aria-current={active ? 'page' : undefined}>
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge > 0 && (
              <span className="tab-badge">{tab.badge > 9 ? '9+' : tab.badge}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
