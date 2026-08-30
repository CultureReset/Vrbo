import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  eachNight,
  endOfMonth,
  isCalendarDate,
  isWeekendNight,
  nightsBetween,
  rangesOverlap,
} from './dates.ts';

test('isCalendarDate rejects impossible dates that Date.parse would roll over', () => {
  assert.equal(isCalendarDate('2026-02-28'), true);
  assert.equal(isCalendarDate('2026-02-31'), false);
  assert.equal(isCalendarDate('2026-13-01'), false);
  assert.equal(isCalendarDate('2026-6-1'), false);
  assert.equal(isCalendarDate(''), false);
});

test('leap years are handled', () => {
  assert.equal(isCalendarDate('2028-02-29'), true);
  assert.equal(isCalendarDate('2027-02-29'), false);
});

test('nights are check-in inclusive, check-out exclusive', () => {
  assert.equal(nightsBetween('2026-06-01', '2026-06-04'), 3);
  assert.deepEqual(eachNight('2026-06-01', '2026-06-04'), ['2026-06-01', '2026-06-02', '2026-06-03']);
  assert.deepEqual(eachNight('2026-06-01', '2026-06-01'), []);
});

test('date arithmetic crosses month and year boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(nightsBetween('2026-12-28', '2027-01-04'), 7);
});

test('DST does not shift a stay — dates are civil, not instants', () => {
  // US DST begins 2026-03-08. A stay across it must still be 3 nights.
  assert.equal(nightsBetween('2026-03-07', '2026-03-10'), 3);
  // And ends 2026-11-01.
  assert.equal(nightsBetween('2026-10-31', '2026-11-03'), 3);
});

test('weekend nights are Friday and Saturday', () => {
  assert.equal(isWeekendNight('2026-06-05'), true); // Friday
  assert.equal(isWeekendNight('2026-06-06'), true); // Saturday
  assert.equal(isWeekendNight('2026-06-07'), false); // Sunday
});

test('half-open ranges only overlap when they truly share a night', () => {
  // Back-to-back stays: one checks out the morning the next checks in.
  assert.equal(rangesOverlap('2026-06-01', '2026-06-04', '2026-06-04', '2026-06-07'), false);
  assert.equal(rangesOverlap('2026-06-01', '2026-06-05', '2026-06-04', '2026-06-07'), true);
});

test('endOfMonth handles February in leap and non-leap years', () => {
  assert.equal(endOfMonth('2028-02-10'), '2028-02-29');
  assert.equal(endOfMonth('2027-02-10'), '2027-02-28');
  assert.equal(endOfMonth('2026-12-01'), '2026-12-31');
});
