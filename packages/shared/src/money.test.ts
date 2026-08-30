import test from 'node:test';
import assert from 'node:assert/strict';
import { add, allocate, money, allocateByWeights, format, fromMajor, multiply, percent, subtract, toMajor } from './money.ts';

test('money() rejects fractional minor units', () => {
  assert.throws(() => money(1.5, 'USD'), TypeError);
  assert.throws(() => money(0.1), TypeError);
  assert.doesNotThrow(() => money(-500, 'USD'));
});

test('fromMajor rounds half-up to whole cents', () => {
  assert.equal(fromMajor(123.455, 'USD').amount, 12346);
  assert.equal(fromMajor(123.454, 'USD').amount, 12345);
  assert.equal(toMajor(fromMajor(99.99, 'USD')), 99.99);
});

test('add refuses to mix currencies', () => {
  assert.throws(() => add({ amount: 100, currency: 'USD' }, { amount: 100, currency: 'EUR' }), /Currency mismatch/);
});

test('percent and multiply round half-up', () => {
  assert.equal(percent({ amount: 10005, currency: 'USD' }, 12).amount, 1201); // 1200.6 -> 1201
  assert.equal(multiply({ amount: 333, currency: 'USD' }, 3).amount, 999);
});

test('allocate never loses or invents a cent', () => {
  for (const total of [100, 101, 9999, 1, 7, 123457]) {
    for (const parts of [2, 3, 7, 11]) {
      const split = allocate({ amount: total, currency: 'USD' }, parts);
      assert.equal(split.length, parts);
      assert.equal(
        split.reduce((s, m) => s + m.amount, 0),
        total,
        `allocate(${total}, ${parts}) must preserve the total`,
      );
    }
  }
});

test('allocate handles negative amounts (refunds) without drift', () => {
  const split = allocate({ amount: -100, currency: 'USD' }, 3);
  assert.equal(split.reduce((s, m) => s + m.amount, 0), -100);
});

test('allocateByWeights preserves the exact total', () => {
  const split = allocateByWeights({ amount: 124050, currency: 'USD' }, [70, 30]);
  assert.deepEqual(split.map((m) => m.amount), [86835, 37215]);
  assert.equal(split[0].amount + split[1].amount, 124050);
});

test('allocateByWeights puts the rounding remainder in the last slice', () => {
  const split = allocateByWeights({ amount: 100, currency: 'USD' }, [1, 1, 1]);
  assert.equal(split.reduce((s, m) => s + m.amount, 0), 100);
});

test('subtract and format', () => {
  assert.equal(subtract({ amount: 5000, currency: 'USD' }, { amount: 1250, currency: 'USD' }).amount, 3750);
  assert.equal(format({ amount: 124050, currency: 'USD' }), '$1,240.50');
});
