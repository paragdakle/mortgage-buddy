// Mortgage Buddy - calculation engine.
// Pure functions, no DOM. Runs in the browser and under `node --test`.
//
// The question it answers: you have some spare cash each month (and maybe a
// lump sum today). Should it go to extra mortgage principal, into an index
// fund, or a mix? Every strategy spends exactly the same cash each month
// (regular payment + extra), so the comparison is fair. Once a strategy has
// paid the mortgage off, its whole monthly budget goes into the market.

/** Monthly principal-and-interest payment for a fully amortizing loan. */
export function monthlyPayment(balance, annualRate, months) {
  if (months <= 0) return balance;
  const i = annualRate / 12;
  if (i === 0) return balance / months;
  return (balance * i) / (1 - Math.pow(1 + i, -months));
}

/** Monthly growth factor that compounds to the given yearly return. */
export function monthlyFactor(annualReturn) {
  return Math.pow(1 + annualReturn, 1 / 12);
}

/**
 * Normalise user inputs into the numbers the simulator needs.
 * @param {object} p
 * @param {number} p.balance        remaining loan balance
 * @param {number} p.rate           mortgage rate, yearly, e.g. 0.065
 * @param {number} p.years          years left on the loan
 * @param {number} p.extra          spare cash per month
 * @param {number} [p.lump]         spare cash available today
 * @param {number} p.ret            expected yearly market return (typical year, compounded)
 * @param {number} [p.vol]          yearly volatility of market returns
 * @param {number} [p.cgt]          tax rate on investment gains when you sell
 * @param {number} [p.deduct]       marginal tax rate if you deduct mortgage interest, else 0
 * @param {number} [p.horizon]      years until you compare (defaults to the loan's end)
 */
export function normalise(p) {
  const months = Math.max(1, Math.round(p.years * 12));
  const horizonMonths = Math.max(
    1,
    Math.min(months, Math.round((p.horizon ?? p.years) * 12)),
  );
  return {
    balance: Math.max(0, p.balance),
    rate: p.rate,
    months,
    horizonMonths,
    payment: monthlyPayment(Math.max(0, p.balance), p.rate, months),
    extra: Math.max(0, p.extra),
    lump: Math.max(0, p.lump ?? 0),
    ret: p.ret,
    vol: Math.max(0, p.vol ?? 0),
    cgt: Math.min(1, Math.max(0, p.cgt ?? 0)),
    deduct: Math.min(1, Math.max(0, p.deduct ?? 0)),
  };
}

/**
 * Simulate one strategy month by month.
 * @param {ReturnType<typeof normalise>} n
 * @param {number} share        fraction of the spare cash sent to the mortgage (0..1)
 * @param {(m:number)=>number} growth  growth factor of the market in month m (1-based)
 * @param {boolean} [track]     record a month-by-month path
 */
export function simulate(n, share, growth, track = false) {
  const i = n.rate / 12;
  let bal = n.balance;
  let port = 0;
  let basis = 0;
  let interest = 0;
  let payoffMonth = bal <= 0 ? 0 : null;
  const path = track ? [] : null;

  const invest = (x) => {
    port += x;
    basis += x;
  };

  // Lump sum today.
  if (n.lump > 0) {
    const toLoan = Math.min(bal, n.lump * share);
    bal -= toLoan;
    invest(n.lump - toLoan);
    if (bal <= 1e-9 && payoffMonth === null) {
      bal = 0;
      payoffMonth = 0;
    }
  }
  if (track) path.push(point(0));

  for (let m = 1; m <= n.horizonMonths; m++) {
    port *= growth(m);
    let budget = n.payment + n.extra;
    if (bal > 0) {
      const int = bal * i;
      interest += int;
      // Regular payment (the last one may be smaller).
      const regular = Math.min(n.payment, bal + int);
      bal = bal + int - regular;
      budget -= regular;
      // Extra principal from this strategy's share of the spare cash.
      const toLoan = Math.min(bal, n.extra * share);
      bal -= toLoan;
      budget -= toLoan;
      // Deducting interest gives a tax refund; it gets invested.
      if (n.deduct > 0) invest(int * n.deduct);
      if (bal <= 1e-6) {
        bal = 0;
        payoffMonth = m;
      }
    }
    // Everything not spent on the loan goes to the market.
    invest(budget);
    if (track) path.push(point(m));
  }

  return {
    share,
    balance: bal,
    portfolio: port,
    basis,
    interest,
    payoffMonth,
    netWorth: afterTax(port, basis, n.cgt) - bal,
    path,
  };

  function point(m) {
    return {
      month: m,
      balance: bal,
      portfolio: port,
      netWorth: afterTax(port, basis, n.cgt) - bal,
      interest,
    };
  }
}

/** Value of a portfolio after paying tax on its gains. */
export function afterTax(port, basis, cgt) {
  return port - Math.max(0, port - basis) * cgt;
}

/** Deterministic run: the market returns exactly `ret` every year. */
export function steady(n, share, ret = n.ret, track = false) {
  const f = monthlyFactor(ret);
  return simulate(n, share, () => f, track);
}

/** How much more you end up with by investing everything vs prepaying everything. */
export function edge(n, ret = n.ret) {
  return steady(n, 0, ret).netWorth - steady(n, 1, ret).netWorth;
}

/**
 * The yearly market return at which investing and prepaying finish even.
 * Above it investing wins, below it prepaying wins. Null when the two
 * strategies cannot differ (no spare cash) or never cross in range.
 */
export function breakeven(n, lo = -0.2, hi = 0.4) {
  if (n.extra <= 0 && n.lump <= 0) return null;
  if (n.balance <= 0) return null;
  let a = edge(n, lo);
  let b = edge(n, hi);
  if (Math.sign(a) === Math.sign(b)) return null;
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    const v = edge(n, mid);
    if (Math.sign(v) === Math.sign(a)) {
      lo = mid;
      a = v;
    } else {
      hi = mid;
      b = v;
    }
    if (hi - lo < 1e-7) break;
  }
  return (lo + hi) / 2;
}

/** Small, fast, seedable PRNG so the simulated markets are stable between redraws. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Random market histories: monthly growth factors drawn from a log-normal
 * distribution whose median year returns `ret` with yearly volatility `vol`.
 */
export function markets(n, count = 1000, seed = 7) {
  const rand = rng(seed);
  const mu = Math.log(1 + n.ret) / 12;
  const sd = n.vol / Math.sqrt(12);
  const H = n.horizonMonths;
  const paths = new Array(count);
  for (let p = 0; p < count; p++) {
    const f = new Float64Array(H + 1);
    for (let m = 1; m <= H; m += 2) {
      // Box-Muller, two normals per draw.
      const u = 1 - rand();
      const v = rand();
      const r = Math.sqrt(-2 * Math.log(u));
      f[m] = Math.exp(mu + sd * r * Math.cos(2 * Math.PI * v));
      if (m + 1 <= H) f[m + 1] = Math.exp(mu + sd * r * Math.sin(2 * Math.PI * v));
    }
    paths[p] = f;
  }
  return paths;
}

/** Percentile of a sorted array (linear interpolation). */
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Run every strategy share through the same random markets.
 * Returns, per share, the median and 10th/90th percentile net worth, plus
 * the head-to-head of investing everything vs prepaying everything.
 */
export function riskStudy(n, shares, count = 1000, seed = 7) {
  const paths = markets(n, count, seed);
  const results = shares.map(() => new Float64Array(count));
  const diffs = new Float64Array(count);
  for (let p = 0; p < count; p++) {
    const f = paths[p];
    const g = (m) => f[m];
    let inv = null;
    let pre = null;
    shares.forEach((s, k) => {
      const nw = simulate(n, s, g).netWorth;
      results[k][p] = nw;
      if (s === 0) inv = nw;
      if (s === 1) pre = nw;
    });
    if (inv === null) inv = simulate(n, 0, g).netWorth;
    if (pre === null) pre = simulate(n, 1, g).netWorth;
    diffs[p] = inv - pre;
  }
  const byShare = shares.map((s, k) => {
    const sorted = Array.from(results[k]).sort((a, b) => a - b);
    return {
      share: s,
      p10: quantile(sorted, 0.1),
      median: quantile(sorted, 0.5),
      p90: quantile(sorted, 0.9),
    };
  });
  const sortedDiffs = Array.from(diffs).sort((a, b) => a - b);
  const wins = sortedDiffs.filter((d) => d > 0).length;
  return {
    count,
    byShare,
    diffs: sortedDiffs,
    investWinChance: wins / count,
    diffP10: quantile(sortedDiffs, 0.1),
    diffMedian: quantile(sortedDiffs, 0.5),
    diffP90: quantile(sortedDiffs, 0.9),
  };
}
