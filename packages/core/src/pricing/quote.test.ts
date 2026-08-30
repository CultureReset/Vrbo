import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, type TestContext } from '@vrbo/db/testing';
import { rates as rateRepo, properties as propertyRepo } from '@vrbo/db/repositories';
import type { GuestCounts, Quote } from '@vrbo/shared/types';
import { addDays, today } from '@vrbo/shared/dates';
import '../bootstrap.ts';
import { buildQuote } from './quote.ts';
import { configure, resetConfig, withModules } from '../modules/registry.ts';

let ctx: TestContext;

before(() => {
  ctx = createTestDatabase();
});
after(() => {
  resetConfig();
  ctx.close();
});

const guests = (adults = 2, children = 0, pets = 0): GuestCounts => ({
  adults,
  children,
  infants: 0,
  pets,
});

function quote(propertyId: string, checkIn: string, nights: number, g = guests()): Quote {
  return buildQuote(
    { propertyId, checkIn, checkOut: addDays(checkIn, nights), guests: g },
    { includeHostPayout: true },
    ctx.db,
  );
}

/**
 * Scans forward for a window the property will actually accept. Arrival-day
 * rules, minimum stays and owner-blocked nights are all real in the seed, so a
 * hard-coded date makes a brittle fixture. Grows the stay when a rate rule
 * demands a longer minimum.
 */
function cleanWindow(
  key: string,
  offset: number,
  nights: number,
  g = guests(),
  maxScan = 200,
): { propertyId: string; checkIn: string; nights: number; quote: Quote } {
  const propertyId = ctx.property(key);
  let want = nights;

  for (let i = 0; i < maxScan; i++) {
    const checkIn = addDays(today(), offset + i);
    const q = quote(propertyId, checkIn, want, g);
    if (q.errors.length === 0) return { propertyId, checkIn, nights: want, quote: q };

    const min = q.errors.find((e) => e.code === 'min_nights');
    if (min) want = Math.max(want, Number((min.meta as { required?: number })?.required ?? want));
  }
  throw new Error(`No bookable ${nights}-night window for ${key} near +${offset} days.`);
}

test('the breakdown reconciles to the total', () => {
  const { quote: q } = cleanWindow('destin_condo', 45, 5);

  const fromComponents = q.subtotal + q.discountTotal + q.feeTotal + q.taxTotal + q.serviceFee;
  assert.equal(q.total, fromComponents, 'component totals must equal the grand total');

  const fromLines = q.lines.reduce((s, l) => s + l.amount, 0);
  assert.equal(q.total, fromLines, 'displayed lines must sum to the grand total');
});

test('the payment schedule always sums to the total, to the cent', () => {
  for (const offset of [3, 45, 120, 300]) {
    const { quote: q } = cleanWindow('destin_condo', offset, 4);
    assert.equal(
      q.schedule.reduce((s, e) => s + e.amount, 0),
      q.total,
      `schedule must reconcile for a stay ~${offset} days out`,
    );
  }
});

test('near stays are paid in full; distant stays split into deposit and balance', () => {
  // Scan tightly so the search cannot wander across the 60-day threshold.
  const near = cleanWindow('destin_condo', 5, 4, guests(), 30);
  assert.deepEqual(near.quote.schedule.map((s) => s.kind), ['full']);

  const far = cleanWindow('destin_condo', 200, 4, guests(), 30);
  assert.deepEqual(far.quote.schedule.map((s) => s.kind), ['deposit', 'balance']);
  assert.ok(far.quote.schedule[1].dueDate > today(), 'the balance is never due before booking');
});

test('seasonal rate rules beat the base rate, and priority decides between rules', () => {
  const propertyId = ctx.property('aspen_chalet');
  const property = propertyRepo.findPropertyById(propertyId, ctx.db)!;
  const checkIn = addDays(today(), 30);

  const window = { startDate: checkIn, endDate: addDays(checkIn, 10) };
  rateRepo.createRateRule(
    { propertyId, name: 'low priority', ...window, nightlyRate: 11100, weekendRate: null, minNights: null, priority: 5, enabled: true },
    ctx.db,
  );
  rateRepo.createRateRule(
    { propertyId, name: 'high priority', ...window, nightlyRate: 22200, weekendRate: null, minNights: null, priority: 90, enabled: true },
    ctx.db,
  );

  const q = quote(propertyId, checkIn, 3);
  assert.ok(q.perNight.every((n) => n.amount === 22200), 'the highest priority rule must win');
  assert.ok(q.perNight.every((n) => n.source === 'rate_rule'));
  assert.notEqual(q.perNight[0].amount, property.baseNightlyRate);
});

test('a per-date override beats every rate rule', () => {
  const propertyId = ctx.property('tahoe_cabin');
  const checkIn = addDays(today(), 25);
  rateRepo.setAvailabilityRange(propertyId, checkIn, addDays(checkIn, 1), { rateOverride: 99900 }, ctx.db);

  const q = quote(propertyId, checkIn, 2);
  assert.equal(q.perNight[0].amount, 99900);
  assert.equal(q.perNight[0].source, 'date_override');
});

test('length-of-stay discounts apply at their threshold, not before', () => {
  // Austin discounts 15% from 7 nights.
  const seven = cleanWindow('austin_loft', 40, 7);
  assert.equal(seven.nights, 7);

  const six = quote(seven.propertyId, seven.checkIn, 6);

  assert.equal(six.discountTotal, 0, 'six nights is below the seven-night threshold');
  assert.ok(seven.quote.discountTotal < 0, 'seven nights must be discounted');
  assert.equal(seven.quote.discountTotal, -Math.round(seven.quote.subtotal * 0.15));
});

test('best_single takes the largest discount; stacked applies them in sequence', () => {
  const { propertyId, checkIn, nights } = cleanWindow('austin_loft', 40, 8);

  configure({ discountStrategy: 'best_single' });
  const single = quote(propertyId, checkIn, nights);
  configure({ discountStrategy: 'stacked' });
  const stacked = quote(propertyId, checkIn, nights);
  resetConfig();

  assert.equal(single.lines.filter((l) => l.kind === 'discount').length, 1);
  assert.ok(
    Math.abs(stacked.discountTotal) >= Math.abs(single.discountTotal),
    'stacking must never discount less than the single best',
  );
});

test('a flat per-night tax scales with nights, not with price', () => {
  const { quote: q, nights } = cleanWindow('savannah_townhome', 60, 3);
  const flat = q.lines.find((l) => l.code === 'savannah_fee');
  assert.ok(flat, 'the flat_per_night tax must appear');
  assert.equal(flat!.amount, 500 * nights);
});

test('long stays hit the transient-tax exemption', () => {
  // Florida exempts stays of 182+ nights. The stay breaches the 90-night
  // maximum, but the tax ladder still runs so the exemption is observable.
  const q = quote(ctx.property('destin_condo'), addDays(today(), 30), 200);
  const exempt = q.lines.filter((l) => l.kind === 'tax' && l.label.includes('exempt'));
  assert.ok(exempt.length > 0, 'a 200-night stay must trigger the exemption');
  assert.ok(exempt.every((l) => l.amount === 0));
});

test('guest-count fees only bite above their threshold', () => {
  const { propertyId, checkIn, nights } = cleanWindow('scottsdale_villa', 50, 3, guests(8));
  const feeOf = (q: Quote) => q.lines.find((l) => l.code === 'extra_guest')?.amount ?? 0;

  assert.equal(feeOf(quote(propertyId, checkIn, nights, guests(6))), 0, 'six is at the threshold, not above');
  assert.equal(feeOf(quote(propertyId, checkIn, nights, guests(8))), 3500 * 2 * nights);
});

test('infants never count toward occupancy or per-guest fees', () => {
  const { propertyId, checkIn, nights } = cleanWindow('scottsdale_villa', 90, 3, guests(8));
  const withInfants = buildQuote(
    {
      propertyId,
      checkIn,
      checkOut: addDays(checkIn, nights),
      guests: { adults: 8, children: 0, infants: 3, pets: 0 },
    },
    {},
    ctx.db,
  );
  assert.equal(withInfants.errors.length, 0, 'infants must not breach the 8-guest maximum');
});

test('pets are refused where house rules forbid them', () => {
  const q = quote(ctx.property('aspen_chalet'), addDays(today(), 120), 3, guests(2, 0, 1));
  assert.ok(q.errors.some((e) => e.code === 'pets_not_allowed'));
});

test('the host nets rent and fees less commission, never tax or service fee', () => {
  const { quote: q } = cleanWindow('gatlinburg_cabin', 45, 4);
  const hostRevenue = q.subtotal + q.discountTotal + q.feeTotal;
  // Ridgeline Cabins is on 5% commission.
  assert.equal(q.hostPayout, hostRevenue - Math.round(hostRevenue * 0.05));
  assert.ok(q.hostPayout! < q.total - q.taxTotal, 'the host never receives the tax');
});

test('a swapped-in service fee module changes the total and nothing else', () => {
  const { propertyId, checkIn, nights } = cleanWindow('gatlinburg_cabin', 44, 3);

  const standard = quote(propertyId, checkIn, nights);
  const zeroFee = withModules({ serviceFee: { name: 'zero-fee', apply: () => null } }, () =>
    quote(propertyId, checkIn, nights),
  );

  assert.ok(standard.serviceFee > 0);
  assert.equal(zeroFee.serviceFee, 0);
  assert.equal(zeroFee.total, standard.total - standard.serviceFee);
  assert.equal(zeroFee.subtotal, standard.subtotal, 'swapping one module must not disturb the others');
});

test('an inverted date range is refused rather than priced', () => {
  const checkIn = addDays(today(), 30);
  const q = quote(ctx.property('austin_loft'), checkIn, -2);
  assert.deepEqual(q.errors.map((e) => e.code), ['invalid_range']);
  assert.equal(q.total, 0);
});
