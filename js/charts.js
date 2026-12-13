// SVG chart rendering. All text set via textContent (NF-07); charts carry aria-labels (NF-08).

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY_MS = 86400000;

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

function text(parent, x, y, content, attrs = {}) {
  const t = el('text', { x, y, ...attrs }, parent);
  t.textContent = content;
  return t;
}

/** Draw at the container's real pixel width so text stays 12px at every size. */
function widthOf(container, fallback) {
  const w = Math.floor(container.clientWidth);
  return w > 0 ? Math.max(300, w) : fallback;
}

function truncate(s, max) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// ---- Tooltip -------------------------------------------------------------

let tipEl = null;
function tip() {
  if (!tipEl) tipEl = document.getElementById('tooltip');
  return tipEl;
}

export function showTip(lines, clientX, clientY) {
  const t = tip();
  if (!t) return;
  t.replaceChildren();
  lines.forEach((line, i) => {
    const node = document.createElement(i === 0 ? 'strong' : 'div');
    node.textContent = line;
    t.appendChild(node);
  });
  t.hidden = false;
  const pad = 12;
  const { width, height } = t.getBoundingClientRect();
  let x = clientX + pad;
  let y = clientY + pad;
  if (x + width > window.innerWidth - 4) x = clientX - width - pad;
  if (y + height > window.innerHeight - 4) y = clientY - height - pad;
  t.style.left = `${Math.max(4, x)}px`;
  t.style.top = `${Math.max(4, y)}px`;
}

export function hideTip() {
  const t = tip();
  if (t) t.hidden = true;
}

/** Wire hover + keyboard focus tooltips on an SVG group. */
function attachTip(g, lines) {
  g.setAttribute('tabindex', '0');
  g.setAttribute('role', 'img');
  g.setAttribute('aria-label', lines.join('. '));
  g.addEventListener('pointermove', (e) => showTip(lines, e.clientX, e.clientY));
  g.addEventListener('pointerleave', hideTip);
  g.addEventListener('focus', () => {
    const r = g.getBoundingClientRect();
    showTip(lines, r.left + r.width / 2, r.top + r.height / 2);
  });
  g.addEventListener('blur', hideTip);
}

function legend(container, items) {
  const ul = document.createElement('ul');
  ul.className = 'legend';
  for (const [cls, label] of items) {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = `swatch ${cls}`;
    sw.setAttribute('aria-hidden', 'true');
    const lab = document.createElement('span');
    lab.textContent = label;
    li.append(sw, lab);
    ul.appendChild(li);
  }
  container.appendChild(ul);
}

// ---- Diverging bar chart (FR-UI-6) ---------------------------------------

/**
 * rows: [{ label, result, tooltip: string[] , kind: 'profit'|'loss'|'even', valueLabel }]
 */
export function renderBarChart(container, rows, { title }) {
  container.replaceChildren();
  hideTip();
  if (rows.length === 0) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No stocks in this plan.';
    container.appendChild(p);
    return;
  }
  const W = widthOf(container, 640);
  const labelW = Math.min(150, Math.round(W * 0.28));
  const valueW = Math.min(118, Math.round(W * 0.22));
  const rowH = 34;
  const barH = 18;
  const top = 8;
  const bottom = 24;
  const H = top + rows.length * rowH + bottom;
  const plotL = labelW + valueW;
  const plotR = W - valueW;

  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.result)));
  const anyNeg = rows.some((r) => r.result < 0);
  const anyPos = rows.some((r) => r.result > 0);
  // Keep zero in the middle when both signs exist; otherwise anchor to one side.
  const lo = anyNeg ? -maxAbs : 0;
  const hi = anyPos || !anyNeg ? maxAbs : 0;
  const x = (v) => plotL + ((v - lo) / (hi - lo || 1)) * (plotR - plotL);
  const x0 = x(0);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': title });
  const desc = el('desc', {}, svg);
  desc.textContent = rows.map((r) => `${r.label}: ${r.valueLabel}`).join('; ');

  // gridlines at quarter steps
  for (const f of [-1, -0.5, 0.5, 1]) {
    const v = f * maxAbs;
    if (v < lo || v > hi) continue;
    el('line', { x1: x(v), x2: x(v), y1: top - 4, y2: H - bottom, class: 'grid' }, svg);
  }

  rows.forEach((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    text(svg, 0, cy + 4, truncate(r.label, Math.floor(labelW / 6.8)));
    const g = el('g', { class: 'mark' }, svg);
    el('rect', { x: labelW, y: cy - rowH / 2, width: W - labelW, height: rowH, class: 'hit' }, g);
    const xa = Math.min(x0, x(r.result));
    const w = Math.max(1, Math.abs(x(r.result) - x0));
    const cls = r.kind === 'loss' ? 'bar-loss' : r.kind === 'profit' ? 'bar-profit' : 'muted';
    // 4px rounded data end, square at the baseline
    const rad = Math.min(4, w);
    const yb = cy - barH / 2;
    let d;
    if (r.result >= 0) {
      d = `M${xa},${yb} H${xa + w - rad} Q${xa + w},${yb} ${xa + w},${yb + rad} V${yb + barH - rad} Q${xa + w},${yb + barH} ${xa + w - rad},${yb + barH} H${xa} Z`;
    } else {
      d = `M${xa + w},${yb} H${xa + rad} Q${xa},${yb} ${xa},${yb + rad} V${yb + barH - rad} Q${xa},${yb + barH} ${xa + rad},${yb + barH} H${xa + w} Z`;
    }
    el('path', { d, class: `bar ${cls}` }, g);
    const lx = r.result >= 0 ? x0 + w + 6 : x0 - w - 6;
    text(g, lx, cy + 4, r.valueLabel, { 'text-anchor': r.result >= 0 ? 'start' : 'end', 'font-weight': 600 });
    attachTip(g, r.tooltip);
  });

  el('line', { x1: x0, x2: x0, y1: top - 4, y2: H - bottom, class: 'axis' }, svg);
  text(svg, x0, H - 6, '0', { 'text-anchor': 'middle', class: 'muted' });
  container.appendChild(svg);
  legend(container, [['profit', 'Profit'], ['loss', 'Loss']]);
}

// ---- Dividend timeline (FR-UI-8) -------------------------------------------

const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * lanes: [{ label, buyDate, sellDate, events: [{ exDate, payDate, inWindow, tooltip: string[] }] }]
 * domain: [startIso, endIso]
 */
export function renderTimeline(container, lanes, { title, domain, today }) {
  container.replaceChildren();
  hideTip();
  if (lanes.length === 0) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No stocks in this plan.';
    container.appendChild(p);
    return;
  }
  const W = widthOf(container, 760);
  const labelW = Math.min(150, Math.round(W * 0.28));
  const rightPad = 16;
  const laneH = 36;
  const top = 10;
  const axisH = 28;
  const H = top + lanes.length * laneH + axisH;
  const d0 = toMs(domain[0]);
  const d1 = Math.max(toMs(domain[1]), d0 + DAY_MS);
  const x = (iso) => labelW + ((toMs(iso) - d0) / (d1 - d0)) * (W - labelW - rightPad);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': title });

  // Month ticks
  const start = new Date(d0);
  const spanMonths = (d1 - d0) / (30.44 * DAY_MS);
  const pxPerMonth = (W - labelW - rightPad) / Math.max(1, spanMonths);
  const MIN_LABEL_PX = 40;
  const step = [1, 2, 3, 6, 12].find((s) => s * pxPerMonth >= MIN_LABEL_PX) ?? 12;
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth() + 1;
  if (m > 11) { m = 0; y += 1; }
  const axisY = top + lanes.length * laneH;
  for (let i = 0; i < 200; i++) {
    const iso = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    if (toMs(iso) > d1) break;
    const monthNo = y * 12 + m;
    if (monthNo % step === 0) {
      const xi = x(iso);
      el('line', { x1: xi, x2: xi, y1: top - 4, y2: axisY, class: 'grid' }, svg);
      const lab = m === 0 || i === 0 ? `${MONTHS[m]} ${String(y).slice(2)}` : MONTHS[m];
      text(svg, xi, axisY + 16, lab, { 'text-anchor': 'middle', class: 'muted' });
    }
    m += 1;
    if (m > 11) { m = 0; y += 1; }
  }
  el('line', { x1: labelW, x2: W - rightPad, y1: axisY, y2: axisY, class: 'axis' }, svg);

  if (today && toMs(today) >= d0 && toMs(today) <= d1) {
    el('line', { x1: x(today), x2: x(today), y1: top - 4, y2: axisY, class: 'today' }, svg);
  }

  lanes.forEach((lane, i) => {
    const cy = top + i * laneH + laneH / 2;
    text(svg, 0, cy + 4, truncate(lane.label, Math.floor(labelW / 6.8)));
    el('line', { x1: labelW, x2: W - rightPad, y1: cy, y2: cy, class: 'lane' }, svg);
    const bx = x(lane.buyDate);
    const bw = Math.max(2, x(lane.sellDate) - bx);
    const band = el('g', { class: 'mark' }, svg);
    el('rect', { x: bx, y: cy - 12, width: bw, height: 24, rx: 4, class: 'band hit-band' }, band);
    attachTip(band, [`${lane.label}: hold window`, `Buy ${lane.buyDate}`, `Sell ${lane.sellDate}`]);

    for (const ev of lane.events) {
      const g = el('g', { class: 'mark' }, svg);
      const cls = ev.inWindow ? 'm-in' : 'm-out';
      const ex = x(ev.exDate);
      el('circle', { cx: ex, cy, r: 12, class: 'hit' }, g);
      el('circle', { cx: ex, cy, r: 6, class: cls }, g);
      if (ev.payDate) {
        const px = x(ev.payDate);
        el('line', { x1: ex + 6, x2: px - 5, y1: cy, y2: cy, class: 'axis' }, g);
        el('rect', { x: px - 5, y: cy - 5, width: 10, height: 10, transform: `rotate(45 ${px} ${cy})`, class: cls }, g);
      }
      attachTip(g, ev.tooltip);
    }
  });

  container.appendChild(svg);
  legend(container, [
    ['band', 'Hold window'],
    ['in', 'Ex-date, counted'],
    ['out', 'Ex-date, not counted'],
    ['pay-in', 'Pay date'],
  ]);
}
