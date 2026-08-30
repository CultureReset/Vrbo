'use client';

/**
 * Account settings: business details, team access and payout methods.
 *
 * Team roles are the visible face of the permission model — the descriptions
 * here are the same rules the API enforces, so what a host reads is what
 * actually happens.
 */

import { useState } from 'react';
import { api } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { titleCase } from '@/lib/format';
import { Alert, Avatar, Field, Segmented, Sheet, Spinner, Toggle } from '@/components/ui';
import { Plus, Shield, Trash, Wallet } from '@/components/icons';

type AccountData = {
  account: {
    id: string;
    displayName: string;
    legalName: string | null;
    type: string;
    currency: string;
    commissionPct: number;
    supportEmail: string | null;
    supportPhone: string | null;
    taxIdLast4: string | null;
    status: string;
    onboardingStatus: string;
  };
  membership: { role: string; propertyIds: string[] };
  payoutMethods: { id: string; type: string; last4: string; bankName: string | null; accountHolder: string; isDefault: boolean; verifiedAt: string | null }[];
};

type Member = {
  id: string;
  role: string;
  propertyIds: string[];
  user: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null } | null;
};

type PropertyRow = { property: { id: string; title: string; reference: string } };

const ROLE_HELP: Record<string, string> = {
  owner: 'Full control, including team and payouts.',
  manager: 'Edit listings, calendar and reservations. No payout access.',
  coordinator: 'Day-to-day reservations and calendar, on assigned listings only.',
  accountant: 'Read everything, plus payouts. Cannot change listings.',
  read_only: 'View only.',
};

export default function HostSettingsPage() {
  const { activeAccount } = useSession();
  const [tab, setTab] = useState<'business' | 'team' | 'payouts'>('business');

  const account = usePartnerResource<AccountData>('/partner/account');
  const team = usePartnerResource<Member[]>('/partner/team');
  const listings = usePartnerResource<PropertyRow[]>('/partner/properties');

  if (account.loading) return <Spinner label="Loading settings…" />;
  if (!account.data) return <Alert kind="error">Could not load account settings.</Alert>;

  return (
    <div className="stack stack-4">
      <h1 className="display t-2xl">Settings</h1>

      <Segmented
        options={[
          { value: 'business', label: 'Business' },
          { value: 'team', label: 'Team' },
          { value: 'payouts', label: 'Payouts' },
        ]}
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
      />

      {tab === 'business' && <BusinessTab data={account.data} accountId={activeAccount?.id} onSaved={account.reload} />}
      {tab === 'team' && (
        <TeamTab
          members={team.data ?? []}
          listings={listings.data ?? []}
          myRole={account.data.membership.role}
          accountId={activeAccount?.id}
          onChanged={team.reload}
        />
      )}
      {tab === 'payouts' && <PayoutsTab data={account.data} accountId={activeAccount?.id} onChanged={account.reload} />}
    </div>
  );
}

function BusinessTab({
  data,
  accountId,
  onSaved,
}: {
  data: AccountData;
  accountId: string | undefined;
  onSaved(): Promise<void>;
}) {
  const a = data.account;
  const [form, setForm] = useState({
    displayName: a.displayName,
    legalName: a.legalName ?? '',
    type: a.type,
    supportEmail: a.supportEmail ?? '',
    supportPhone: a.supportPhone ?? '',
  });

  const save = useAction(async () => {
    await api.patch(withAccount('/partner/account', accountId), form);
    await onSaved();
  });

  return (
    <div className="stack stack-4">
      <form
        className="card card-pad stack stack-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.run();
        }}
      >
        <h2 className="t-lg semibold">Business details</h2>
        {save.error && <Alert kind="error">{save.error.message}</Alert>}

        <Field label="Display name" hint="Shown to guests as the host of your listings.">
          <input className="input" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        </Field>

        <Field label="Legal name" hint="For invoices and tax reporting.">
          <input className="input" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} />
        </Field>

        <Field label="Account type">
          <select className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="individual">Individual owner</option>
            <option value="company">Company</option>
            <option value="property_manager">Property manager</option>
          </select>
        </Field>

        <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="Support email">
            <input className="input" type="email" value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} />
          </Field>
          <Field label="Support phone">
            <input className="input" type="tel" value={form.supportPhone} onChange={(e) => setForm({ ...form, supportPhone: e.target.value })} />
          </Field>
        </div>

        <button className="btn btn-primary" disabled={save.busy}>
          {save.busy ? 'Saving…' : 'Save details'}
        </button>
      </form>

      <div className="card card-pad stack stack-2">
        <h2 className="t-lg semibold">Commercial terms</h2>
        <div className="row-between">
          <span className="t-sm dim">Marketplace commission</span>
          <span className="tabular semibold">{a.commissionPct}%</span>
        </div>
        <div className="row-between">
          <span className="t-sm dim">Payout currency</span>
          <span className="semibold">{a.currency}</span>
        </div>
        <div className="row-between">
          <span className="t-sm dim">Tax ID on file</span>
          <span className="semibold">{a.taxIdLast4 ? `•••• ${a.taxIdLast4}` : 'Not provided'}</span>
        </div>
        <p className="t-xs muted">Commission is set by the marketplace and deducted from each payout.</p>
      </div>
    </div>
  );
}

function TeamTab({
  members,
  listings,
  myRole,
  accountId,
  onChanged,
}: {
  members: Member[];
  listings: PropertyRow[];
  myRole: string;
  accountId: string | undefined;
  onChanged(): Promise<void>;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invite, setInvite] = useState({ email: '', firstName: '', role: 'coordinator', propertyIds: [] as string[] });

  const canManage = myRole === 'owner';

  const add = useAction(async () => {
    await api.post(withAccount('/partner/team', accountId), invite);
    setInviteOpen(false);
    setInvite({ email: '', firstName: '', role: 'coordinator', propertyIds: [] });
    await onChanged();
  });

  const remove = useAction(async (memberId: string) => {
    await api.delete(withAccount(`/partner/team/${memberId}`, accountId));
    await onChanged();
  });

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h2 className="t-lg semibold">Team</h2>
        {canManage && (
          <button className="btn btn-primary btn-sm" onClick={() => setInviteOpen(true)}>
            <Plus size={16} /> Invite
          </button>
        )}
      </div>

      {!canManage && (
        <Alert kind="info">
          <Shield size={18} />
          <span>Only the account owner can change team access.</span>
        </Alert>
      )}
      {add.error && <Alert kind="error">{add.error.message}</Alert>}

      <div className="stack stack-2">
        {members.map((member) => (
          <div key={member.id} className="card card-pad row">
            <Avatar
              src={member.user?.avatarUrl}
              name={member.user ? `${member.user.firstName} ${member.user.lastName}` : '?'}
              size={42}
            />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="semibold clamp-1">
                {member.user ? `${member.user.firstName} ${member.user.lastName}` : 'Invited user'}
              </div>
              <div className="t-sm muted clamp-1">{member.user?.email}</div>
              <div className="t-xs muted">
                {titleCase(member.role)} ·{' '}
                {member.propertyIds.length === 0
                  ? 'all listings'
                  : `${member.propertyIds.length} of ${listings.length} listings`}
              </div>
            </div>
            {canManage && member.role !== 'owner' && (
              <button className="icon-btn" onClick={() => remove.run(member.id)} aria-label="Remove member">
                <Trash size={18} />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="card card-pad stack stack-2">
        <h3 className="semibold">What each role can do</h3>
        {Object.entries(ROLE_HELP).map(([role, help]) => (
          <div key={role} className="row-between t-sm">
            <span className="semibold">{titleCase(role)}</span>
            <span className="muted" style={{ textAlign: 'right', maxWidth: '62%' }}>
              {help}
            </span>
          </div>
        ))}
      </div>

      <Sheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite someone"
        footer={
          <button className="btn btn-primary btn-block" onClick={() => add.run()} disabled={add.busy || !invite.email}>
            Send invite
          </button>
        }
      >
        <div className="stack stack-4">
          <Field label="Email">
            <input className="input" type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
          </Field>
          <Field label="First name">
            <input className="input" value={invite.firstName} onChange={(e) => setInvite({ ...invite, firstName: e.target.value })} />
          </Field>
          <Field label="Role" hint={ROLE_HELP[invite.role]}>
            <select className="select" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              {Object.keys(ROLE_HELP)
                .filter((r) => r !== 'owner')
                .map((r) => (
                  <option key={r} value={r}>
                    {titleCase(r)}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Listing access" hint="Select none to grant access to every listing.">
            <div className="stack stack-1">
              {listings.map(({ property }) => (
                <label key={property.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={invite.propertyIds.includes(property.id)}
                    onChange={() =>
                      setInvite({
                        ...invite,
                        propertyIds: invite.propertyIds.includes(property.id)
                          ? invite.propertyIds.filter((id) => id !== property.id)
                          : [...invite.propertyIds, property.id],
                      })
                    }
                  />
                  <span className="t-sm">
                    {property.title}
                    <span className="muted"> · {property.reference}</span>
                  </span>
                </label>
              ))}
            </div>
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

function PayoutsTab({
  data,
  accountId,
  onChanged,
}: {
  data: AccountData;
  accountId: string | undefined;
  onChanged(): Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ type: 'bank_transfer', accountHolder: '', bankName: '', last4: '', isDefault: true });

  const add = useAction(async () => {
    await api.post(withAccount('/partner/payout-methods', accountId), form);
    setOpen(false);
    await onChanged();
  });

  const remove = useAction(async (id: string) => {
    await api.delete(withAccount(`/partner/payout-methods/${id}`, accountId));
    await onChanged();
  });

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h2 className="t-lg semibold">Payout methods</h2>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
          <Plus size={16} /> Add
        </button>
      </div>

      {add.error && <Alert kind="error">{add.error.message}</Alert>}

      {data.payoutMethods.length === 0 ? (
        <Alert kind="warn">
          <Wallet size={18} />
          <span>No payout method on file. Add one before your first guest arrives, or payouts will be held.</span>
        </Alert>
      ) : (
        <div className="stack stack-2">
          {data.payoutMethods.map((method) => (
            <div key={method.id} className="card card-pad row">
              <Wallet size={22} />
              <div className="grow">
                <div className="semibold">
                  {titleCase(method.type)} ···· {method.last4}
                  {method.isDefault && <span className="badge badge-ok" style={{ marginLeft: 8 }}>Default</span>}
                </div>
                <div className="t-sm muted">
                  {method.accountHolder}
                  {method.bankName ? ` · ${method.bankName}` : ''}
                </div>
              </div>
              <button className="icon-btn" onClick={() => remove.run(method.id)} aria-label="Remove payout method">
                <Trash size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      <Alert kind="info">
        <Shield size={18} />
        <span>
          This build stores only the last four digits. A production deployment would hold the instrument at a
          payment processor and keep a token here.
        </span>
      </Alert>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Add a payout method"
        footer={
          <button className="btn btn-primary btn-block" onClick={() => add.run()} disabled={add.busy || !form.accountHolder || !form.last4}>
            Save method
          </button>
        }
      >
        <div className="stack stack-4">
          <Field label="Type">
            <select className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="bank_transfer">Bank transfer</option>
              <option value="paypal">PayPal</option>
              <option value="check">Cheque</option>
            </select>
          </Field>
          <Field label="Account holder">
            <input className="input" value={form.accountHolder} onChange={(e) => setForm({ ...form, accountHolder: e.target.value })} />
          </Field>
          <Field label="Bank name">
            <input className="input" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
          </Field>
          <Field label="Last four digits">
            <input className="input" inputMode="numeric" maxLength={4} value={form.last4} onChange={(e) => setForm({ ...form, last4: e.target.value })} />
          </Field>
          <Toggle label="Make this the default" checked={form.isDefault} onChange={(isDefault) => setForm({ ...form, isDefault })} />
        </div>
      </Sheet>
    </div>
  );
}
