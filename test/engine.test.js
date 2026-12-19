import test from 'node:test';
import assert from 'node:assert/strict';
import {
  monthlyPayment,
  normalise,
  steady,
  edge,
  breakeven,
  riskStudy,
  afterTax,
} from '../src/engine.js';

const base = {
  balance: 400000,
  rate: 0.065,
  years: 30,
  extra: 500,
  lump: 0,
  ret: 0.08,
  vol: 0.16,
  cgt: 0,
  deduct: 0,
};

test('monthly payment matches the standard amortization formula', () => {
  // $400k, 6.5%, 30 years -> $2,528.27
  assert.ok(Math.abs(monthlyPayment(400000, 0.065, 360) - 2528.27) < 0.01);
  assert.equal(monthlyPayment(1200, 0, 12), 100);
});

test('no extra cash: the loan amortizes to zero on schedule', () => {
  const n = normalise({ ...base, extra: 0 });
  const r = steady(n, 1);
  assert.equal(r.payoffMonth, 360);
  assert.ok(r.balance < 1e-6);
  // Total interest = payments - principal
  assert.ok(Math.abs(r.interest - (n.payment * 360 - 400000)) < 0.5);
});

test('prepaying shortens the loan and cuts interest', () => {
  const n = normalise(base);
  const plain = steady(normalise({ ...base, extra: 0 }), 1);
  const pre = steady(n, 1);
  assert.ok(pre.payoffMonth < 360);
  assert.ok(pre.interest < plain.interest);
});

test('every strategy spends the same cash', () => {
  // With a 0% market and no taxes, money is conserved: net worth at the end
  // equals cash spent minus interest paid minus starting balance.
  const n = normalise({ ...base, ret: 0 });
  for (const s of [0, 0.5, 1]) {
    const r = steady(n, s);
    const spent = (n.payment + n.extra) * n.horizonMonths;
    assert.ok(Math.abs(r.netWorth - (spent - r.interest - n.balance)) < 1e-3);
  }
});

test('with no taxes, breakeven return equals the mortgage rate', () => {
  const n = normalise(base);
  const be = breakeven(n);
  // Monthly compounding of the loan vs a yearly-quoted market return:
  // they tie where (1+r)^(1/12) = 1 + rate/12.
  const expected = Math.pow(1 + 0.065 / 12, 12) - 1;
  assert.ok(Math.abs(be - expected) < 1e-5, `got ${be}, want ${expected}`);
  assert.ok(Math.abs(edge(n, be)) < 1);
});

test('tax on gains pushes the breakeven up; deducting interest pulls it down', () => {
  const plain = breakeven(normalise(base));
  const taxed = breakeven(normalise({ ...base, cgt: 0.15 }));
  const deducted = breakeven(normalise({ ...base, deduct: 0.24 }));
  assert.ok(taxed > plain);
  assert.ok(deducted < plain);
});

test('investing wins above breakeven, prepaying wins below', () => {
  const n = normalise({ ...base, cgt: 0.15 });
  const be = breakeven(n);
  assert.ok(edge(n, be + 0.01) > 0);
  assert.ok(edge(n, be - 0.01) < 0);
});

test('no spare cash means nothing to compare', () => {
  assert.equal(breakeven(normalise({ ...base, extra: 0 })), null);
});

test('lump sum alone is compared too', () => {
  const n = normalise({ ...base, extra: 0, lump: 50000 });
  assert.ok(breakeven(n) !== null);
  const r = steady(n, 1);
  assert.ok(r.payoffMonth < 360);
});

test('lump bigger than the loan pays it off today and invests the rest', () => {
  const n = normalise({ ...base, balance: 10000, lump: 50000, extra: 0 });
  const r = steady(n, 1, 0, true);
  assert.equal(r.payoffMonth, 0);
  assert.equal(r.path[0].portfolio, 40000);
});

test('a shorter horizon compares earlier and keeps the balance as debt', () => {
  const n = normalise({ ...base, horizon: 10 });
  assert.equal(n.horizonMonths, 120);
  const r = steady(n, 0);
  assert.ok(r.balance > 0);
});

test('after-tax value only taxes gains', () => {
  assert.equal(afterTax(150, 100, 0.2), 140);
  assert.equal(afterTax(80, 100, 0.2), 80);
});

test('risk study is deterministic for a seed and orders its percentiles', () => {
  const n = normalise(base);
  const a = riskStudy(n, [0, 0.5, 1], 200, 3);
  const b = riskStudy(n, [0, 0.5, 1], 200, 3);
  assert.deepEqual(a.byShare, b.byShare);
  for (const s of a.byShare) assert.ok(s.p10 <= s.median && s.median <= s.p90);
  assert.ok(a.investWinChance >= 0 && a.investWinChance <= 1);
  // Prepaying everything carries less spread than investing everything.
  const inv = a.byShare[0];
  const pre = a.byShare[2];
  assert.ok(inv.p90 - inv.p10 > pre.p90 - pre.p10);
});

test('zero volatility risk study matches the steady run', () => {
  const n = normalise({ ...base, vol: 0 });
  const r = riskStudy(n, [0, 1], 20, 1);
  assert.ok(Math.abs(r.byShare[0].median - steady(n, 0).netWorth) < 1e-3);
  assert.ok(Math.abs(r.byShare[1].median - steady(n, 1).netWorth) < 1e-3);
});
