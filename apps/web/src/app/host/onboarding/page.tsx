'use client';

/**
 * Partner onboarding.
 *
 * Two phases. First, create the partner account — one screen, three fields,
 * because asking for more before anything exists is where sign-ups die.
 * After that the wizard is a resumable checklist over a real draft listing:
 * the server owns which steps are complete, so leaving and returning (or
 * switching device) lands you exactly where you were.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { Alert, Field, Spinner } from '@/components/ui';
import { Building, Check, Sparkle, Warning } from '@/components/icons';

type Progress = {
  accountId: string;
  propertyId: string | null;
  percent: number;
  completedCount: number;
  requiredCount: number;
  canPublish: boolean;
  nextStep: string | null;
  steps: { step: string; label: string; description: string; complete: boolean; blocker: string | null; optional: boolean }[];
};

/** Which editor section each onboarding step maps to. */
const STEP_SECTION: Record<string, string> = {
  account_type: 'basics',
  property_basics: 'basics',
  location: 'location',
  layout: 'layout',
  amenities: 'amenities',
  photos: 'photos',
  title_description: 'basics',
  pricing: 'pricing',
  availability: 'rules',
  policies: 'rules',
  payout: 'payout',
  review: 'setup',
};

export default function OnboardingPage() {
  const router = useRouter();
  const { user, accounts, activeAccount, loading, refresh } = useSession();

  if (loading) return <Spinner />;

  if (!user) {
    return (
      <div className="container stack stack-4" style={{ maxWidth: 460, textAlign: 'center' }}>
        <h1 className="display t-2xl">List your property</h1>
        <p className="dim">Create an account or sign in to get started.</p>
        <Link href="/login?next=/host/onboarding" className="btn btn-primary">
          Sign in
        </Link>
        <Link href="/signup?next=/host/onboarding" className="btn btn-secondary">
          Create an account
        </Link>
      </div>
    );
  }

  if (accounts.length === 0) return <CreateAccount onCreated={refresh} />;

  return <Checklist accountId={activeAccount?.id} />;
}

// ---------------------------------------------------------------------------

function CreateAccount({ onCreated }: { onCreated(): Promise<void> }) {
  const router = useRouter();
  const [form, setForm] = useState({ displayName: '', type: 'individual', legalName: '' });

  const create = useAction(async () => {
    await api.post('/partner/onboarding/start', form);
    await onCreated();
    router.refresh();
  });

  return (
    <div className="container stack stack-6" style={{ maxWidth: 520 }}>
      <div className="stack stack-2">
        <span className="badge badge-info row" style={{ width: 'fit-content' }}>
          <Sparkle size={14} /> Step 1 of 2
        </span>
        <h1 className="display t-2xl">Set up your host account</h1>
        <p className="dim">
          This is the business that owns your listings. You can add properties and invite staff to it later.
        </p>
      </div>

      {create.error && (
        <Alert kind="error">
          <Warning size={18} />
          <span>{create.error.message}</span>
        </Alert>
      )}

      <form
        className="stack stack-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.run();
        }}
      >
        <Field label="What should guests call you?" hint="Shown as the host on every listing.">
          <input
            className="input"
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            placeholder="Ridgeline Cabins, or your own name"
            required
            autoFocus
          />
        </Field>

        <Field label="What kind of host are you?">
          <select className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="individual">I own one or two places</option>
            <option value="company">I run a rental business</option>
            <option value="property_manager">I manage properties for other owners</option>
          </select>
        </Field>

        {form.type !== 'individual' && (
          <Field label="Legal business name" hint="For invoices and tax reporting.">
            <input className="input" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} />
          </Field>
        )}

        <button className="btn btn-primary btn-lg btn-block" disabled={create.busy || !form.displayName.trim()}>
          {create.busy ? 'Creating…' : 'Create host account'}
        </button>
      </form>

      <div className="card card-pad stack stack-2">
        <h2 className="semibold">What happens next</h2>
        <ul className="stack stack-2 t-sm dim">
          <li>We create a draft listing you can fill in at your own pace.</li>
          <li>Nothing is public until you press publish.</li>
          <li>You set your own rates, minimum stays and house rules.</li>
          <li>Earnings are released the day after each guest checks in.</li>
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Checklist({ accountId }: { accountId: string | undefined }) {
  const { data, loading, reload } = useResource<Progress>(
    accountId ? withAccount('/partner/onboarding', accountId) : null,
    [accountId],
  );

  const publish = useAction(async (propertyId: string) => {
    await api.post(withAccount(`/partner/properties/${propertyId}/publish`, accountId));
    await reload();
  });

  if (loading) return <Spinner label="Checking your setup…" />;
  if (!data) return <Alert kind="error">Could not load your setup progress.</Alert>;

  const target = data.propertyId;

  return (
    <div className="container stack stack-6" style={{ maxWidth: 640 }}>
      <div className="stack stack-3">
        <h1 className="display t-2xl">Finish your listing</h1>
        <div className="row-between">
          <span className="t-sm muted">
            {data.completedCount} of {data.requiredCount} steps done
          </span>
          <span className="tabular semibold">{data.percent}%</span>
        </div>
        <div className="progress">
          <div className="progress-fill" style={{ width: `${data.percent}%` }} />
        </div>
      </div>

      {publish.error && (
        <Alert kind="error">
          <Warning size={18} />
          <span>{publish.error.message}</span>
        </Alert>
      )}

      {data.canPublish && target && (
        <div className="card card-pad stack stack-3" style={{ borderColor: 'var(--ok-500)', background: 'var(--ok-100)' }}>
          <div className="row" style={{ gap: 'var(--sp-2)' }}>
            <Check size={20} />
            <span className="semibold">Everything required is done.</span>
          </div>
          <button className="btn btn-primary btn-lg" onClick={() => publish.run(target)} disabled={publish.busy}>
            {publish.busy ? 'Publishing…' : 'Publish my listing'}
          </button>
        </div>
      )}

      <div className="stack stack-2">
        {data.steps.map((step) => {
          const section = STEP_SECTION[step.step] ?? 'setup';
          const href =
            step.step === 'payout'
              ? '/host/settings'
              : target
                ? `/host/listings/${target}?section=${section}`
                : '/host/listings';

          return (
            <Link
              key={step.step}
              href={href}
              className="step"
              data-complete={step.complete}
              data-current={!step.complete && data.nextStep === step.step}
            >
              <span className="step-dot">{step.complete ? <Check size={14} /> : ''}</span>
              <span className="grow">
                <span className="semibold" style={{ display: 'block' }}>
                  {step.label}
                  {step.optional && <span className="muted t-xs"> · optional</span>}
                </span>
                <span className="t-sm dim">{step.blocker ?? step.description}</span>
              </span>
              <span className="muted">›</span>
            </Link>
          );
        })}
      </div>

      <div className="row-wrap">
        {target && (
          <Link href={`/host/listings/${target}`} className="btn btn-primary">
            <Building size={18} /> Open the listing editor
          </Link>
        )}
        <Link href="/host" className="btn btn-secondary">
          Go to dashboard
        </Link>
      </div>
    </div>
  );
}
