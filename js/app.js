// UI and state. All user-supplied text goes through textContent (NF-07).
import {
  calcStock, planTotals, decisionMatrix, orderCheck, splitBudget, buyPrice, resolveShares,
  annualDividendPerShare, annualDividendPerShareAed, exchangeProfile, sharesForIncome, classify, validateStock, validateSettings, isNum,
} from './calc.js';
import { renderBarChart, renderTimeline } from './charts.js';
import { attachHelp } from './help.js';

const $ = (id) => document.getElementById(id);

let config = null;
let fmt = null;
let nextId = 1;
const state = {
  data: { dataDate: null, settings: {}, stocks: [] },
  ui: { plan: null, hold: null, scenario: null, sortKey: null, sortDir: 1 },
  editingId: null,
};

// ---------------------------------------------------------------------------
// Helpers

function h(tag, opts = {}, ...children) {
  const node = document.createElement(tag);
  if (opts.className) node.className = opts.className;
  if (opts.text != null) node.textContent = String(opts.text);
  for (const [k, v] of Object.entries(opts.attrs ?? {})) if (v != null) node.setAttribute(k, String(v));
  if (opts.on) for (const [ev, fn] of Object.entries(opts.on)) node.addEventListener(ev, fn);
  for (const c of children) if (c != null) node.append(c);
  return node;
}

function makeFormatters(display) {
  const nf = (min, max) => new Intl.NumberFormat(display.locale, { minimumFractionDigits: min, maximumFractionDigits: max });
  const aed = nf(display.aedDecimals, display.aedDecimals);
  const price = nf(display.priceDecimals, display.priceDecimals);
  const pct = nf(display.pctDecimals, display.pctDecimals);
  const divi = nf(display.priceDecimals, display.dividendMaxDecimals);
  const int = nf(0, 0);
  const clean = (s) => (s === '-0' || /^-0[.,]?0*$/.test(s) ? s.slice(1) : s);
  return {
    aed: (v) => clean(aed.format(v)),
    aedLabel: (v) => `AED ${clean(aed.format(v))}`,
    price: (v) => (isNum(v) ? price.format(v) : '–'),
    pct: (frac) => (isNum(frac) ? `${clean(pct.format(frac * 100))}%` : '–'),
    signedPct: (frac) => {
      if (!isNum(frac)) return '–';
      const s = clean(pct.format(frac * 100));
      return `${frac > 0 && s !== pct.format(0) ? '+' : ''}${s}%`;
    },
    dividend: (v) => divi.format(v),
    int: (v) => int.format(v),
  };
}

/** Result label text per FR-CL-1..3. */
function resultText(result) {
  const kind = classify(result, config.display.aedDecimals);
  if (kind === 'profit') return { kind, text: `PROFIT +${fmt.aed(result)}` };
  if (kind === 'loss') return { kind, text: `LOSS -${fmt.aed(Math.abs(result))}` };
  return { kind, text: 'BREAK-EVEN' };
}

function pill(result) {
  const { kind, text } = resultText(result);
  return h('span', { className: `pill ${kind}`, text });
}

const holdLabel = (m) => (m % 12 === 0 ? `${m / 12}Y` : `${m}M`);
const holdLong = (m) => (m % 12 === 0 ? `${m / 12} year${m === 12 ? '' : 's'}` : `${m} months`);
function scenarioLabel(sc) {
  if (sc === 'target') return 'Target';
  return `${sc > 0 ? '+' : ''}${sc}%`;
}
function scenarioPhrase(sc) {
  if (sc === 'target') return 'prices reach your target sell prices';
  if (sc === 0) return 'prices stay flat';
  return sc > 0 ? `prices rise ${sc}%` : `prices fall ${Math.abs(sc)}%`;
}

function calcSettings() {
  return { ...state.data.settings, flatFeeExchanges: config.flatFeeExchanges, psxExchanges: config.psxExchanges };
}

/** Currency the stock's prices are entered in (PKR for PSX, else AED). */
function currencyOf(exchange) {
  return config.currencyByExchange?.[exchange] ?? config.baseCurrency;
}

/** Price with its currency shown when it is not AED, e.g. "245.50 PKR". */
function priceOf(stock, v) {
  const cur = currencyOf(stock.exchange);
  return cur === config.baseCurrency || !isNum(v) ? fmt.price(v) : `${fmt.price(v)} ${cur}`;
}

const PRICE_FIELDS = ['ask', 'bid', 'open', 'limitPrice', 'dayLow', 'dayHigh', 'targetSellPrice', 'divAmount'];
const CUR_IN_LABEL = /\(([A-Z]{3})\)/;

/** Relabel price inputs of a form with the currency of its selected exchange. */
function setPriceCurrency(form) {
  const cur = currencyOf(form.elements.exchange.value);
  for (const name of PRICE_FIELDS) {
    const label = form.elements[name]?.closest('label');
    if (!label) continue;
    const head = label.querySelector('.label-head') ?? label;
    const tn = [...head.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && CUR_IN_LABEL.test(n.textContent));
    if (tn) tn.textContent = tn.textContent.replace(CUR_IN_LABEL, `(${cur})`);
  }
  const th = form.querySelector('th[data-help="divAmount"]');
  if (th?.firstChild?.nodeType === Node.TEXT_NODE) th.firstChild.textContent = `${cur} per share`;
}

function validationRules() {
  return { exchanges: config.exchanges, ...config.validation };
}

function setStatus(msg) {
  $('status').textContent = msg ?? '';
}

// ---------------------------------------------------------------------------
// Data normalisation, load and save

function toNumOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const n = Number(String(v).trim());
  return Number.isNaN(n) ? NaN : n;
}

function toStrOrNull(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function normalizeStock(raw) {
  const s = raw ?? {};
  return {
    _id: nextId++,
    plan: toStrOrNull(s.plan) ?? '',
    name: toStrOrNull(s.name) ?? '',
    exchange: toStrOrNull(s.exchange)?.toUpperCase() ?? '',
    bid: toNumOrNull(s.bid),
    ask: toNumOrNull(s.ask),
    open: toNumOrNull(s.open),
    dayLow: toNumOrNull(s.dayLow),
    dayHigh: toNumOrNull(s.dayHigh),
    limitPrice: toNumOrNull(s.limitPrice),
    shares: toNumOrNull(s.shares),
    amountAed: toNumOrNull(s.amountAed),
    buyDate: toStrOrNull(s.buyDate) ?? '',
    targetSellPrice: toNumOrNull(s.targetSellPrice),
    weight: toNumOrNull(s.weight),
    dividends: Array.isArray(s.dividends)
      ? s.dividends.map((d) => ({
        exDate: toStrOrNull(d?.exDate) ?? '',
        payDate: toStrOrNull(d?.payDate),
        amount: toNumOrNull(d?.amount),
      }))
      : [],
  };
}

function normalizeData(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.stocks)) {
    throw new Error('File must contain a "stocks" list.');
  }
  const settings = { ...config.defaultSettings };
  for (const [k, v] of Object.entries(raw.settings ?? {})) {
    if (!(k in config.defaultSettings)) continue;
    if (Array.isArray(config.defaultSettings[k])) {
      settings[k] = Array.isArray(v) ? v.map((x) => toNumOrNull(x)) : settings[k];
    } else {
      settings[k] = toNumOrNull(v);
    }
  }
  return {
    dataDate: toStrOrNull(raw.dataDate),
    settings,
    stocks: raw.stocks.map(normalizeStock),
  };
}

/** Schema-shaped copy for export / storage (no internal ids). */
function exportData() {
  const { dataDate, settings, stocks } = state.data;
  return {
    dataDate: dataDate ?? null,
    settings: { ...settings },
    stocks: stocks.map(({ _id, ...rest }) => ({
      ...rest,
      dividends: rest.dividends.map((d) => ({ ...d })),
    })),
  };
}

function save() {
  try {
    localStorage.setItem(config.storageKey, JSON.stringify(exportData()));
  } catch {
    setStatus('Could not save to this browser (storage unavailable). Changes will be lost on reload.');
  }
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(config.storageKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status}).`);
  return res.json();
}

async function loadDefaults() {
  const raw = await fetchJson(config.defaultDataUrl);
  state.data = normalizeData(raw);
}

function setData(data) {
  state.data = data;
  save();
  renderAll();
}

// ---------------------------------------------------------------------------
// CSV import / export

function parseCsv(textIn) {
  const textStr = textIn.replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < textStr.length; i++) {
    const c = textStr[i];
    if (quoted) {
      if (c === '"' && textStr[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && textStr[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const CSV_COLUMNS = ['plan', 'name', 'exchange', 'bid', 'ask', 'open', 'dayLow', 'dayHigh', 'limitPrice',
  'shares', 'amountAed', 'buyDate', 'targetSellPrice', 'weight', 'dividends'];

function holdingsFromCsv(textIn) {
  const rows = parseCsv(textIn);
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one stock.');
  const header = rows[0].map((x) => x.trim());
  if (!header.includes('name')) throw new Error(`CSV header must include: ${CSV_COLUMNS.join(', ')}.`);
  const stocks = rows.slice(1).map((r) => {
    const o = {};
    header.forEach((k, i) => { o[k] = r[i] ?? ''; });
    o.dividends = (o.dividends ?? '').split(';').map((x) => x.trim()).filter(Boolean).map((part) => {
      const [exDate, payDate, amount] = part.split('|').map((x) => x.trim());
      return { exDate, payDate: payDate || null, amount };
    });
    return o;
  });
  return { dataDate: state.data.dataDate, settings: state.data.settings, stocks };
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { attrs: { href: url, download: filename } });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportResultsCsv() {
  if (!isAllValid()) { setStatus('Fix the input errors before exporting results.'); return; }
  const { plan, hold, scenario } = state.ui;
  const { rows, totals } = planTotals(state.data.stocks, calcSettings(), plan, hold, scenario);
  const r2 = (v) => Math.round(v * 100) / 100;
  const header = ['Plan', 'Stock', 'Exchange', 'Hold (months)', 'Price change', 'Sell date', 'Price currency', 'Buy price', 'Shares',
    'You pay (AED)', 'Sold for (AED)', 'Sell fees (AED)', 'Custody (AED)', 'Capital gains tax (AED)', 'Dividends after tax (AED)',
    'You get back (AED)', 'Result (AED)', 'Result %', 'Label'];
  const lines = [header];
  for (const r of rows) {
    lines.push([plan, r.stock.name, r.stock.exchange, hold, scenarioLabel(scenario), r.sellDate, currencyOf(r.stock.exchange),
      r2(r.price), r.shares, r2(r.youPay), r2(r.soldFor), r2(r.sellFees), r2(r.custody), r2(r.tax), r2(r.dividends),
      r2(r.getBack), r2(r.result), r2(r.resultPct * 100), resultText(r.result).text]);
  }
  lines.push([plan, 'TOTAL', '', hold, scenarioLabel(scenario), '', '', '', '', r2(totals.youPay), r2(totals.soldFor),
    r2(totals.sellFees), r2(totals.custody), r2(totals.tax), r2(totals.dividends), r2(totals.getBack), r2(totals.result),
    r2(totals.resultPct * 100), resultText(totals.result).text]);
  const csv = lines.map((l) => l.map(csvCell).join(',')).join('\r\n');
  const safePlan = plan.replace(/[^\w-]+/g, '_');
  download(`results_${safePlan}_${hold}m_${String(scenario).replace('-', 'minus')}.csv`, csv, 'text/csv;charset=utf-8');
}

// ---------------------------------------------------------------------------
// Validation

function collectErrors() {
  const out = [];
  for (const msg of validateSettings(state.data.settings)) out.push({ where: 'Settings', msg });
  const settings = calcSettings();
  const settingsOk = isNum(settings.minOrderAed);
  if (state.data.stocks.length === 0) out.push({ where: 'Holdings', msg: 'Add at least one stock.' });
  for (const st of state.data.stocks) {
    const errs = validateStock(st, settingsOk ? settings : { ...settings, minOrderAed: 0, psxMinOrderAed: 0 }, validationRules());
    for (const msg of Object.values(errs)) out.push({ where: st.name || '(unnamed stock)', msg, id: st._id });
  }
  return out;
}

let cachedErrors = [];
function isAllValid() {
  return cachedErrors.length === 0;
}

// ---------------------------------------------------------------------------
// Rendering

function plans() {
  return [...new Set(state.data.stocks.map((s) => s.plan))];
}

function planStocks() {
  return state.data.stocks.filter((s) => s.plan === state.ui.plan);
}

function scenariosForPlan() {
  const list = [...state.data.settings.scenariosPct].sort((a, b) => a - b);
  if (planStocks().some((s) => isNum(s.targetSellPrice) && s.targetSellPrice > 0)) list.push('target');
  return list;
}

function holds() {
  return [...state.data.settings.holdsMonths].sort((a, b) => a - b);
}

function syncUi() {
  const ps = plans();
  if (!ps.includes(state.ui.plan)) state.ui.plan = ps[0] ?? null;
  const hs = holds();
  if (!hs.includes(state.ui.hold)) state.ui.hold = hs.includes(config.defaultHoldMonths) ? config.defaultHoldMonths : hs[0];
  const sc = scenariosForPlan();
  if (!sc.includes(state.ui.scenario)) state.ui.scenario = sc.includes(config.defaultScenarioPct) ? config.defaultScenarioPct : sc[0];
}

function toggleRow(container, items, current, label, onPick) {
  container.replaceChildren(...items.map((it) => h('button', {
    className: 'toggle',
    text: label(it),
    attrs: { type: 'button', 'aria-pressed': String(it === current) },
    on: { click: () => onPick(it) },
  })));
}

function renderControls() {
  toggleRow($('plan-toggles'), plans(), state.ui.plan, (p) => p, (p) => { state.ui.plan = p; renderAll(); });
  toggleRow($('hold-toggles'), holds(), state.ui.hold, holdLabel, (m) => { state.ui.hold = m; renderResults(); });
  toggleRow($('scenario-toggles'), scenariosForPlan(), state.ui.scenario, scenarioLabel, (s) => { state.ui.scenario = s; renderResults(); });
}

function renderErrors() {
  const panel = $('error-panel');
  const list = $('error-list');
  list.replaceChildren(...cachedErrors.map((e) => h('li', { text: `${e.where}: ${e.msg}` })));
  panel.hidden = cachedErrors.length === 0;
  $('results').hidden = cachedErrors.length > 0;
}

function renderHeadlineAndKpis(totals) {
  const { plan, hold, scenario } = state.ui;
  const { kind } = resultText(totals.result);
  const outcome = kind === 'profit'
    ? `you make a profit of ${fmt.aedLabel(totals.result)}`
    : kind === 'loss' ? `you make a loss of ${fmt.aedLabel(Math.abs(totals.result))}` : 'you break even';
  $('headline').textContent = `${plan}: if ${scenarioPhrase(scenario)} and you sell after ${holdLong(hold)}, ${outcome} on ${fmt.aedLabel(totals.youPay)}.`;

  $('kpi-pay').textContent = fmt.aedLabel(totals.youPay);
  $('kpi-pay-note').textContent = `incl. ${fmt.aedLabel(totals.buyFees)} buy fees`;
  $('kpi-div').textContent = fmt.aedLabel(totals.dividends);
  $('kpi-div-note').textContent = totals.dividendTax > 0
    ? `ex-dates within ${holdLong(hold)}, after ${fmt.aedLabel(totals.dividendTax)} tax`
    : `ex-dates within ${holdLong(hold)}`;
  $('kpi-back').textContent = fmt.aedLabel(totals.getBack);
  $('kpi-back-note').textContent = totals.tax > 0
    ? `after ${fmt.aedLabel(totals.sellFees + totals.custody)} sell + custody fees and ${fmt.aedLabel(totals.tax)} capital gains tax`
    : `after ${fmt.aedLabel(totals.sellFees + totals.custody)} sell + custody fees`;
  $('kpi-result').replaceChildren(pill(totals.result));
  $('kpi-result-note').textContent = `${fmt.signedPct(totals.resultPct)} of what you pay`;
}

function renderMatrix() {
  const hs = holds();
  const scs = scenariosForPlan();
  const m = decisionMatrix(state.data.stocks, calcSettings(), state.ui.plan, hs, scs);
  const table = $('matrix');
  const cap = h('caption', { className: 'visually-hidden', text: `Decision matrix for ${state.ui.plan}: result by hold and price change` });
  const thead = h('thead', {}, h('tr', {},
    h('th', { text: 'Sell after \\ Price', attrs: { scope: 'col' } }),
    ...scs.map((s) => h('th', { text: scenarioLabel(s), attrs: { scope: 'col' } }))));
  const tbody = h('tbody');
  hs.forEach((hold, i) => {
    const tr = h('tr', {}, h('th', { text: holdLabel(hold), attrs: { scope: 'row' } }));
    scs.forEach((sc, j) => {
      const t = m[i][j];
      const { kind, text } = resultText(t.result);
      const selected = hold === state.ui.hold && sc === state.ui.scenario;
      const btn = h('button', {
        className: `cell-btn ${kind}`,
        attrs: {
          type: 'button',
          'aria-pressed': String(selected),
          'aria-label': `Sell after ${holdLong(hold)}, ${scenarioLabel(sc)}: ${text}, ${fmt.signedPct(t.resultPct)}`,
        },
        on: { click: () => { state.ui.hold = hold; state.ui.scenario = sc; renderResults(); } },
      },
      h('span', { className: 'cell-main', text }),
      h('span', { className: 'cell-sub', text: fmt.signedPct(t.resultPct) }));
      tr.appendChild(h('td', {}, btn));
    });
    tbody.appendChild(tr);
  });
  table.replaceChildren(cap, thead, tbody);
}

const STOCK_COLS = [
  { key: 'name', label: 'Stock (exchange)', get: (r) => r.stock.name.toLowerCase(), left: true },
  { key: 'price', label: 'Price', get: (r) => r.price },
  { key: 'shares', label: 'Shares', get: (r) => r.shares },
  { key: 'youPay', label: 'You pay', get: (r) => r.youPay },
  { key: 'soldFor', label: 'Sold for', get: (r) => r.soldFor },
  { key: 'fees', label: 'Sell, custody + tax', get: (r) => r.sellFees + r.custody + r.tax },
  { key: 'dividends', label: 'Dividends', get: (r) => r.dividends },
  { key: 'getBack', label: 'Get back', get: (r) => r.getBack },
  { key: 'result', label: 'Result', get: (r) => r.result },
];

function renderStockTable(rows, totals) {
  const { sortKey, sortDir } = state.ui;
  const sorted = [...rows];
  const col = STOCK_COLS.find((c) => c.key === sortKey);
  if (col) {
    sorted.sort((a, b) => {
      const va = col.get(a);
      const vb = col.get(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sortDir;
    });
  }
  const thead = h('thead', {}, h('tr', {}, ...STOCK_COLS.map((c) => {
    const active = c.key === sortKey;
    const ariaSort = active ? (sortDir === 1 ? 'ascending' : 'descending') : 'none';
    const btn = h('button', {
      className: 'sort-btn',
      attrs: { type: 'button' },
      on: {
        click: () => {
          if (state.ui.sortKey === c.key) state.ui.sortDir *= -1;
          else { state.ui.sortKey = c.key; state.ui.sortDir = c.left ? 1 : -1; }
          renderResults();
          document.querySelector(`#stock-table th[data-key="${c.key}"] button`)?.focus();
        },
      },
    }, c.label, h('span', { className: 'sort-ind', text: active ? (sortDir === 1 ? '▲' : '▼') : '', attrs: { 'aria-hidden': 'true' } }));
    return h('th', { className: c.left ? 'left' : '', attrs: { scope: 'col', 'aria-sort': ariaSort, 'data-key': c.key } }, btn);
  })));
  const tbody = h('tbody', {}, ...sorted.map((r) => h('tr', {},
    h('td', { text: `${r.stock.name} (${r.stock.exchange})` }),
    h('td', { text: priceOf(r.stock, r.price) }),
    h('td', { text: fmt.int(r.shares) }),
    h('td', { text: fmt.aed(r.youPay) }),
    h('td', { text: r.usedTarget ? `${fmt.aed(r.soldFor)} (target)` : fmt.aed(r.soldFor) }),
    h('td', { text: fmt.aed(r.sellFees + r.custody + r.tax) }),
    h('td', { text: fmt.aed(r.dividends) }),
    h('td', { text: fmt.aed(r.getBack) }),
    h('td', {}, pill(r.result)))));
  const tfoot = h('tfoot', {}, h('tr', {},
    h('td', { text: `${state.ui.plan} total` }), h('td'), h('td'),
    h('td', { text: fmt.aed(totals.youPay) }),
    h('td', { text: fmt.aed(totals.soldFor) }),
    h('td', { text: fmt.aed(totals.sellFees + totals.custody + totals.tax) }),
    h('td', { text: fmt.aed(totals.dividends) }),
    h('td', { text: fmt.aed(totals.getBack) }),
    h('td', {}, pill(totals.result))));
  const cap = h('caption', { className: 'visually-hidden', text: 'Per-stock results; column headers sort the table' });
  $('stock-table').replaceChildren(cap, thead, tbody, tfoot);
}

function renderChart(rows) {
  const { hold, scenario, plan } = state.ui;
  const chartRows = rows.map((r) => {
    const { kind, text } = resultText(r.result);
    return {
      label: r.stock.name,
      result: r.result,
      kind,
      valueLabel: text,
      tooltip: [
        `${r.stock.name} (${r.stock.exchange})`,
        `${text} (${fmt.signedPct(r.resultPct)})`,
        `You pay ${fmt.aedLabel(r.youPay)}`,
        `You get back ${fmt.aedLabel(r.getBack)}`,
        `Dividends ${fmt.aedLabel(r.dividends)}`,
        ...(r.tax > 0 ? [`Capital gains tax ${fmt.aedLabel(r.tax)}`] : []),
      ],
    };
  });
  renderBarChart($('bar-chart'), chartRows, {
    title: `Profit or loss per stock for ${plan}, sell after ${holdLong(hold)}, ${scenarioLabel(scenario)}`,
  });
}

function renderOrderCards() {
  const settings = calcSettings();
  const cards = planStocks().map((st) => {
    const oc = orderCheck(st, settings);
    const dl = h('dl', {},
      h('dt', { text: 'Spread' }), h('dd', { text: fmt.pct(oc.spreadPct) }),
      h('dt', { text: 'Break-even move' }), h('dd', { text: oc.breakEvenPct == null ? '–' : `+${fmt.pct(oc.breakEvenPct)}` }),
      h('dt', { text: 'Day position' }), h('dd', { text: oc.dayPosition == null ? '–' : fmt.pct(oc.dayPosition) }));
    if (oc.dayPosition != null) {
      const pos = Math.min(1, Math.max(0, oc.dayPosition));
      const dot = h('span', { className: 'meter-dot' });
      dot.style.left = `${pos * 100}%`;
      dl.appendChild(h('div', {
        className: 'meter',
        attrs: { role: 'img', 'aria-label': `Ask is ${fmt.pct(oc.dayPosition)} of the way from day low to day high` },
      }, dot));
    }
    dl.append(h('dt', { text: 'Intraday move' }), h('dd', { text: fmt.signedPct(oc.intradayMovePct) }));
    return h('article', { className: 'order-card' },
      h('h3', { text: `${st.name} (${st.exchange})` }),
      h('p', { className: 'hint', text: `Bid ${priceOf(st, st.bid)} / Ask ${priceOf(st, st.ask)}${isNum(st.limitPrice) ? ` / Limit ${priceOf(st, st.limitPrice)}` : ''}` }),
      dl);
  });
  $('order-cards').replaceChildren(...cards);
}

function renderTimelineView() {
  const { hold, plan } = state.ui;
  const stocks = planStocks();
  const maxHold = Math.max(...holds());
  let start = null;
  let end = null;
  const lanes = stocks.map((st) => {
    const r = calcStock(st, calcSettings(), hold, 0);
    const shares = r.shares;
    const prof = exchangeProfile(st, calcSettings());
    const cur = currencyOf(st.exchange);
    const farEnd = calcStock(st, calcSettings(), maxHold, 0).sellDate;
    start = start == null || st.buyDate < start ? st.buyDate : start;
    end = end == null || farEnd > end ? farEnd : end;
    const events = st.dividends.map((d) => {
      const inWindow = d.exDate > st.buyDate && d.exDate <= r.sellDate;
      if (d.exDate < start) start = d.exDate;
      if (d.exDate > end) end = d.exDate;
      if (d.payDate && d.payDate > end) end = d.payDate;
      return {
        exDate: d.exDate,
        payDate: d.payDate,
        inWindow,
        tooltip: [
          `${st.name}: ${cur} ${fmt.dividend(d.amount)} per share`,
          `Ex-date ${d.exDate}${d.payDate ? `, paid ${d.payDate}` : ''}`,
          inWindow
            ? `Counted: ${fmt.aedLabel(((d.amount * shares) / prof.fx) * (1 - prof.dividendTaxPct / 100))}${prof.dividendTaxPct > 0 ? ' after tax' : ''}`
            : 'Not counted: outside hold window',
        ],
      };
    });
    return { label: st.name, buyDate: st.buyDate, sellDate: r.sellDate, events };
  });
  renderTimeline($('timeline'), lanes, {
    title: `Dividend timeline for ${plan}, hold window ${holdLong(hold)}`,
    domain: [start, end],
    today: state.data.dataDate,
  });
}

function renderBudget() {
  const stocks = planStocks();
  const { budgetAed, minOrderAed } = state.data.settings;
  const weights = stocks.map((s) => (isNum(s.weight) ? s.weight : 1));
  const split = splitBudget(budgetAed, weights, minOrderAed);
  const settings = calcSettings();
  const orderAed = (st) => calcStock(st, settings, 0, 0).cost;
  $('budget-hint').textContent = `Split of ${fmt.aedLabel(budgetAed)} across ${state.ui.plan} by weight, each at least ${fmt.aedLabel(minOrderAed)}. Fees not included.`;
  const thead = h('thead', {}, h('tr', {},
    h('th', { text: 'Stock', attrs: { scope: 'col' } }), h('th', { text: 'Weight', attrs: { scope: 'col' } }),
    h('th', { text: 'Allocation', attrs: { scope: 'col' } }), h('th', { text: 'Shares at buy price', attrs: { scope: 'col' } }),
    h('th', { text: 'Current order', attrs: { scope: 'col' } })));
  const tbody = h('tbody', {}, ...stocks.map((st, i) => {
    const alloc = split.allocations[i];
    const sh = resolveShares({ ...st, shares: null, amountAed: alloc }, settings);
    return h('tr', {},
      h('td', { text: st.name }), h('td', { text: String(weights[i]) }),
      h('td', { text: fmt.aed(alloc) }), h('td', { text: fmt.int(sh) }),
      h('td', { text: fmt.aed(orderAed(st)) }));
  }));
  $('budget-table').replaceChildren(thead, tbody);
  const warn = $('budget-warning');
  const totalCurrent = stocks.reduce((a, st) => a + orderAed(st), 0);
  let msg = split.ok ? null : `Not possible: ${fmt.aedLabel(budgetAed)} cannot give ${stocks.length} stocks at least ${fmt.aedLabel(minOrderAed)} each.`;
  if (!msg && totalCurrent > budgetAed) msg = `Current orders total ${fmt.aedLabel(totalCurrent)}, above the budget of ${fmt.aedLabel(budgetAed)}.`;
  warn.textContent = msg ?? '';
  warn.hidden = !msg;
}

function renderIncome() {
  const target = state.data.settings.monthlyIncomeTargetAed;
  const stocks = planStocks();
  const hint = $('income-hint');
  if (!isNum(target) || target <= 0) {
    hint.textContent = 'Set a monthly income target in Settings to see how many shares each stock would need on its own.';
  } else {
    hint.textContent = `Shares each stock would need, on its own, to pay ${fmt.aedLabel(target)} a month from its next 12 months of dividends.`;
  }
  const settings = calcSettings();
  const thead = h('thead', {}, h('tr', {},
    h('th', { text: 'Stock', attrs: { scope: 'col' } }), h('th', { text: 'Dividend / share (12M)', attrs: { scope: 'col' } }),
    h('th', { text: 'Yield on buy price', attrs: { scope: 'col' } }), h('th', { text: 'Your monthly income', attrs: { scope: 'col' } }),
    h('th', { text: 'Shares needed', attrs: { scope: 'col' } }), h('th', { text: 'Cost of those shares', attrs: { scope: 'col' } })));
  const tbody = h('tbody', {}, ...stocks.map((st) => {
    const dps = annualDividendPerShare(st);
    const dpsAed = annualDividendPerShareAed(st, settings);
    const need = isNum(target) && target > 0 ? sharesForIncome(target, dpsAed) : null;
    const price = buyPrice(st);
    const fx = exchangeProfile(st, settings).fx;
    const cur = currencyOf(st.exchange);
    return h('tr', {},
      h('td', { text: st.name }),
      h('td', { text: cur === config.baseCurrency ? fmt.dividend(dps) : `${fmt.dividend(dps)} ${cur}` }),
      h('td', { text: fmt.pct(dps / price) }),
      h('td', { text: fmt.aedLabel((resolveShares(st, settings) * dpsAed) / 12) }),
      h('td', { text: need == null ? '–' : fmt.int(need) }),
      h('td', { text: need == null ? '–' : fmt.aedLabel((need * price) / fx) }));
  }));
  $('income-table').replaceChildren(thead, tbody);
}

function renderAssumptions() {
  const s = state.data.settings;
  const items = [
    `Fee per side (incl. VAT): ${s.feePerSidePct}% of trade value, charged on buy and on sell.`,
    `DFM flat fee: AED ${s.dfmFlatFeeAed} per trade on ${config.flatFeeExchanges.join(', ')} (buy and sell).`,
    `Custody: ${s.custodyPctYear}% per year of cost, pro-rated by months held.`,
    `PSX (Pakistan): prices and dividends in PKR. Fee ${s.psxFeePerSidePct}% per side, custody ${s.psxCustodyPctYear}% a year, no flat fee, minimum order ${fmt.aedLabel(s.psxMinOrderAed ?? 0)}.`,
    `PSX tax: ${s.psxDividendTaxPct}% withheld from dividends; ${s.psxCgtPct}% capital gains tax on a profitable sale (after fees). UAE exchanges: no tax.`,
    'Buy price is the limit price if set, else the ask. Price change applies to cost; "Target" uses each stock\'s target sell price.',
    'Dividends count only when the ex-date is after the buy date and on or before the sell date. No reinvestment. The exchange rate is fixed: currency moves are not modelled.',
    'Spread cost is included in break-even, not in the result, since the result already uses the ask as buy price.',
  ];
  $('assumption-list').replaceChildren(...items.map((t) => h('li', { text: t })));
  $('data-date').textContent = state.data.dataDate ? `Data as of ${state.data.dataDate}.` : '';
}

function renderHoldings() {
  const errorIds = new Map();
  for (const e of cachedErrors) if (e.id != null && !errorIds.has(e.id)) errorIds.set(e.id, e.msg);
  const thead = h('thead', {}, h('tr', {}, ...['Plan', 'Stock', 'Exchange', 'Bid / Ask', 'Quantity', 'Buy date', 'Dividends', 'Status', 'Actions']
    .map((t) => h('th', { text: t, attrs: { scope: 'col' } }))));
  const tbody = h('tbody', {}, ...state.data.stocks.map((st) => {
    const err = errorIds.get(st._id);
    const qty = isNum(st.shares) ? `${fmt.int(st.shares)} shares` : isNum(st.amountAed) ? fmt.aedLabel(st.amountAed) : '–';
    return h('tr', { className: err ? 'invalid' : '' },
      h('td', { text: st.plan }),
      h('td', { text: st.name }),
      h('td', { text: st.exchange }),
      h('td', { text: `${priceOf(st, st.bid)} / ${priceOf(st, st.ask)}` }),
      h('td', { text: qty }),
      h('td', { text: st.buyDate }),
      h('td', { text: String(st.dividends.length) }),
      h('td', { text: err ?? 'OK' }),
      h('td', {}, h('span', { className: 'row-actions' },
        h('button', { className: 'btn btn-small', text: 'Edit', attrs: { type: 'button', 'aria-label': `Edit ${st.name}` }, on: { click: () => openStockDialog(st._id) } }),
        h('button', { className: 'btn btn-small btn-danger', text: 'Delete', attrs: { type: 'button', 'aria-label': `Delete ${st.name}` }, on: { click: () => deleteStock(st._id) } }))));
  }));
  if (state.data.stocks.length === 0) {
    tbody.appendChild(h('tr', { className: 'empty-row' }, h('td', { text: 'No stocks yet. Use the form above to add your first one.', attrs: { colspan: 9 } })));
  }
  $('holdings-table').replaceChildren(thead, tbody);
  $('plan-list').replaceChildren(...plans().map((p) => h('option', { attrs: { value: p } })));
}

const SETTING_FIELDS = ['feePerSidePct', 'dfmFlatFeeAed', 'custodyPctYear', 'minOrderAed', 'budgetAed', 'monthlyIncomeTargetAed',
  'pkrPerAed', 'psxFeePerSidePct', 'psxCustodyPctYear', 'psxDividendTaxPct', 'psxCgtPct', 'psxMinOrderAed'];

function renderSettingsForm() {
  const form = $('settings-form');
  const s = state.data.settings;
  const active = document.activeElement;
  const opts = [...new Set([...config.holdOptionsMonths, ...(s.holdsMonths ?? []).filter(Number.isInteger)])].sort((a, b) => a - b);
  $('hold-options').replaceChildren(...opts.map((m) => h('label', { className: 'inline' },
    h('input', { attrs: { type: 'checkbox', name: 'hold', value: m, ...(s.holdsMonths?.includes(m) ? { checked: '' } : {}) } }),
    holdLabel(m))));
  for (const k of SETTING_FIELDS) {
    if (form.elements[k] !== active) form.elements[k].value = isNum(s[k]) ? String(s[k]) : '';
  }
  if (form.elements.scenariosPct !== active) {
    form.elements.scenariosPct.value = (s.scenariosPct ?? []).map((x) => (isNum(x) ? x : '?')).join(', ');
  }
  if (form.elements.dataDate !== active) form.elements.dataDate.value = state.data.dataDate ?? '';
  $('settings-errors').replaceChildren(...validateSettings(s).map((m) => h('li', { text: m })));
}

function renderResults() {
  if (!isAllValid() || !state.ui.plan) return;
  syncUi();
  renderControls();
  const { rows, totals } = planTotals(state.data.stocks, calcSettings(), state.ui.plan, state.ui.hold, state.ui.scenario);
  renderHeadlineAndKpis(totals);
  renderMatrix();
  renderStockTable(rows, totals);
  renderChart(rows);
  renderTimelineView();
}

function renderAll() {
  cachedErrors = collectErrors();
  renderErrors();
  renderHoldings();
  renderSettingsForm();
  if (!isAllValid()) {
    $('plan-toggles').replaceChildren();
    $('hold-toggles').replaceChildren();
    $('scenario-toggles').replaceChildren();
    return;
  }
  renderAssumptions();
  syncUi();
  renderOrderCards();
  renderBudget();
  renderIncome();
  renderResults();
}

// ---------------------------------------------------------------------------
// Settings form

function readSettingsForm() {
  const form = $('settings-form');
  const holdsMonths = [...form.querySelectorAll('input[name="hold"]:checked')].map((i) => Number(i.value));
  const scenariosPct = form.elements.scenariosPct.value
    .split(/[,;\s]+/).map((x) => x.trim().replace('−', '-').replace('%', '')).filter(Boolean).map(Number);
  const s = { ...state.data.settings, holdsMonths, scenariosPct: [...new Set(scenariosPct)] };
  for (const k of SETTING_FIELDS) {
    s[k] = toNumOrNull(form.elements[k].value);
  }
  state.data.settings = s;
  state.data.dataDate = toStrOrNull(form.elements.dataDate.value);
  save();
  renderAll();
}

// ---------------------------------------------------------------------------
// Stock dialog

const FIELD_FOR_ERROR = {
  name: 'name', plan: 'plan', exchange: 'exchange', bid: 'bid', ask: 'ask', open: 'open',
  dayRange: 'dayLow', limitPrice: 'limitPrice', targetSellPrice: 'targetSellPrice',
  quantity: 'qty', buyDate: 'buyDate', weight: 'weight',
};

function divRow(d = {}) {
  const tr = h('tr', {},
    h('td', {}, h('input', { attrs: { type: 'date', name: 'exDate', 'aria-label': 'Ex-date', value: d.exDate ?? '' } })),
    h('td', {}, h('input', { attrs: { type: 'date', name: 'payDate', 'aria-label': 'Pay date', value: d.payDate ?? '' } })),
    h('td', {}, h('input', { attrs: { type: 'number', name: 'amount', step: 'any', min: '0', 'aria-label': 'Amount per share (AED)', value: isNum(d.amount) ? d.amount : '' } })));
  tr.appendChild(h('td', {}, h('button', {
    className: 'btn btn-small btn-danger', text: 'Remove', attrs: { type: 'button', 'aria-label': 'Remove dividend' },
    on: { click: () => tr.remove() },
  })));
  return tr;
}

function openStockDialog(id, prefill = null) {
  const form = $('stock-form');
  form.reset();
  state.editingId = id;
  const st = id == null ? prefill : state.data.stocks.find((s) => s._id === id);
  $('dialog-title').textContent = id != null && st ? `Edit ${st.name}` : 'Add stock';
  form.elements.exchange.replaceChildren(...config.exchanges.map((x) => h('option', { text: x, attrs: { value: x } })));
  const set = (k, v) => { form.elements[k].value = v == null || (typeof v === 'number' && Number.isNaN(v)) ? '' : String(v); };
  if (st) {
    for (const k of ['plan', 'name', 'exchange', 'buyDate', 'bid', 'ask', 'open', 'limitPrice', 'dayLow', 'dayHigh', 'targetSellPrice', 'weight']) set(k, st[k]);
    const useAmount = st.shares == null && st.amountAed != null;
    form.querySelector(`input[name="qtyUnit"][value="${useAmount ? 'amount' : 'shares'}"]`).checked = true;
    set('qty', useAmount ? st.amountAed : st.shares);
  } else {
    set('plan', state.ui.plan ?? '');
    set('buyDate', state.data.dataDate ?? new Date().toISOString().slice(0, 10));
  }
  $('div-rows').replaceChildren(...(st?.dividends ?? []).map(divRow));
  setPriceCurrency(form);
  $('stock-errors').replaceChildren();
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  $('stock-dialog').showModal();
  form.elements.plan.focus();
}

function readStockForm() {
  const f = $('stock-form').elements;
  const unit = $('stock-form').querySelector('input[name="qtyUnit"]:checked').value;
  const qty = toNumOrNull(f.qty.value);
  return {
    _id: state.editingId ?? nextId++,
    plan: f.plan.value.trim(),
    name: f.name.value.trim(),
    exchange: f.exchange.value,
    bid: toNumOrNull(f.bid.value),
    ask: toNumOrNull(f.ask.value),
    open: toNumOrNull(f.open.value),
    dayLow: toNumOrNull(f.dayLow.value),
    dayHigh: toNumOrNull(f.dayHigh.value),
    limitPrice: toNumOrNull(f.limitPrice.value),
    shares: unit === 'shares' ? qty : null,
    amountAed: unit === 'amount' ? qty : null,
    buyDate: f.buyDate.value,
    targetSellPrice: toNumOrNull(f.targetSellPrice.value),
    weight: toNumOrNull(f.weight.value),
    dividends: [...$('div-rows').querySelectorAll('tr')].map((tr) => ({
      exDate: tr.querySelector('[name="exDate"]').value,
      payDate: toStrOrNull(tr.querySelector('[name="payDate"]').value),
      amount: toNumOrNull(tr.querySelector('[name="amount"]').value),
    })).filter((d) => d.exDate || d.amount != null),
  };
}

function saveStockFromDialog(ev) {
  ev.preventDefault();
  const st = readStockForm();
  const form = $('stock-form');
  const errs = validateStock(st, calcSettings(), validationRules());
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  const keys = Object.keys(errs);
  if (keys.length) {
    for (const k of keys) {
      const name = FIELD_FOR_ERROR[k];
      if (name && form.elements[name]) form.elements[name].setAttribute('aria-invalid', 'true');
      if (k === 'dayRange') form.elements.dayHigh.setAttribute('aria-invalid', 'true');
    }
    $('stock-errors').replaceChildren(...Object.values(errs).map((m) => h('li', { text: m })));
    const first = FIELD_FOR_ERROR[keys[0]];
    if (first && form.elements[first]) form.elements[first].focus();
    return;
  }
  st.dividends.sort((a, b) => (a.exDate < b.exDate ? -1 : 1));
  const idx = state.data.stocks.findIndex((s) => s._id === st._id);
  if (idx >= 0) state.data.stocks[idx] = st;
  else { state.data.stocks.push(st); resetQuickAdd(false); }
  state.ui.plan = st.plan;
  $('stock-dialog').close();
  save();
  renderAll();
  setStatus(`Saved ${st.name}.`);
}

// ---------------------------------------------------------------------------
// Quick add (one line form above the stock list)

const QUICK_FIELD_FOR_ERROR = {
  name: 'name', plan: 'plan', exchange: 'exchange', bid: 'bid', ask: 'ask',
  quantity: 'shares', buyDate: 'buyDate', dividends: 'divAmount',
};

function setupQuickAdd() {
  const f = $('quick-add').elements;
  f.exchange.replaceChildren(...config.exchanges.map((x) => h('option', { text: x, attrs: { value: x } })));
  f.exchange.addEventListener('change', () => setPriceCurrency($('quick-add')));
  $('stock-form').elements.exchange.addEventListener('change', () => setPriceCurrency($('stock-form')));
  resetQuickAdd(true);
}

function resetQuickAdd(full) {
  const form = $('quick-add');
  const f = form.elements;
  const keep = { plan: f.plan.value, exchange: f.exchange.value, buyDate: f.buyDate.value };
  form.reset();
  f.plan.value = (!full && keep.plan) || state.ui.plan || plans()[0] || 'Plan A';
  if (!full && keep.exchange) f.exchange.value = keep.exchange;
  f.buyDate.value = (!full && keep.buyDate) || state.data.dataDate || new Date().toISOString().slice(0, 10);
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  $('quick-errors').replaceChildren();
  setPriceCurrency(form);
}

function readQuickAdd() {
  const f = $('quick-add').elements;
  const ask = toNumOrNull(f.ask.value);
  const bid = toNumOrNull(f.bid.value);
  const divAmount = toNumOrNull(f.divAmount.value);
  const divExDate = toStrOrNull(f.divExDate.value);
  return {
    _id: null,
    plan: f.plan.value.trim(),
    name: f.name.value.trim(),
    exchange: f.exchange.value,
    bid: bid ?? ask,
    ask,
    open: null, dayLow: null, dayHigh: null, limitPrice: null,
    shares: toNumOrNull(f.shares.value),
    amountAed: toNumOrNull(f.amountAed.value),
    buyDate: f.buyDate.value,
    targetSellPrice: null,
    weight: null,
    dividends: divAmount != null || divExDate ? [{ exDate: divExDate ?? '', payDate: null, amount: divAmount ?? 0 }] : [],
  };
}

function submitQuickAdd(ev) {
  ev.preventDefault();
  const form = $('quick-add');
  const st = readQuickAdd();
  const errs = validateStock(st, calcSettings(), validationRules());
  form.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
  const keys = Object.keys(errs);
  if (keys.length) {
    for (const k of keys) {
      const name = QUICK_FIELD_FOR_ERROR[k];
      if (name && form.elements[name]) form.elements[name].setAttribute('aria-invalid', 'true');
      if (k === 'quantity') form.elements.amountAed.setAttribute('aria-invalid', 'true');
      if (k === 'dividends') form.elements.divExDate.setAttribute('aria-invalid', 'true');
    }
    $('quick-errors').replaceChildren(...Object.values(errs).map((m) => h('li', { text: m })));
    const first = QUICK_FIELD_FOR_ERROR[keys[0]];
    if (first && form.elements[first]) form.elements[first].focus();
    return;
  }
  st._id = nextId++;
  state.data.stocks.push(st);
  state.ui.plan = st.plan;
  save();
  resetQuickAdd(false);
  renderAll();
  setStatus(`Added ${st.name} to ${st.plan}.`);
  form.elements.name.focus();
}

function deleteStock(id) {
  const st = state.data.stocks.find((s) => s._id === id);
  if (!st || !window.confirm(`Delete ${st.name} from ${st.plan}?`)) return;
  state.data.stocks = state.data.stocks.filter((s) => s._id !== id);
  save();
  renderAll();
  setStatus(`Deleted ${st.name}.`);
}

// ---------------------------------------------------------------------------
// Upload, reset, events

async function handleUpload(file) {
  try {
    const content = await file.text();
    const isCsv = /\.csv$/i.test(file.name) || file.type === 'text/csv';
    const raw = isCsv ? holdingsFromCsv(content) : JSON.parse(content);
    setData(normalizeData(raw));
    setStatus(isAllValid() ? `Loaded ${file.name}.` : `Loaded ${file.name}, but some inputs need fixing.`);
  } catch (err) {
    setStatus(`Could not read ${file.name}: ${err.message}`);
  }
}

async function reset() {
  if (!window.confirm('Replace your saved data with the repo defaults?')) return;
  try { localStorage.removeItem(config.storageKey); } catch { /* storage unavailable */ }
  try {
    await loadDefaults();
    state.ui = { plan: null, hold: null, scenario: null, sortKey: null, sortDir: 1 };
    save();
    renderAll();
    resetQuickAdd(true);
    setStatus('Restored default data.');
  } catch (err) {
    setStatus(err.message);
  }
}

function wireEvents() {
  $('upload-input').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    e.target.value = '';
  });
  $('export-json').addEventListener('click', () => {
    download('holdings.json', `${JSON.stringify(exportData(), null, 2)}\n`, 'application/json');
  });
  $('export-csv').addEventListener('click', exportResultsCsv);
  $('print-btn').addEventListener('click', () => window.print());
  $('reset-btn').addEventListener('click', reset);
  $('add-stock').addEventListener('click', () => openStockDialog(null, readQuickAdd()));
  $('quick-add').addEventListener('submit', submitQuickAdd);
  // Charts size themselves to their container, which is 0 wide while the Guide tab is open.
  window.addEventListener('dashboard-shown', () => { if (config) renderResults(); });
  $('jump-add').addEventListener('click', (e) => {
    e.preventDefault();
    window.showTab?.('dashboard');
    $('holdings').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('quick-add').elements.name.focus({ preventScroll: true });
  });
  $('add-div').addEventListener('click', () => {
    const row = divRow();
    $('div-rows').appendChild(row);
    row.querySelector('input').focus();
  });
  $('stock-form').addEventListener('submit', saveStockFromDialog);
  $('cancel-stock').addEventListener('click', () => $('stock-dialog').close());
  $('settings-form').addEventListener('change', readSettingsForm);
  $('settings-form').addEventListener('submit', (e) => e.preventDefault());
  window.addEventListener('beforeprint', () => { $('assumptions').open = true; });
  let resizeTimer = null;
  let lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderResults, 150);
  });
  window.addEventListener('scroll', () => { const t = $('tooltip'); if (t) t.hidden = true; }, { passive: true });
}

async function init() {
  $('not-started').hidden = true;
  try {
    config = await fetchJson('config.json');
    fmt = makeFormatters(config.display);
    wireEvents();
    const saved = loadSaved();
    let loaded = false;
    if (saved) {
      try { state.data = normalizeData(saved); loaded = true; } catch { /* fall back to defaults */ }
    }
    if (!loaded) await loadDefaults();
    renderAll();
    setupQuickAdd();
    attachHelp(document);
  } catch (err) {
    setStatus(`Could not start: ${err.message} If you opened index.html from disk, serve the folder over HTTP instead (see README).`);
  }
}

init();
