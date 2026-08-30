/** End-to-end smoke: traveler books, host manages, admin observes. */
const BASE = 'http://localhost:4000/api';
const usd = (c) => `$${(c / 100).toFixed(2)}`;
let failures = 0;

function check(label, cond, extra = '') {
  console.log(`  ${cond ? '✓' : '✗'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
}

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}

const login = async (email) => {
  const r = await call('POST', '/auth/login', { body: { email, password: 'Password123!' } });
  if (r.status !== 200) throw new Error(`login ${email} failed: ${JSON.stringify(r.json)}`);
  return r.json.token;
};

console.log('\n=== AUTH ===');
const traveler = await login('jordan@example.com');
const host = await login('priya@coastalescapes.example');
const admin = await login('admin@vrbo.local');
check('three roles signed in', Boolean(traveler && host && admin));

const bad = await call('POST', '/auth/login', { body: { email: 'jordan@example.com', password: 'wrong' } });
check('wrong password rejected', bad.status === 401, `status ${bad.status}`);

const me = await call('GET', '/auth/me', { token: host });
check('host sees partner account', me.json.accounts.length > 0, me.json.accounts[0]?.displayName);

console.log('\n=== PUBLIC SEARCH ===');
const anon = await call('GET', '/search?q=Florida');
check('anonymous search works', anon.status === 200 && anon.json.total > 0, `${anon.json.total} results`);

const facets = await call('GET', '/search?amenities=pool&adults=6');
check('amenity filter + facets', facets.json.total > 0 && facets.json.facets.propertyTypes.length > 0,
  `${facets.json.total} results, types: ${facets.json.facets.propertyTypes.map(f=>f.value).join(',')}`);

const propertyId = anon.json.results[0].property.id;
const detail = await call('GET', `/properties/${propertyId}`);
check('listing detail composite', detail.json.photos.length > 0 && detail.json.amenities.length > 0,
  `${detail.json.photos.length} photos, ${detail.json.amenities.length} amenities, ${detail.json.reviews.count} reviews`);
check('host profile present', Boolean(detail.json.host?.displayName), detail.json.host?.displayName);
check('exact address hidden from public', detail.json.property.locationPrecision === 'approximate');

console.log('\n=== QUOTE ===');
const avail = await call('GET', `/properties/${propertyId}/availability`);
const taken = new Set(avail.json.unavailable);
const iso = (d) => d.toISOString().slice(0, 10);
let checkIn = null;
for (let i = 30; i < 200 && !checkIn; i++) {
  const start = new Date(Date.now() + i * 86400000);
  const window = Array.from({ length: 5 }, (_, k) => iso(new Date(start.getTime() + k * 86400000)));
  if (window.every((d) => !taken.has(d))) checkIn = window[0];
}
const checkOut = iso(new Date(new Date(checkIn).getTime() + 5 * 86400000));

const quote = await call('GET', `/properties/${propertyId}/quote?checkIn=${checkIn}&checkOut=${checkOut}&adults=4`);
const q = quote.json;
check('quote priced', q.errors.length === 0, `${q.nights} nights, total ${usd(q.total)}`);
const sum = q.subtotal + q.discountTotal + q.feeTotal + q.taxTotal + q.serviceFee;
check('quote reconciles', q.total === sum, `${q.total} vs ${sum}`);
check('schedule reconciles', q.schedule.reduce((s, e) => s + e.amount, 0) === q.total);
check('host payout hidden from travelers', q.hostPayout === undefined);

console.log('\n=== BOOKING ===');
const anonBook = await call('POST', '/bookings', { body: { propertyId, checkIn, checkOut, adults: 4 } });
check('anonymous booking rejected', anonBook.status === 401, `status ${anonBook.status}`);

const booked = await call('POST', '/bookings', {
  token: traveler,
  body: { propertyId, checkIn, checkOut, adults: 4, message: 'Looking forward to it!' },
});
check('booking created', booked.status === 201, booked.json.booking?.reference);
const bookingId = booked.json.booking.id;
check('quote frozen onto booking', booked.json.booking.quote.total === q.total);

const dupe = await call('POST', '/bookings', { token: traveler, body: { propertyId, checkIn, checkOut, adults: 2 } });
check('double-booking refused', dupe.status === 409, `status ${dupe.status}`);

const trip = await call('GET', `/bookings/${bookingId}`, { token: traveler });
check('trip detail shows payments', trip.json.payments?.paid > 0, `paid ${usd(trip.json.payments.paid)}`);
check('address released after confirmation', Boolean(trip.json.address?.address1), trip.json.address?.address1);
check('refund preview present', Boolean(trip.json.refundPreview), trip.json.refundPreview?.explanation?.slice(0, 60));

const otherTraveler = await login('sam@example.com');
const peek = await call('GET', `/bookings/${bookingId}`, { token: otherTraveler });
check('other traveler cannot read the booking', peek.status === 403, `status ${peek.status}`);

console.log('\n=== PARTNER / PMS ===');
const dash = await call('GET', '/partner/dashboard', { token: host });
check('dashboard loads', dash.status === 200,
  `revenue ${usd(dash.json.dashboard.totals.revenue)}, occupancy ${dash.json.dashboard.totals.occupancyPct}%`);

const cal = await call('GET', `/partner/properties/${propertyId}/calendar`, { token: host });
const bookedNight = cal.json.nights.find((n) => n.date === checkIn);
check('calendar shows the new reservation', bookedNight?.status === 'booked',
  `${bookedNight?.bookingReference} · ${usd(bookedNight?.rate ?? 0)} via ${bookedNight?.rateSource}`);
check('calendar guest name visible to host', Boolean(bookedNight?.guestName), bookedNight?.guestName);

const blockFrom = iso(new Date(Date.now() + 400 * 86400000));
const blockTo = iso(new Date(Date.now() + 403 * 86400000));
const blocked = await call('PATCH', `/partner/properties/${propertyId}/calendar`, {
  token: host, body: { from: blockFrom, to: blockTo, status: 'blocked', note: 'Maintenance' },
});
check('bulk calendar block', blocked.status === 200 && blocked.json.changed === 3, `${blocked.json.changed} nights`);

const overwrite = await call('PATCH', `/partner/properties/${propertyId}/calendar`, {
  token: host, body: { from: checkIn, to: checkOut, status: 'blocked' },
});
check('cannot block over a reservation', overwrite.status === 400, overwrite.json.error?.message?.slice(0, 60));

const reservations = await call('GET', '/partner/reservations', { token: host });
check('reservation list', reservations.json.total > 0, `${reservations.json.total} reservations`);

const earnings = await call('GET', '/partner/earnings', { token: host });
check('earnings overview', earnings.status === 200,
  `paid ${usd(earnings.json.overview.paidToDate)}, next ${usd(earnings.json.overview.nextPayout?.net ?? 0)}`);

console.log('\n=== PERMISSIONS ===');
const asTraveler = await call('GET', '/partner/dashboard', { token: traveler });
check('traveler blocked from partner dashboard', asTraveler.status === 403, `status ${asTraveler.status}`);

const scoped = await login('coord@summitstays.example');
const scopedProps = await call('GET', '/partner/properties', { token: scoped });
check('scoped staff sees only assigned listings', scopedProps.json.length === 2,
  scopedProps.json.map((p) => p.property.reference).join(', '));

const readOnly = await call('GET', '/partner/properties', { token: await login('books@coastalescapes.example') });
const acctId = me.json.accounts[0].id;
const accountantWrite = await call('POST', '/partner/properties', {
  token: await login('books@coastalescapes.example'), body: { accountId: acctId },
});
check('accountant cannot create listings', accountantWrite.status === 403, `status ${accountantWrite.status}`);

const foreign = await call('GET', `/partner/properties/${propertyId}`, { token: scoped });
check('cross-account property access refused', foreign.status === 403, `status ${foreign.status}`);

console.log('\n=== CANCELLATION ===');
const cancelled = await call('POST', `/bookings/${bookingId}/cancel`, {
  token: traveler, body: { reason: 'Plans changed' },
});
check('cancellation processed', cancelled.status === 200,
  `refund ${usd(cancelled.json.refund.totalRefund)} (${cancelled.json.refund.refundPct}%)`);
check('refund never exceeds total', cancelled.json.refund.totalRefund <= booked.json.booking.total);

const freed = await call('GET', `/partner/properties/${propertyId}/calendar?from=${checkIn}&to=${checkIn}`, { token: host });
check('nights released after cancellation', freed.json.nights[0].status === 'available');

console.log('\n=== ADMIN ===');
const stats = await call('GET', '/admin/stats', { token: admin });
check('admin stats', stats.status === 200,
  `${stats.json.publishedListings} listings, ${stats.json.bookings.total} bookings, GBV ${usd(stats.json.grossBookingValue)}`);

const modules = await call('GET', '/admin/modules', { token: admin });
check('module registry exposed', modules.json.modules.length === 7,
  modules.json.modules.map((m) => m.name).join(','));

const nonAdmin = await call('GET', '/admin/stats', { token: host });
check('non-admin blocked', nonAdmin.status === 403, `status ${nonAdmin.status}`);

console.log('\n=== ICAL ===');
const channels = await call('GET', `/partner/properties/${propertyId}/channels`, { token: host });
const token = channels.json[0]?.exportToken;
await call('PATCH', `/partner/properties/${propertyId}/channels/${channels.json[0].id}`, {
  token: host, body: { enabled: true, direction: 'both' },
});
const ics = await fetch(`${BASE}/ical/${token}.ics`);
const icsText = await ics.text();
check('iCal feed served', ics.status === 200 && icsText.startsWith('BEGIN:VCALENDAR'),
  `${icsText.split('BEGIN:VEVENT').length - 1} events`);

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}\n`);
process.exit(failures === 0 ? 0 : 1);
