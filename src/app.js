import { normalise, steady, edge, breakeven, riskStudy } from './engine.js';
import { lineChart, histogram } from './charts.js';

const $ = (id) => document.getElementById(id);
const FIELDS = ['balance', 'rate', 'years', 'extra', 'lump', 'share', 'ret', 'vol', 'cgt', 'itemize', 'bracket', 'horizon'];
const STORE = 'mortgage-buddy:v1';
const SIMS = 1000;
const SHARES = Array.from({ length: 21 }, (_, i) => i / 20);

const PRESETS = {
  new: { balance: 400000, rate: 6.5, years: 30, extra: 500, lump: 0, horizon: 30 },
  low: { balance: 320000, rate: 3, years: 26, extra: 500, lump: 0, horizon: 26 },
  mid: { balance: 260000, rate: 7.5, years: 18, extra: 800, lump: 10000, horizon: 18 },
};

// ---------- formatting ----------
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money = (v) => usd.format(Math.round(v));
const roundMoney = (v) => {
  const a = Math.abs(v);
  const r = a >= 100000 ? 1000 : a >= 10000 ? 100 : 10;
  return usd.format(Math.round(a / r) * r);
};
function compact(v) {
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, '')}K`;
  return `${s}$${Math.round(a)}`;
}
const signed = (v) => (v > 0 ? '+' : v < 0 ? '-' : '') + compact(Math.abs(v)).replace('-', '');
const pct = (v, d = 2) => `${(v * 100).toFixed(d).replace(/\.?0+$/, '')}%`;
function span(months) {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [];
  if (y) parts.push(`${y} yr${y === 1 ? '' : 's'}`);
  if (m) parts.push(`${m} mo`);
  return parts.join(' ') || '0 mo';
}
const yearsLabel = (y) => `${y} year${y === 1 ? '' : 's'}`;

// ---------- inputs ----------
function read() {
  const num = (id) => {
    const v = parseFloat($(id).value);
    return Number.isFinite(v) ? v : 0;
  };
  const years = Math.max(1, Math.min(40, num('years') || 1));
  const horizonEl = $('horizon');
  horizonEl.max = String(Math.round(years));
  const horizon = Math.min(Math.max(1, num('horizon')), Math.round(years));
  return {
    balance: Math.max(0, num('balance')),
    rate: num('rate') / 100,
    years,
    extra: Math.max(0, num('extra')),
    lump: Math.max(0, num('lump')),
    share: num('share') / 100,
    ret: num('ret') / 100,
    vol: Math.max(0, num('vol')) / 100,
    cgt: num('cgt') / 100,
    deduct: $('itemize').checked ? num('bracket') / 100 : 0,
    horizon,
  };
}

function save() {
  try {
    const data = {};
    for (const id of FIELDS) data[id] = $(id).type === 'checkbox' ? $(id).checked : $(id).value;
    localStorage.setItem(STORE, JSON.stringify(data));
  } catch {
    /* storage unavailable: fine */
  }
}

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!data) return;
    for (const id of FIELDS) {
      if (!(id in data)) continue;
      if ($(id).type === 'checkbox') $(id).checked = !!data[id];
      else $(id).value = data[id];
    }
  } catch {
    /* ignore */
  }
}

// ---------- rendering ----------
let state = null;
let riskTimer = 0;
let lastRisk = null;

function render() {
  const p = read();
  const n = normalise(p);
  const full = { ...n, horizonMonths: n.months };
  const H = n.horizonMonths;
  const hYears = H / 12;

  $('payment').textContent = money(n.payment);
  $('shareOut').textContent = `${Math.round(p.share * 100)}%`;
  $('horizonOut').textContent = yearsLabel(Math.round(hYears));
  $('deductRow').hidden = !$('itemize').checked;
  $('retLabel').textContent = pct(n.ret);

  const inv = steady(n, 0, n.ret, true);
  const pre = steady(n, 1, n.ret, true);
  const mix = steady(n, p.share, n.ret, true);
  const preFull = steady(full, 1);
  const noneFull = steady({ ...full, extra: 0, lump: 0 }, 1);
  const be = breakeven(n);
  const diff = inv.netWorth - pre.netWorth;
  const hasSpare = n.extra > 0 || n.lump > 0;

  state = { p, n, inv, pre, mix, be, diff, hasSpare, H };

  // Verdict.
  const spare = [n.extra > 0 ? `${money(n.extra)} a month` : '', n.lump > 0 ? `${money(n.lump)} today` : '']
    .filter(Boolean)
    .join(' and ');
  const when = `after ${yearsLabel(Math.round(hYears))}`;
  if (!hasSpare || n.balance <= 0) {
    $('verdict').textContent = n.balance <= 0 ? 'No balance left to pay down' : 'Add some spare cash to compare the plans';
    $('verdictSub').textContent = 'Put an amount in "Extra each month" or "Lump sum today" to see where it does more good.';
  } else if (Math.abs(diff) < Math.max(1000, 0.005 * Math.abs(pre.netWorth))) {
    $('verdict').textContent = `At ${pct(n.ret)} a year it's a tie: both plans finish within ${roundMoney(Math.abs(diff))} ${when}`;
  } else if (diff > 0) {
    $('verdict').textContent = `At ${pct(n.ret)} a year, investing your spare ${spare} leaves you about ${roundMoney(diff)} richer ${when}`;
  } else {
    $('verdict').textContent = `At ${pct(n.ret)} a year, paying down the mortgage with your spare ${spare} leaves you about ${roundMoney(-diff)} richer ${when}`;
  }
  if (hasSpare && n.balance > 0) {
    $('verdictSub').textContent =
      be === null
        ? 'The two plans do not cross within a sensible range of market returns.'
        : `Investing comes out ahead whenever the market returns more than ${pct(be)} a year. Your mortgage costs ${pct(n.rate, 3)}` +
          (n.cgt > 0 || n.deduct > 0 ? '; taxes move the breakpoint away from it.' : ', and with no taxes that is the breakpoint.');
  }

  // Stats.
  $('statBe').textContent = be === null ? '-' : pct(be);
  $('statBeSub').textContent = `a year, vs your ${pct(n.rate, 3)} mortgage rate`;
  const sooner = preFull.payoffMonth === null ? 0 : n.months - preFull.payoffMonth;
  $('statSooner').textContent = hasSpare ? span(sooner) : '-';
  $('statSoonerSub').textContent = hasSpare ? `loan gone in ${span(preFull.payoffMonth ?? n.months)} if all spare cash goes to it` : '';
  $('statSaved').textContent = hasSpare ? money(noneFull.interest - preFull.interest) : '-';

  drawBreak();
  drawTime();
  drawTable();
  if (lastRisk) drawRisk(lastRisk.data, lastRisk.key === riskKey(n));
  clearTimeout(riskTimer);
  riskTimer = setTimeout(runRisk, 120);
  save();
}

function riskKey(n) {
  return JSON.stringify(n);
}

function runRisk() {
  const { n } = state;
  const data = riskStudy(n, SHARES, SIMS, 7);
  lastRisk = { data, key: riskKey(n) };
  drawRisk(data, true);
}

function drawBreak() {
  const { n, be, hasSpare } = state;
  const host = $('chartBreak');
  if (!hasSpare || n.balance <= 0) {
    host.replaceChildren(Object.assign(document.createElement('p'), { className: 'sub', textContent: 'Nothing to compare yet.' }));
    return;
  }
  const hi = Math.max(0.12, (be ?? 0) + 0.04, n.ret + 0.03);
  const lo = Math.min(0, n.ret - 0.02, (be ?? 0) - 0.04);
  const pts = [];
  for (let r = lo; r <= hi + 1e-9; r += 0.0025) pts.push({ x: +r.toFixed(4), y: edge(n, r) });
  const here = edge(n, n.ret);
  lineChart(host, {
    label: 'How much more you have by investing than by prepaying, for each yearly market return',
    height: 300,
    padRight: 24,
    includeZero: true,
    series: [{ name: 'Investing minus prepaying', color: '--accent', values: pts, label: false }],
    bands: [
      { sign: 1, color: '--wash1', label: 'Investing wins' },
      { sign: -1, color: '--wash2', label: 'Prepaying wins' },
    ],
    refX: be === null ? [] : [{ x: be, label: `Breakeven ${pct(be)}` }],
    marks: [{ x: n.ret, y: here, color: '--accent', label: `Your ${pct(n.ret)}: ${signed(here)}` }],
    xFmt: (v) => pct(v, 1),
    yFmt: compact,
    xTitle: 'Market return per year',
    tooltip: (x, i) => {
      const y = pts[i].y;
      return {
        title: `Market returns ${pct(x)} a year`,
        rows: [{ name: y >= 0 ? 'more by investing' : 'more by prepaying', value: compact(Math.abs(y)), color: '--accent' }],
      };
    },
  });
}

function drawTime() {
  const { p, n, inv, pre, mix, hasSpare, H } = state;
  const host = $('chartTime');
  const series = [{ name: 'All to market', color: '--s1', run: inv }];
  if (hasSpare && p.share > 0 && p.share < 1) series.push({ name: `Your mix (${Math.round(p.share * 100)}%)`, color: '--s3', run: mix });
  const legend = $('legendTime');
  legend.replaceChildren(
    ...series.map((s) => {
      const el = document.createElement('span');
      const k = document.createElement('i');
      k.className = 'line-key';
      k.style.background = `var(${s.color})`;
      el.append(k, document.createTextNode(s.name));
      return el;
    }),
  );
  const lead = (run, i) => run.path[i].netWorth - pre.path[i].netWorth;
  const payoff = pre.payoffMonth;
  lineChart(host, {
    label: 'How far each plan is ahead of putting all spare cash on the mortgage, over time',
    height: 300,
    includeZero: true,
    series: series.map((s) => ({ name: s.name, color: s.color, values: s.run.path.map((pt, i) => ({ x: pt.month / 12, y: lead(s.run, i) })) })),
    bands: [
      { sign: 1, color: '--wash1', label: 'Ahead of all-to-mortgage' },
      { sign: -1, color: '--wash2', label: 'Behind all-to-mortgage' },
    ],
    refX: payoff !== null && payoff > 0 && payoff <= H && payoff < n.months ? [{ x: payoff / 12, label: `All-to-mortgage pays off the loan, yr ${(payoff / 12).toFixed(1)}`, short: `Loan paid off, yr ${(payoff / 12).toFixed(1)}` }] : [],
    xDomain: [0, H / 12],
    xFmt: (v) => `Yr ${Math.round(v)}`,
    yFmt: (v) => (v === 0 ? '$0' : signed(v)),
    xTitle: 'Years from now',
    tooltip: (x, i) => ({
      title: `Net worth after ${span(Math.round(x * 12))}`,
      rows: [
        ...series.map((s) => ({ name: `${s.name} (${signed(lead(s.run, i))})`, value: compact(s.run.path[i].netWorth), color: s.color })),
        { name: `All to mortgage${pre.path[i].balance > 0 ? `, owes ${compact(pre.path[i].balance)}` : ', debt-free'}`, value: compact(pre.path[i].netWorth), color: '--s2' },
      ],
    }),
  });
}

function drawRisk(data, fresh) {
  const { hasSpare, n, p } = state;
  $('simCount').textContent = data.count.toLocaleString('en-US');
  $('chartRisk').style.opacity = fresh ? '' : '0.5';
  $('chartMix').style.opacity = fresh ? '' : '0.5';
  if (!hasSpare || n.balance <= 0) {
    $('statChance').textContent = '-';
    $('statChanceSub').textContent = '';
    for (const id of ['chartRisk', 'chartMix']) {
      $(id).replaceChildren(Object.assign(document.createElement('p'), { className: 'sub', textContent: 'Nothing to compare yet.' }));
    }
    return;
  }
  $('statChance').textContent = `${Math.round(data.investWinChance * 100)}%`;
  $('statChanceSub').textContent = `of ${data.count.toLocaleString('en-US')} simulated markets; worst 1 in 10: ${signed(data.diffP10)}`;

  histogram($('chartRisk'), data.diffs, {
    label: 'Distribution of how far investing finished ahead of prepaying across simulated markets',
    height: 250,
    pos: { color: '--s1', name: 'Investing finished ahead' },
    neg: { color: '--s2', name: 'Prepaying finished ahead' },
    xFmt: signed,
    xTitle: 'Investing minus prepaying, at the end',
    clip: [0.01, 0.97],
    refX: [
      { x: data.diffMedian, label: `Median ${signed(data.diffMedian)}`, side: 'right' },
      { x: data.diffP10, label: `Worst 1 in 10 ${signed(data.diffP10)}`, side: data.diffP10 < data.diffMedian ? 'left' : 'right', row: 1 },
    ],
  });

  const med = data.byShare.map((s) => ({ x: s.share * 100, y: s.median }));
  const bad = data.byShare.map((s) => ({ x: s.share * 100, y: s.p10 }));
  const at = Math.round(p.share * 20);
  lineChart($('chartMix'), {
    label: 'Median and bad-market net worth for each share of spare cash sent to the mortgage',
    height: 300,
    series: [
      { name: 'Typical market', color: '--s4', values: med },
      { name: 'Bad market', color: '--s5', values: bad },
    ],
    marks: [
      { x: med[at].x, y: med[at].y, color: '--s4', label: `Your mix: ${compact(med[at].y)}` },
      { x: bad[at].x, y: bad[at].y, color: '--s5', label: compact(bad[at].y) },
    ],
    xDomain: [0, 100],
    xFmt: (v) => `${Math.round(v)}%`,
    yFmt: compact,
    xTitle: 'Share of spare cash to the mortgage',
    tooltip: (x, i) => ({
      title: `${Math.round(x)}% to the mortgage, ${100 - Math.round(x)}% to the market`,
      rows: [
        { name: 'typical market', value: compact(med[i].y), color: '--s4' },
        { name: 'bad market (worst 1 in 10)', value: compact(bad[i].y), color: '--s5' },
        { name: 'good market (best 1 in 10)', value: compact(data.byShare[i].p90) },
      ],
    }),
  });
}

function drawTable() {
  const { inv, pre, mix, H } = state;
  const body = $('table').tBodies[0];
  const rows = [];
  const months = [];
  for (let m = 12; m <= H; m += 12) months.push(m);
  if (months[months.length - 1] !== H) months.push(H);
  for (const m of months) {
    const a = pre.path[m];
    const b = inv.path[m];
    const c = mix.path[m];
    const tr = document.createElement('tr');
    if (pre.payoffMonth !== null && pre.payoffMonth > m - 12 && pre.payoffMonth <= m) tr.className = 'payoff';
    const cells = [m % 12 ? (m / 12).toFixed(1) : String(m / 12), money(a.balance), money(a.netWorth), money(b.balance), money(b.netWorth), money(c.netWorth)];
    for (const v of cells) {
      const td = document.createElement('td');
      td.textContent = v;
      tr.appendChild(td);
    }
    rows.push(tr);
  }
  body.replaceChildren(...rows);
}

// ---------- wiring ----------
{
  load();
  const form = $('inputs');
  form.addEventListener('input', render);
  form.addEventListener('change', render);
  form.addEventListener('submit', (e) => e.preventDefault());
  for (const b of document.querySelectorAll('[data-preset]')) {
    b.addEventListener('click', () => {
      const preset = PRESETS[b.dataset.preset];
      $('years').value = preset.years;
      $('horizon').max = String(preset.years);
      for (const [k, v] of Object.entries(preset)) $(k).value = v;
      render();
    });
  }
  // Keep the horizon slider pinned to the loan's end when years change.
  let lastYears = $('years').value;
  $('years').addEventListener('input', () => {
    const y = Math.round(parseFloat($('years').value) || 0);
    if (Math.round(parseFloat(lastYears)) === Math.round(parseFloat($('horizon').value)) || +$('horizon').value > y) {
      $('horizon').max = String(Math.max(1, y));
      $('horizon').value = String(Math.max(1, y));
    }
    lastYears = $('years').value;
  }, true);

  let redraw = 0;
  let lastWidth = 0;
  const ro = new ResizeObserver((entries) => {
    const width = Math.round(entries[0].contentRect.width);
    if (width === lastWidth) return;
    lastWidth = width;
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(() => {
      if (!state) return;
      drawBreak();
      drawTime();
      if (lastRisk) drawRisk(lastRisk.data, true);
    });
  });
  ro.observe(document.querySelector('.results'));
  render();
}
