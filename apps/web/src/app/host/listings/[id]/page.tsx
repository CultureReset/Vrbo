'use client';

/**
 * Listing editor.
 *
 * The public listing page and this editor render the same `PropertyDetail`
 * payload — the editor simply makes editable what the public page displays as
 * text. That is why a change here is visible there with no separate mapping
 * layer and no chance of the two drifting apart.
 *
 * Each section saves independently. A host on a phone editing one field should
 * never have to scroll to a page-level save button, and a failure in one
 * section must not discard work in another.
 */

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { money, statusBadgeClass, statusLabel, titleCase } from '@/lib/format';
import { Alert, Empty, Field, Segmented, Sheet, Spinner, Toggle } from '@/components/ui';
import { Check, Photo, Plus, Sync, Trash, Warning } from '@/components/icons';

type Amenity = { id: string; code: string; label: string; category: string; note?: string | null };

type Detail = {
  property: {
    id: string;
    accountId: string;
    reference: string;
    title: string;
    headline: string | null;
    description: string;
    propertyType: string;
    status: string;
    maxGuests: number;
    bedrooms: number;
    beds: number;
    bathrooms: number;
    sizeSqft: number | null;
    address1: string;
    address2: string | null;
    city: string;
    region: string;
    postalCode: string;
    country: string;
    lat: number;
    lng: number;
    timezone: string;
    currency: string;
    baseNightlyRate: number;
    cleaningFee: number;
    securityDeposit: number;
    cancellationPolicyId: string | null;
    instantBook: boolean;
  };
  photos: { id: string; url: string; caption: string | null; room: string | null }[];
  amenities: Amenity[];
  bedroomConfig: { id: string; name: string; beds: { type: string; count: number }[] }[];
  houseRules: Record<string, unknown> | null;
  stayRule: {
    minNights: number;
    maxNights: number;
    advanceNoticeDays: number;
    bookingWindowDays: number;
    checkInDays: number[];
    checkOutDays: number[];
    turnoverDays: number;
  } | null;
  fees: { id: string; code: string; label: string; calculation: string; value: number; taxable: boolean; enabled: boolean }[];
  taxes: { id: string; code: string; label: string; calculation: string; value: number; appliesTo: string[]; enabled: boolean }[];
  losDiscounts: { id: string; minNights: number; discountPct: number; enabled: boolean }[];
  promotions: { id: string; name: string; type: string; discountPct: number; enabled: boolean }[];
  cancellationPolicy: { id: string; code: string; label: string; description: string } | null;
  channels: { id: string; channel: string; direction: string; icalUrl: string | null; enabled: boolean; lastSyncStatus: string | null; exportUrl: string }[];
  onboarding: {
    percent: number;
    canPublish: boolean;
    steps: { step: string; label: string; description: string; complete: boolean; blocker: string | null; optional: boolean }[];
  };
};

const SECTIONS = [
  { value: 'setup', label: 'Setup' },
  { value: 'basics', label: 'Basics' },
  { value: 'location', label: 'Location' },
  { value: 'layout', label: 'Rooms' },
  { value: 'amenities', label: 'Amenities' },
  { value: 'photos', label: 'Photos' },
  { value: 'pricing', label: 'Pricing' },
  { value: 'rules', label: 'Rules' },
  { value: 'channels', label: 'Channels' },
] as const;

type Section = (typeof SECTIONS)[number]['value'];

const PROPERTY_TYPES = ['house', 'apartment', 'condo', 'villa', 'cabin', 'cottage', 'bungalow', 'townhome', 'chalet', 'studio', 'loft', 'boat', 'tiny_home', 'camper'];

export default function ListingEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { activeAccount } = useSession();
  const [section, setSection] = useState<Section>('setup');
  const { data, loading, reload } = usePartnerResource<Detail>(`/partner/properties/${id}`);
  const [catalogue, setCatalogue] = useState<Amenity[]>([]);

  useEffect(() => {
    api.get<Amenity[]>('/amenities').then(setCatalogue).catch(() => setCatalogue([]));
  }, []);

  const patch = useAction(async (path: string, body: unknown) => {
    await api.patch(withAccount(path, activeAccount?.id), body);
    await reload();
  });

  const put = useAction(async (path: string, body: unknown) => {
    await api.put(withAccount(path, activeAccount?.id), body);
    await reload();
  });

  const publish = useAction(async (action: 'publish' | 'unpublish') => {
    await api.post(withAccount(`/partner/properties/${id}/${action}`, activeAccount?.id));
    await reload();
  });

  if (loading) return <Spinner label="Loading listing…" />;
  if (!data) return <Alert kind="error">Listing not found.</Alert>;

  const { property, onboarding } = data;
  const base = `/partner/properties/${id}`;
  const err = patch.error ?? put.error ?? publish.error;

  return (
    <div className="stack stack-4">
      <div className="stack stack-2">
        <Link href="/host/listings" className="t-sm muted">
          ← All listings
        </Link>
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <h1 className="display t-xl clamp-2">{property.title}</h1>
            <p className="t-sm muted tabular">{property.reference}</p>
          </div>
          <span className={statusBadgeClass(property.status)}>{statusLabel(property.status)}</span>
        </div>
      </div>

      {err && (
        <Alert kind="error">
          <Warning size={18} />
          <span>{err.message}</span>
        </Alert>
      )}

      <div className="row-wrap">
        {property.status === 'published' ? (
          <>
            <Link href={`/stays/${property.id}`} className="btn btn-secondary btn-sm">
              View public page
            </Link>
            <button className="btn btn-ghost btn-sm" onClick={() => publish.run('unpublish')} disabled={publish.busy}>
              Pause listing
            </button>
          </>
        ) : (
          <button
            className="btn btn-primary btn-sm"
            onClick={() => publish.run('publish')}
            disabled={publish.busy || !onboarding.canPublish}
            title={onboarding.canPublish ? undefined : 'Finish the required steps first'}
          >
            {publish.busy ? 'Publishing…' : 'Publish listing'}
          </button>
        )}
      </div>

      <Segmented options={SECTIONS.map((s) => ({ value: s.value, label: s.label }))} value={section} onChange={(v) => setSection(v as Section)} />

      {section === 'setup' && <SetupSection detail={data} />}
      {section === 'basics' && <BasicsSection detail={data} onSave={(body) => patch.run(base, body)} busy={patch.busy} />}
      {section === 'location' && <LocationSection detail={data} onSave={(body) => patch.run(base, body)} busy={patch.busy} />}
      {section === 'layout' && <LayoutSection detail={data} onSave={(rooms) => put.run(`${base}/bedrooms`, { rooms })} busy={put.busy} />}
      {section === 'amenities' && (
        <AmenitiesSection detail={data} catalogue={catalogue} onSave={(amenityIds) => put.run(`${base}/amenities`, { amenityIds })} busy={put.busy} />
      )}
      {section === 'photos' && <PhotosSection detail={data} propertyId={id} accountId={activeAccount?.id} onChanged={reload} />}
      {section === 'pricing' && (
        <PricingSection
          detail={data}
          propertyId={id}
          accountId={activeAccount?.id}
          onSave={(body) => patch.run(base, body)}
          onLos={(discounts) => put.run(`${base}/los-discounts`, { discounts })}
          onChanged={reload}
          busy={patch.busy || put.busy}
        />
      )}
      {section === 'rules' && (
        <RulesSection
          detail={data}
          onHouseRules={(body) => patch.run(`${base}/house-rules`, body)}
          onStayRules={(body) => patch.run(`${base}/stay-rules`, body)}
          onProperty={(body) => patch.run(base, body)}
          busy={patch.busy}
        />
      )}
      {section === 'channels' && <ChannelsSection detail={data} propertyId={id} accountId={activeAccount?.id} onChanged={reload} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function SetupSection({ detail }: { detail: Detail }) {
  const { onboarding } = detail;
  return (
    <div className="stack stack-4">
      <div className="card card-pad stack stack-3">
        <div className="row-between">
          <span className="semibold">Setup progress</span>
          <span className="tabular semibold">{onboarding.percent}%</span>
        </div>
        <div className="progress">
          <div className="progress-fill" style={{ width: `${onboarding.percent}%` }} />
        </div>
        {onboarding.canPublish ? (
          <Alert kind="ok">
            <Check size={18} />
            <span>Everything required is in place — this listing can go live.</span>
          </Alert>
        ) : (
          <p className="t-sm muted">Complete the steps below to publish.</p>
        )}
      </div>

      <div className="stack stack-2">
        {onboarding.steps.map((step) => (
          <div key={step.step} className="step" data-complete={step.complete}>
            <span className="step-dot">{step.complete ? <Check size={14} /> : ''}</span>
            <span className="grow">
              <span className="semibold" style={{ display: 'block' }}>
                {step.label}
                {step.optional && <span className="muted t-xs"> · optional</span>}
              </span>
              <span className="t-sm dim">{step.blocker ?? step.description}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function BasicsSection({ detail, onSave, busy }: { detail: Detail; onSave(body: unknown): void; busy: boolean }) {
  const p = detail.property;
  const [form, setForm] = useState({
    title: p.title,
    headline: p.headline ?? '',
    description: p.description,
    propertyType: p.propertyType,
    maxGuests: p.maxGuests,
    bathrooms: p.bathrooms,
    sizeSqft: p.sizeSqft ?? 0,
  });

  return (
    <form
      className="card card-pad stack stack-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...form, sizeSqft: form.sizeSqft || null, headline: form.headline || null });
      }}
    >
      <h2 className="t-lg semibold">The basics</h2>

      <Field label="Title" hint="What guests see in search. Lead with what makes it different.">
        <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={90} />
      </Field>

      <Field label="Headline" hint="One line under the title — the three things that sell it.">
        <input className="input" value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} placeholder="Ski-in/ski-out · Private hot tub · Sleeps 10" />
      </Field>

      <Field label="Description" hint="Write for someone deciding between you and three others.">
        <textarea className="textarea" style={{ minHeight: 220 }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </Field>

      <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
        <Field label="Property type">
          <select className="select" value={form.propertyType} onChange={(e) => setForm({ ...form, propertyType: e.target.value })}>
            {PROPERTY_TYPES.map((t) => (
              <option key={t} value={t}>
                {titleCase(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Maximum guests">
          <input className="input" type="number" min={1} max={30} value={form.maxGuests} onChange={(e) => setForm({ ...form, maxGuests: Number(e.target.value) })} />
        </Field>
        <Field label="Bathrooms" hint="Half-baths allowed, e.g. 2.5">
          <input className="input" type="number" step={0.5} min={0} value={form.bathrooms} onChange={(e) => setForm({ ...form, bathrooms: Number(e.target.value) })} />
        </Field>
        <Field label="Size (sq ft)" hint="Optional.">
          <input className="input" type="number" min={0} value={form.sizeSqft} onChange={(e) => setForm({ ...form, sizeSqft: Number(e.target.value) })} />
        </Field>
      </div>

      <button className="btn btn-primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save basics'}
      </button>
    </form>
  );
}

function LocationSection({ detail, onSave, busy }: { detail: Detail; onSave(body: unknown): void; busy: boolean }) {
  const p = detail.property;
  const [form, setForm] = useState({
    address1: p.address1,
    address2: p.address2 ?? '',
    city: p.city,
    region: p.region,
    postalCode: p.postalCode,
    country: p.country,
    lat: p.lat,
    lng: p.lng,
    timezone: p.timezone,
  });

  return (
    <form
      className="card card-pad stack stack-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(form);
      }}
    >
      <h2 className="t-lg semibold">Location</h2>
      <Alert kind="info">
        <span>Guests see an approximate pin until their booking is confirmed. The full address is released then.</span>
      </Alert>

      <Field label="Street address">
        <input className="input" value={form.address1} onChange={(e) => setForm({ ...form, address1: e.target.value })} />
      </Field>
      <Field label="Unit / apartment">
        <input className="input" value={form.address2} onChange={(e) => setForm({ ...form, address2: e.target.value })} />
      </Field>

      <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
        <Field label="City">
          <input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        </Field>
        <Field label="State / region">
          <input className="input" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
        </Field>
        <Field label="Postal code">
          <input className="input" value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} />
        </Field>
        <Field label="Country">
          <input className="input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} maxLength={2} />
        </Field>
        <Field label="Latitude" hint="Used for map placement and distance sorting.">
          <input className="input" type="number" step="0.0001" value={form.lat} onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })} />
        </Field>
        <Field label="Longitude">
          <input className="input" type="number" step="0.0001" value={form.lng} onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })} />
        </Field>
      </div>

      <Field label="Timezone" hint="Check-in times and stay dates are interpreted here.">
        <input className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
      </Field>

      <button className="btn btn-primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save location'}
      </button>
    </form>
  );
}

const BED_TYPES = ['king', 'queen', 'double', 'single', 'sofa_bed', 'bunk', 'crib'];

function LayoutSection({
  detail,
  onSave,
  busy,
}: {
  detail: Detail;
  onSave(rooms: { name: string; beds: { type: string; count: number }[] }[]): void;
  busy: boolean;
}) {
  const [rooms, setRooms] = useState(
    detail.bedroomConfig.map((r) => ({ name: r.name, beds: r.beds })),
  );

  return (
    <div className="card card-pad stack stack-4">
      <h2 className="t-lg semibold">Rooms &amp; beds</h2>
      <p className="t-sm muted">
        Guests use this to work out who sleeps where. The bedroom and bed counts on your listing are derived
        from it automatically.
      </p>

      {rooms.map((room, ri) => (
        <div key={ri} className="panel stack stack-3">
          <div className="row">
            <input
              className="input"
              value={room.name}
              placeholder="Bedroom 1"
              onChange={(e) => {
                const next = [...rooms];
                next[ri] = { ...room, name: e.target.value };
                setRooms(next);
              }}
            />
            <button
              className="icon-btn"
              onClick={() => setRooms(rooms.filter((_, i) => i !== ri))}
              aria-label={`Remove ${room.name}`}
            >
              <Trash size={18} />
            </button>
          </div>

          {room.beds.map((bed, bi) => (
            <div key={bi} className="row">
              <select
                className="select"
                value={bed.type}
                onChange={(e) => {
                  const next = [...rooms];
                  next[ri].beds = room.beds.map((b, i) => (i === bi ? { ...b, type: e.target.value } : b));
                  setRooms(next);
                }}
              >
                {BED_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {titleCase(t)}
                  </option>
                ))}
              </select>
              <input
                className="input"
                type="number"
                min={1}
                max={6}
                style={{ width: 84 }}
                value={bed.count}
                onChange={(e) => {
                  const next = [...rooms];
                  next[ri].beds = room.beds.map((b, i) => (i === bi ? { ...b, count: Number(e.target.value) } : b));
                  setRooms(next);
                }}
              />
              <button
                className="icon-btn"
                onClick={() => {
                  const next = [...rooms];
                  next[ri].beds = room.beds.filter((_, i) => i !== bi);
                  setRooms(next);
                }}
                aria-label="Remove bed"
              >
                <Trash size={16} />
              </button>
            </div>
          ))}

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const next = [...rooms];
              next[ri].beds = [...room.beds, { type: 'queen', count: 1 }];
              setRooms(next);
            }}
          >
            <Plus size={16} /> Add a bed
          </button>
        </div>
      ))}

      <button className="btn btn-secondary" onClick={() => setRooms([...rooms, { name: `Bedroom ${rooms.length + 1}`, beds: [{ type: 'queen', count: 1 }] }])}>
        <Plus size={16} /> Add a room
      </button>

      <button className="btn btn-primary" onClick={() => onSave(rooms)} disabled={busy}>
        {busy ? 'Saving…' : 'Save rooms'}
      </button>
    </div>
  );
}

function AmenitiesSection({
  detail,
  catalogue,
  onSave,
  busy,
}: {
  detail: Detail;
  catalogue: Amenity[];
  onSave(ids: string[]): void;
  busy: boolean;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set(detail.amenities.map((a) => a.id)));

  const byCategory = catalogue.reduce<Record<string, Amenity[]>>((acc, a) => {
    (acc[a.category] ??= []).push(a);
    return acc;
  }, {});

  return (
    <div className="card card-pad stack stack-4">
      <div className="row-between">
        <h2 className="t-lg semibold">Amenities</h2>
        <span className="t-sm muted">{selected.size} selected</span>
      </div>
      <p className="t-sm muted">Filterable amenities decide whether you appear in a filtered search, so be accurate.</p>

      {Object.entries(byCategory).map(([category, list]) => (
        <div key={category} className="stack stack-2">
          <h3 className="uppercase muted">{titleCase(category)}</h3>
          <div className="row-wrap">
            {list.map((a) => (
              <button
                key={a.id}
                className="chip"
                aria-pressed={selected.has(a.id)}
                onClick={() => {
                  const next = new Set(selected);
                  if (next.has(a.id)) next.delete(a.id);
                  else next.add(a.id);
                  setSelected(next);
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>
      ))}

      <button className="btn btn-primary" onClick={() => onSave([...selected])} disabled={busy}>
        {busy ? 'Saving…' : 'Save amenities'}
      </button>
    </div>
  );
}

function PhotosSection({
  detail,
  propertyId,
  accountId,
  onChanged,
}: {
  detail: Detail;
  propertyId: string;
  accountId: string | undefined;
  onChanged(): Promise<void>;
}) {
  const [url, setUrl] = useState('');
  const [caption, setCaption] = useState('');

  const add = useAction(async () => {
    await api.post(withAccount(`/partner/properties/${propertyId}/photos`, accountId), { url, caption: caption || null, room: caption || null });
    setUrl('');
    setCaption('');
    await onChanged();
  });

  const remove = useAction(async (photoId: string) => {
    await api.delete(withAccount(`/partner/properties/${propertyId}/photos/${photoId}`, accountId));
    await onChanged();
  });

  const reorder = useAction(async (order: string[]) => {
    await api.put(withAccount(`/partner/properties/${propertyId}/photos/order`, accountId), { order });
    await onChanged();
  });

  function move(index: number, delta: number) {
    const ids = detail.photos.map((p) => p.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorder.run(ids);
  }

  return (
    <div className="stack stack-4">
      <div className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Add a photo</h2>
        <p className="t-sm muted">
          This build stores image URLs rather than running an upload pipeline. Paste any public image URL.
        </p>
        <Field label="Image URL">
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Room or caption">
          <input className="input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Living room" />
        </Field>
        <button className="btn btn-primary" onClick={() => add.run()} disabled={add.busy || !url}>
          <Plus size={16} /> Add photo
        </button>
        {add.error && <Alert kind="error">{add.error.message}</Alert>}
      </div>

      {detail.photos.length === 0 ? (
        <Empty icon={<Photo size={40} />} title="No photos yet" body="Listings need at least five to publish." />
      ) : (
        <div className="stack stack-2">
          {detail.photos.map((photo, i) => (
            <div key={photo.id} className="card row" style={{ gap: 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt="" style={{ width: 96, height: 72, objectFit: 'cover' }} />
              <div className="grow card-pad" style={{ minWidth: 0 }}>
                <div className="semibold t-sm clamp-1">{photo.caption ?? photo.room ?? 'Untitled'}</div>
                <div className="t-xs muted">{i === 0 ? 'Cover photo' : `Position ${i + 1}`}</div>
              </div>
              <div className="row" style={{ paddingRight: 'var(--sp-2)', gap: 0 }}>
                <button className="icon-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                  ↑
                </button>
                <button className="icon-btn" onClick={() => move(i, 1)} disabled={i === detail.photos.length - 1} aria-label="Move down">
                  ↓
                </button>
                <button className="icon-btn" onClick={() => remove.run(photo.id)} aria-label="Delete photo">
                  <Trash size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PricingSection({
  detail,
  propertyId,
  accountId,
  onSave,
  onLos,
  onChanged,
  busy,
}: {
  detail: Detail;
  propertyId: string;
  accountId: string | undefined;
  onSave(body: unknown): void;
  onLos(discounts: { minNights: number; discountPct: number }[]): void;
  onChanged(): Promise<void>;
  busy: boolean;
}) {
  const p = detail.property;
  const [form, setForm] = useState({
    baseNightlyRate: p.baseNightlyRate / 100,
    cleaningFee: p.cleaningFee / 100,
    securityDeposit: p.securityDeposit / 100,
  });
  const [discounts, setDiscounts] = useState(detail.losDiscounts.map((d) => ({ minNights: d.minNights, discountPct: d.discountPct })));
  const [feeOpen, setFeeOpen] = useState(false);
  const [fee, setFee] = useState({ code: '', label: '', calculation: 'flat', value: '', taxable: true });

  const saveFee = useAction(async () => {
    await api.put(withAccount(`/partner/properties/${propertyId}/fees/${fee.code || fee.label.toLowerCase().replace(/\W+/g, '_')}`, accountId), {
      label: fee.label,
      calculation: fee.calculation,
      value: Math.round(Number(fee.value) * 100),
      taxable: fee.taxable,
      enabled: true,
    });
    setFeeOpen(false);
    setFee({ code: '', label: '', calculation: 'flat', value: '', taxable: true });
    await onChanged();
  });

  const deleteFee = useAction(async (feeId: string) => {
    await api.delete(withAccount(`/partner/properties/${propertyId}/fees/${feeId}`, accountId));
    await onChanged();
  });

  return (
    <div className="stack stack-4">
      <form
        className="card card-pad stack stack-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({
            baseNightlyRate: Math.round(form.baseNightlyRate * 100),
            cleaningFee: Math.round(form.cleaningFee * 100),
            securityDeposit: Math.round(form.securityDeposit * 100),
          });
        }}
      >
        <h2 className="t-lg semibold">Base pricing</h2>
        <p className="t-sm muted">
          Seasonal rate rules and per-date overrides both beat this. It is the price used whenever nothing
          more specific applies.
        </p>

        <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="Base nightly rate">
            <input className="input" type="number" min={0} step="1" value={form.baseNightlyRate} onChange={(e) => setForm({ ...form, baseNightlyRate: Number(e.target.value) })} />
          </Field>
          <Field label="Cleaning fee" hint="Charged once per stay.">
            <input className="input" type="number" min={0} step="1" value={form.cleaningFee} onChange={(e) => setForm({ ...form, cleaningFee: Number(e.target.value) })} />
          </Field>
          <Field label="Security deposit" hint="Authorised, not charged. Excluded from the guest total.">
            <input className="input" type="number" min={0} step="1" value={form.securityDeposit} onChange={(e) => setForm({ ...form, securityDeposit: Number(e.target.value) })} />
          </Field>
        </div>

        <button className="btn btn-primary" disabled={busy}>
          Save pricing
        </button>
      </form>

      <div className="card card-pad stack stack-3">
        <div className="row-between">
          <h2 className="t-lg semibold">Length-of-stay discounts</h2>
          <button className="btn btn-secondary btn-sm" onClick={() => setDiscounts([...discounts, { minNights: 7, discountPct: 10 }])}>
            <Plus size={16} /> Add
          </button>
        </div>

        {discounts.length === 0 && <p className="t-sm muted">No discounts. Longer stays pay the full nightly rate.</p>}

        {discounts.map((d, i) => (
          <div key={i} className="row">
            <span className="t-sm muted" style={{ minWidth: 46 }}>
              From
            </span>
            <input
              className="input"
              type="number"
              min={2}
              style={{ width: 84 }}
              value={d.minNights}
              onChange={(e) => setDiscounts(discounts.map((x, xi) => (xi === i ? { ...x, minNights: Number(e.target.value) } : x)))}
            />
            <span className="t-sm muted">nights, save</span>
            <input
              className="input"
              type="number"
              min={1}
              max={90}
              style={{ width: 84 }}
              value={d.discountPct}
              onChange={(e) => setDiscounts(discounts.map((x, xi) => (xi === i ? { ...x, discountPct: Number(e.target.value) } : x)))}
            />
            <span className="t-sm muted">%</span>
            <button className="icon-btn" onClick={() => setDiscounts(discounts.filter((_, xi) => xi !== i))} aria-label="Remove discount">
              <Trash size={16} />
            </button>
          </div>
        ))}

        <button className="btn btn-primary" onClick={() => onLos(discounts)} disabled={busy}>
          Save discounts
        </button>
      </div>

      <div className="card card-pad stack stack-3">
        <div className="row-between">
          <h2 className="t-lg semibold">Extra fees</h2>
          <button className="btn btn-secondary btn-sm" onClick={() => setFeeOpen(true)}>
            <Plus size={16} /> Add fee
          </button>
        </div>

        {detail.fees.length === 0 && <p className="t-sm muted">No extra fees beyond cleaning.</p>}

        {detail.fees.map((f) => (
          <div key={f.id} className="row-between panel">
            <span className="stack" style={{ gap: 0 }}>
              <span className="semibold t-sm">{f.label}</span>
              <span className="t-xs muted">
                {money(f.value)} · {f.calculation.replace(/_/g, ' ')} · {f.taxable ? 'taxable' : 'not taxed'}
              </span>
            </span>
            <button className="icon-btn" onClick={() => deleteFee.run(f.id)} aria-label={`Delete ${f.label}`}>
              <Trash size={16} />
            </button>
          </div>
        ))}
      </div>

      <div className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Taxes</h2>
        <p className="t-sm muted">Collected from the guest and remitted to the jurisdiction. Never part of your payout.</p>
        {detail.taxes.map((t) => (
          <div key={t.id} className="row-between panel">
            <span className="stack" style={{ gap: 0 }}>
              <span className="semibold t-sm">{t.label}</span>
              <span className="t-xs muted">
                {t.calculation === 'percent' ? `${t.value / 100}%` : money(t.value)} on {t.appliesTo.join(' + ')}
              </span>
            </span>
            <span className={t.enabled ? 'badge badge-ok' : 'badge'}>{t.enabled ? 'Active' : 'Off'}</span>
          </div>
        ))}
      </div>

      <Sheet
        open={feeOpen}
        onClose={() => setFeeOpen(false)}
        title="Add a fee"
        footer={
          <button className="btn btn-primary btn-block" onClick={() => saveFee.run()} disabled={saveFee.busy || !fee.label || !fee.value}>
            Save fee
          </button>
        }
      >
        <div className="stack stack-4">
          <Field label="Name">
            <input className="input" value={fee.label} onChange={(e) => setFee({ ...fee, label: e.target.value })} placeholder="Resort fee" />
          </Field>
          <Field label="How it is calculated">
            <select className="select" value={fee.calculation} onChange={(e) => setFee({ ...fee, calculation: e.target.value })}>
              <option value="flat">Once per stay</option>
              <option value="per_night">Per night</option>
              <option value="per_guest">Per guest</option>
              <option value="per_guest_per_night">Per guest, per night</option>
              <option value="percent_of_rent">Percent of the nightly total</option>
            </select>
          </Field>
          <Field label={fee.calculation === 'percent_of_rent' ? 'Percent' : 'Amount'}>
            <input className="input" type="number" min={0} value={fee.value} onChange={(e) => setFee({ ...fee, value: e.target.value })} />
          </Field>
          <Toggle label="Taxable" hint="Include this fee in the taxable base." checked={fee.taxable} onChange={(taxable) => setFee({ ...fee, taxable })} />
        </div>
      </Sheet>
    </div>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function RulesSection({
  detail,
  onHouseRules,
  onStayRules,
  onProperty,
  busy,
}: {
  detail: Detail;
  onHouseRules(body: unknown): void;
  onStayRules(body: unknown): void;
  onProperty(body: unknown): void;
  busy: boolean;
}) {
  const hr = (detail.houseRules ?? {}) as Record<string, never>;
  const sr = detail.stayRule;

  const [house, setHouse] = useState({
    checkInFrom: (hr.checkInFrom as unknown as string) ?? '16:00',
    checkInTo: (hr.checkInTo as unknown as string) ?? '21:00',
    checkOutBy: (hr.checkOutBy as unknown as string) ?? '10:00',
    petsAllowed: Boolean(hr.petsAllowed),
    petFee: Number(hr.petFee ?? 0) / 100,
    maxPets: Number(hr.maxPets ?? 0),
    smokingAllowed: Boolean(hr.smokingAllowed),
    eventsAllowed: Boolean(hr.eventsAllowed),
    minimumAge: Number(hr.minimumAge ?? 0),
    additionalRules: (hr.additionalRules as unknown as string) ?? '',
  });

  const [stay, setStay] = useState({
    minNights: sr?.minNights ?? 2,
    maxNights: sr?.maxNights ?? 365,
    advanceNoticeDays: sr?.advanceNoticeDays ?? 0,
    bookingWindowDays: sr?.bookingWindowDays ?? 540,
    checkInDays: sr?.checkInDays ?? [],
    turnoverDays: sr?.turnoverDays ?? 0,
  });

  const [instantBook, setInstantBook] = useState(detail.property.instantBook);

  return (
    <div className="stack stack-4">
      <div className="card card-pad stack stack-4">
        <h2 className="t-lg semibold">Booking rules</h2>

        <Toggle
          label="Instant Book"
          hint="Guests book without waiting for you. Listings with it on convert markedly better."
          checked={instantBook}
          onChange={(v) => {
            setInstantBook(v);
            onProperty({ instantBook: v });
          }}
        />

        <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="Minimum nights">
            <input className="input" type="number" min={1} value={stay.minNights} onChange={(e) => setStay({ ...stay, minNights: Number(e.target.value) })} />
          </Field>
          <Field label="Maximum nights">
            <input className="input" type="number" min={1} value={stay.maxNights} onChange={(e) => setStay({ ...stay, maxNights: Number(e.target.value) })} />
          </Field>
          <Field label="Advance notice (days)" hint="0 allows same-day bookings.">
            <input className="input" type="number" min={0} value={stay.advanceNoticeDays} onChange={(e) => setStay({ ...stay, advanceNoticeDays: Number(e.target.value) })} />
          </Field>
          <Field label="Booking window (days)" hint="How far ahead guests can book.">
            <input className="input" type="number" min={30} value={stay.bookingWindowDays} onChange={(e) => setStay({ ...stay, bookingWindowDays: Number(e.target.value) })} />
          </Field>
          <Field label="Turnover gap (nights)" hint="Nights kept free between stays.">
            <input className="input" type="number" min={0} max={3} value={stay.turnoverDays} onChange={(e) => setStay({ ...stay, turnoverDays: Number(e.target.value) })} />
          </Field>
        </div>

        <Field label="Arrival days" hint="Leave all off to accept any day. Peak-season rentals often force Saturdays.">
          <div className="row-wrap">
            {WEEKDAYS.map((day, i) => (
              <button
                key={day}
                className="chip"
                aria-pressed={stay.checkInDays.includes(i)}
                onClick={() =>
                  setStay({
                    ...stay,
                    checkInDays: stay.checkInDays.includes(i)
                      ? stay.checkInDays.filter((d) => d !== i)
                      : [...stay.checkInDays, i],
                  })
                }
              >
                {day}
              </button>
            ))}
          </div>
        </Field>

        <button className="btn btn-primary" onClick={() => onStayRules(stay)} disabled={busy}>
          Save booking rules
        </button>
      </div>

      <div className="card card-pad stack stack-4">
        <h2 className="t-lg semibold">House rules</h2>

        <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
          <Field label="Check-in from">
            <input className="input" type="time" value={house.checkInFrom} onChange={(e) => setHouse({ ...house, checkInFrom: e.target.value })} />
          </Field>
          <Field label="Check-in until">
            <input className="input" type="time" value={house.checkInTo} onChange={(e) => setHouse({ ...house, checkInTo: e.target.value })} />
          </Field>
          <Field label="Check-out by">
            <input className="input" type="time" value={house.checkOutBy} onChange={(e) => setHouse({ ...house, checkOutBy: e.target.value })} />
          </Field>
          <Field label="Minimum guest age" hint="0 for no restriction.">
            <input className="input" type="number" min={0} value={house.minimumAge} onChange={(e) => setHouse({ ...house, minimumAge: Number(e.target.value) })} />
          </Field>
        </div>

        <Toggle label="Pets allowed" checked={house.petsAllowed} onChange={(petsAllowed) => setHouse({ ...house, petsAllowed })} />
        {house.petsAllowed && (
          <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
            <Field label="Pet fee (per pet)">
              <input className="input" type="number" min={0} value={house.petFee} onChange={(e) => setHouse({ ...house, petFee: Number(e.target.value) })} />
            </Field>
            <Field label="Maximum pets">
              <input className="input" type="number" min={0} max={5} value={house.maxPets} onChange={(e) => setHouse({ ...house, maxPets: Number(e.target.value) })} />
            </Field>
          </div>
        )}
        <Toggle label="Smoking allowed" checked={house.smokingAllowed} onChange={(smokingAllowed) => setHouse({ ...house, smokingAllowed })} />
        <Toggle label="Events allowed" checked={house.eventsAllowed} onChange={(eventsAllowed) => setHouse({ ...house, eventsAllowed })} />

        <Field label="Anything else guests must know">
          <textarea className="textarea" value={house.additionalRules} onChange={(e) => setHouse({ ...house, additionalRules: e.target.value })} />
        </Field>

        <button
          className="btn btn-primary"
          onClick={() =>
            onHouseRules({
              ...house,
              petFee: Math.round(house.petFee * 100),
              minimumAge: house.minimumAge || null,
              additionalRules: house.additionalRules || null,
            })
          }
          disabled={busy}
        >
          Save house rules
        </button>
      </div>

      {detail.cancellationPolicy && (
        <div className="card card-pad stack stack-2">
          <h2 className="t-lg semibold">Cancellation policy</h2>
          <div className="panel">
            <div className="semibold">{detail.cancellationPolicy.label}</div>
            <div className="t-sm dim">{detail.cancellationPolicy.description}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChannelsSection({
  detail,
  propertyId,
  accountId,
  onChanged,
}: {
  detail: Detail;
  propertyId: string;
  accountId: string | undefined;
  onChanged(): Promise<void>;
}) {
  const sync = useAction(async (channelId: string) => {
    await api.post(withAccount(`/partner/properties/${propertyId}/channels/${channelId}/sync`, accountId));
    await onChanged();
  });

  const toggle = useAction(async (channelId: string, enabled: boolean) => {
    await api.patch(withAccount(`/partner/properties/${propertyId}/channels/${channelId}`, accountId), { enabled });
    await onChanged();
  });

  return (
    <div className="stack stack-4">
      <div className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Calendar sync</h2>
        <p className="t-sm muted">
          Import another site&apos;s calendar so their bookings block yours, and give them this listing&apos;s
          feed so yours block theirs. Reservations taken here always win over an imported block.
        </p>
      </div>

      {detail.channels.map((channel) => (
        <div key={channel.id} className="card card-pad stack stack-3">
          <div className="row-between">
            <span className="semibold">{titleCase(channel.channel)}</span>
            <span className={channel.enabled ? 'badge badge-ok' : 'badge'}>{channel.enabled ? 'On' : 'Off'}</span>
          </div>

          <Field label="Import URL" hint="Their .ics feed. Their booked nights get blocked here.">
            <input className="input" defaultValue={channel.icalUrl ?? ''} readOnly />
          </Field>

          <Field label="Export URL" hint="Give this to the other site so your bookings block there.">
            <input className="input" value={channel.exportUrl} readOnly onFocus={(e) => e.currentTarget.select()} />
          </Field>

          <div className="row-wrap">
            <button className="btn btn-secondary btn-sm" onClick={() => sync.run(channel.id)} disabled={sync.busy || !channel.enabled}>
              <Sync size={16} /> Sync now
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => toggle.run(channel.id, !channel.enabled)}>
              {channel.enabled ? 'Disable' : 'Enable'}
            </button>
            {channel.lastSyncStatus && <span className="t-xs muted">Last sync: {channel.lastSyncStatus}</span>}
          </div>

          {sync.error && <Alert kind="error">{sync.error.message}</Alert>}
        </div>
      ))}
    </div>
  );
}
