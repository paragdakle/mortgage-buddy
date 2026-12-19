// Small SVG chart helpers: a line chart with crosshair tooltip and a histogram.
// Colours are CSS custom properties so light and dark themes swap in one place.

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function text(parent, x, y, str, attrs = {}) {
  const t = el('text', { x, y, ...attrs }, parent);
  t.textContent = str;
  return t;
}

/** Round tick values for a domain. */
export function ticks(min, max, count = 5) {
  if (min === max) {
    const d = Math.abs(min) || 1;
    min -= d / 2;
    max += d / 2;
  }
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return { values: out, step };
}

function niceDomain(min, max, count) {
  const { step } = ticks(min, max, count);
  return [Math.floor(min / step) * step, Math.ceil(max / step) * step];
}

/** Label a vertical reference line, keeping the text inside the plot. */
function refLabel(svg, x, y, r, left, right) {
  const t = text(svg, x + 6, y, r.label, { class: 'ref-label', 'text-anchor': 'start' });
  const fits = (anchorEnd) => {
    const w = t.getComputedTextLength();
    return anchorEnd ? x - 6 - w >= left : x + 6 + w <= right;
  };
  const place = (anchorEnd) => {
    t.setAttribute('x', anchorEnd ? x - 6 : x + 6);
    t.setAttribute('text-anchor', anchorEnd ? 'end' : 'start');
  };
  const prefer = r.side ? r.side === 'left' : false;
  for (const label of [r.label, r.short].filter(Boolean)) {
    t.textContent = label;
    if (fits(prefer)) return place(prefer);
    if (fits(!prefer)) return place(!prefer);
  }
  // Nothing fits: hang it on whichever side has more room.
  place(x - left > right - x);
}

function setup(host, height) {
  host.replaceChildren();
  const w = Math.max(280, host.clientWidth || 600);
  const svg = el('svg', { width: w, height, viewBox: `0 0 ${w} ${height}`, role: 'img' }, host);
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  host.appendChild(tip);
  return { svg, tip, w };
}

function showTip(host, tip, px, py, title, rows) {
  tip.replaceChildren();
  const h = document.createElement('div');
  h.className = 'tip-h';
  h.textContent = title;
  tip.appendChild(h);
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'tip-r';
    if (r.color) {
      const key = document.createElement('span');
      key.className = 'key';
      key.style.background = `var(${r.color})`;
      row.appendChild(key);
    }
    const v = document.createElement('b');
    v.textContent = r.value;
    const n = document.createElement('span');
    n.textContent = r.name;
    row.append(v, n);
    tip.appendChild(row);
  }
  tip.hidden = false;
  const hw = host.clientWidth;
  const tw = tip.offsetWidth;
  let left = px + 14;
  if (left + tw > hw) left = px - tw - 14;
  tip.style.left = `${Math.max(0, left)}px`;
  tip.style.top = `${Math.max(0, py - 10)}px`;
}

/**
 * Line chart.
 * opts.series: [{ name, color: '--s1', values: [{x, y}], label? }]
 * opts.refX: [{ x, label }]  dashed vertical reference lines
 * opts.bands: [{ sign: 1|-1, color, label }]  washes above / below zero
 * opts.marks: [{ x, y, color, label }]
 * opts.tooltip(x, i) -> { title, rows: [{name, value, color}] }
 */
export function lineChart(host, opts) {
  const height = opts.height || 300;
  const { svg, tip, w } = setup(host, height);
  svg.setAttribute('aria-label', opts.label || '');
  const pad = { t: 16, r: opts.padRight ?? 112, b: 36, l: 64 };
  if (w < 480) pad.r = Math.min(pad.r, 84);
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;

  const xs = opts.series[0].values.map((p) => p.x);
  const xMin = opts.xDomain ? opts.xDomain[0] : Math.min(...xs);
  const xMax = opts.xDomain ? opts.xDomain[1] : Math.max(...xs);
  const ys = opts.series.flatMap((s) => s.values.map((p) => p.y));
  let yMin = Math.min(...ys, opts.includeZero ? 0 : Infinity);
  let yMax = Math.max(...ys, opts.includeZero ? 0 : -Infinity);
  [yMin, yMax] = niceDomain(yMin, yMax, 5);

  const X = (x) => pad.l + ((x - xMin) / (xMax - xMin || 1)) * iw;
  const Y = (y) => pad.t + ih - ((y - yMin) / (yMax - yMin || 1)) * ih;

  // Bands (wash above or below zero).
  for (const b of opts.bands || []) {
    const z = Y(Math.min(Math.max(0, yMin), yMax));
    const top = b.sign > 0 ? pad.t : z;
    const bottom = b.sign > 0 ? z : pad.t + ih;
    if (bottom - top < 2) continue;
    el('rect', { x: pad.l, y: top, width: iw, height: bottom - top, class: 'band', style: `fill:var(${b.color})` }, svg);
    text(svg, pad.l + 8, b.sign > 0 ? top + 16 : bottom - 8, b.label, { class: 'band-label' });
  }

  // Grid + y axis.
  for (const v of ticks(yMin, yMax, 5).values) {
    el('line', { x1: pad.l, x2: pad.l + iw, y1: Y(v), y2: Y(v), class: v === 0 ? 'zero' : 'grid' }, svg);
    text(svg, pad.l - 8, Y(v) + 4, opts.yFmt(v), { class: 'tick', 'text-anchor': 'end' });
  }
  // x axis.
  el('line', { x1: pad.l, x2: pad.l + iw, y1: pad.t + ih, y2: pad.t + ih, class: 'axis' }, svg);
  const xt = ticks(xMin, xMax, Math.max(3, Math.min(8, Math.floor(iw / 80)))).values;
  for (const v of xt) {
    if (v < xMin - 1e-9 || v > xMax + 1e-9) continue;
    text(svg, X(v), pad.t + ih + 18, opts.xFmt(v), { class: 'tick', 'text-anchor': 'middle' });
  }
  if (opts.xTitle) text(svg, pad.l + iw, height - 2, opts.xTitle, { class: 'axis-title', 'text-anchor': 'end' });

  // Reference lines.
  for (const r of opts.refX || []) {
    if (r.x < xMin || r.x > xMax) continue;
    el('line', { x1: X(r.x), x2: X(r.x), y1: pad.t, y2: pad.t + ih, class: 'ref' }, svg);
    // Sit below the band label row when there are bands.
    refLabel(svg, X(r.x), pad.t + (opts.bands ? 34 : 12), r, pad.l, w - 4);
  }

  // Lines.
  for (const s of opts.series) {
    const d = s.values.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    el('path', { d, class: 'line', style: `stroke:var(${s.color})` }, svg);
  }

  // End labels: one per series, nudged apart if they collide.
  const ends = opts.series
    .filter((s) => s.label !== false)
    .map((s) => {
      const p = s.values[s.values.length - 1];
      return { s, x: X(p.x), y: Y(p.y), ty: Y(p.y) };
    })
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) {
    if (ends[i].ty - ends[i - 1].ty < 30) ends[i].ty = ends[i - 1].ty + 30;
  }
  for (const e of ends) {
    el('circle', { cx: e.x, cy: e.y, r: 4, class: 'dot', style: `fill:var(${e.s.color})` }, svg);
    if (Math.abs(e.ty - e.y) > 4) el('line', { x1: e.x + 5, y1: e.y, x2: e.x + 9, y2: e.ty - 4, class: 'leader' }, svg);
    const p = e.s.values[e.s.values.length - 1];
    text(svg, e.x + 10, e.ty - 2, e.s.name, { class: 'end-name' });
    text(svg, e.x + 10, e.ty + 12, opts.yFmt(p.y), { class: 'end-val' });
  }

  // Marks.
  for (const m of opts.marks || []) {
    if (m.x < xMin || m.x > xMax) continue;
    el('circle', { cx: X(m.x), cy: Y(m.y), r: 5, class: 'dot', style: `fill:var(${m.color})` }, svg);
    if (m.label) {
      const right = X(m.x) < pad.l + iw - 140;
      text(svg, X(m.x) + (right ? 9 : -9), Y(m.y) - 9, m.label, {
        class: 'mark-label',
        'text-anchor': right ? 'start' : 'end',
      });
    }
  }

  // Crosshair + tooltip.
  if (opts.tooltip) {
    const cross = el('line', { y1: pad.t, y2: pad.t + ih, class: 'cross', visibility: 'hidden' }, svg);
    const hit = el('rect', { x: pad.l, y: pad.t, width: iw, height: ih, class: 'hit', tabindex: 0 }, svg);
    let focusIdx = 0;
    const show = (i) => {
      const x = xs[i];
      cross.setAttribute('x1', X(x));
      cross.setAttribute('x2', X(x));
      cross.setAttribute('visibility', 'visible');
      const t = opts.tooltip(x, i);
      const ymid = Math.min(...opts.series.map((s) => Y(s.values[i].y)));
      showTip(host, tip, X(x), ymid, t.title, t.rows);
    };
    const nearest = (px) => {
      let best = 0;
      let bd = Infinity;
      xs.forEach((x, i) => {
        const d = Math.abs(X(x) - px);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      return best;
    };
    const hide = () => {
      cross.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    };
    hit.addEventListener('pointermove', (ev) => {
      const r = svg.getBoundingClientRect();
      focusIdx = nearest(ev.clientX - r.left);
      show(focusIdx);
    });
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('blur', hide);
    hit.addEventListener('focus', () => show(focusIdx));
    hit.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight') focusIdx = Math.min(xs.length - 1, focusIdx + 1);
      else if (ev.key === 'ArrowLeft') focusIdx = Math.max(0, focusIdx - 1);
      else return;
      ev.preventDefault();
      show(focusIdx);
    });
  }
}

/**
 * Histogram of values, bars coloured by sign.
 * opts.pos / opts.neg: { color, name }
 */
export function histogram(host, values, opts) {
  const height = opts.height || 240;
  const { svg, tip, w } = setup(host, height);
  svg.setAttribute('aria-label', opts.label || '');
  // Headroom above the bars for the reference labels.
  const refRows = Math.max(0, ...(opts.refX || []).map((r) => (r.row || 0) + 1));
  const pad = { t: 16 + refRows * 16, r: 16, b: 36, l: 48 };
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;

  // Clip the long tails into the edge bins so the middle stays readable.
  const at = (q) => values[Math.min(values.length - 1, Math.max(0, Math.round((values.length - 1) * q)))];
  const lo = Math.min(at(opts.clip?.[0] ?? 0), 0);
  const hi = Math.max(at(opts.clip?.[1] ?? 1), 0);
  const binCount = Math.max(12, Math.min(36, Math.floor(iw / 18)));
  const { step: tickStep } = ticks(lo, hi, binCount);
  // Bins aligned so that zero is always a bin edge.
  const width = tickStep;
  const start = Math.floor(lo / width) * width;
  const n = Math.max(1, Math.ceil((hi - start) / width + 1e-9));
  const bins = Array.from({ length: n }, (_, i) => ({ x0: start + i * width, x1: start + (i + 1) * width, c: 0 }));
  for (const v of values) bins[Math.min(n - 1, Math.max(0, Math.floor((v - start) / width)))].c++;
  bins[0].open = values[0] < start;
  bins[n - 1].open = values[values.length - 1] > start + n * width;
  const cMax = Math.max(...bins.map((b) => b.c));
  const xMin = start;
  const xMax = start + n * width;
  const X = (x) => pad.l + ((x - xMin) / (xMax - xMin)) * iw;
  const Y = (c) => pad.t + ih - (c / cMax) * ih;

  const yt = ticks(0, cMax, 4).values.filter((v) => v <= cMax);
  for (const v of yt) {
    el('line', { x1: pad.l, x2: pad.l + iw, y1: Y(v), y2: Y(v), class: 'grid' }, svg);
    text(svg, pad.l - 8, Y(v) + 4, `${+((v / values.length) * 100).toFixed(1)}%`, { class: 'tick', 'text-anchor': 'end' });
  }
  el('line', { x1: pad.l, x2: pad.l + iw, y1: pad.t + ih, y2: pad.t + ih, class: 'axis' }, svg);
  const xt = ticks(xMin, xMax, Math.max(3, Math.min(7, Math.floor(iw / 90)))).values;
  for (const v of xt) {
    if (v < xMin || v > xMax) continue;
    text(svg, X(v), pad.t + ih + 18, opts.xFmt(v), { class: 'tick', 'text-anchor': 'middle' });
  }
  if (opts.xTitle) text(svg, pad.l + iw, height - 2, opts.xTitle, { class: 'axis-title', 'text-anchor': 'end' });

  const bw = Math.min(24, (iw / n) - 2);
  for (const b of bins) {
    if (!b.c) continue;
    const mid = (b.x0 + b.x1) / 2;
    const cx = X(mid);
    const side = mid > 0 ? opts.pos : opts.neg;
    const h = Math.max(1, pad.t + ih - Y(b.c));
    const r = Math.min(4, bw / 2, h);
    const x = cx - bw / 2;
    const y = pad.t + ih - h;
    const d = `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${y + h}Z`;
    const bar = el('path', { d, class: 'bar', style: `fill:var(${side.color})`, tabindex: 0 }, svg);
    const hitW = Math.max(bw + 2, 24);
    const hit = el('rect', { x: cx - hitW / 2, y: pad.t, width: hitW, height: ih, class: 'hit' }, svg);
    const show = () => {
      bar.classList.add('on');
      const title = b === bins[0] && b.open ? `${opts.xFmt(b.x1)} or less` : b === bins[n - 1] && b.open ? `${opts.xFmt(b.x0)} or more` : `${opts.xFmt(b.x0)} to ${opts.xFmt(b.x1)}`;
      showTip(host, tip, cx, y, title, [
        { name: 'of simulated markets', value: `${((b.c / values.length) * 100).toFixed(1)}%`, color: side.color },
        { name: '', value: side.name },
      ]);
    };
    const hide = () => {
      bar.classList.remove('on');
      tip.hidden = true;
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointerleave', hide);
    bar.addEventListener('focus', show);
    bar.addEventListener('blur', hide);
  }

  for (const r of opts.refX || []) {
    if (r.x < xMin || r.x > xMax) continue;
    const ly = 12 + (r.row || 0) * 16;
    el('line', { x1: X(r.x), x2: X(r.x), y1: ly - 10, y2: pad.t + ih, class: 'ref' }, svg);
    refLabel(svg, X(r.x), ly, r, pad.l, w - 4);
  }
}
