// Pure calculation module (NF-10). No DOM access, no hardcoded fee values (NF-11):
// every rate, fee and threshold comes from the `settings` argument.
// Percent settings are stored as human percents (0.16 means 0.16 %).

const PCT = 100;
const MONTHS_PER_YEAR = 12;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True when value is a finite number. */
export function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** True when value is a real ISO calendar date (YYYY-MM-DD). */
export function isIsoDate(s) {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Add whole months to an ISO date; clamps to the last day of the target month. */
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const targetMonthIndex = m - 1 + months;
  const ty = y + Math.floor(targetMonthIndex / MONTHS_PER_YEAR);
  const tm = ((targetMonthIndex % MONTHS_PER_YEAR) + MONTHS_PER_YEAR) % MONTHS_PER_YEAR;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const out = new Date(Date.UTC(ty, tm, Math.min(d, lastDay)));
  return out.toISOString().slice(0, 10);
}

/** Buy price: limit price if set, else ask (CA-02). */
export function buyPrice(stock) {
  return isNum(stock.limitPrice) && stock.limitPrice > 0 ? stock.limitPrice : stock.ask;
}

/** True when the stock trades on the Pakistan Stock Exchange (prices in PKR). */
export function isPsx(stock, settings) {
  return (settings?.psxExchanges ?? ['PSX']).includes(stock.exchange);
}

/** Local-currency units per AED: the PKR rate for PSX, 1 for UAE exchanges. */
export function fxRate(stock, settings) {
  return isPsx(stock, settings) ? settings.pkrPerAed : 1;
}

/**
 * CA-01: shares = quantity, or floor(amount / limit price or ask).
 * The amount is always AED; for PSX it is converted to PKR first.
 */
export function resolveShares(stock, settings) {
  if (isNum(stock.shares) && stock.shares > 0) return Math.floor(stock.shares);
  if (isNum(stock.amountAed) && stock.amountAed > 0) {
    const fx = settings ? fxRate(stock, settings) : 1;
    return Math.floor((stock.amountAed * fx) / buyPrice(stock));
  }
  return 0;
}

/** Flat per-trade fee for this exchange (CA-03 / CA-06). */
export function flatFee(stock, settings) {
  const list = settings.flatFeeExchanges ?? ['DFM'];
  return list.includes(stock.exchange) ? settings.dfmFlatFeeAed : 0;
}

/**
 * Fee, tax and currency profile for a stock. UAE exchanges use the main
 * settings and no tax; PSX uses its own settings (all user-editable).
 */
export function exchangeProfile(stock, settings) {
  if (isPsx(stock, settings)) {
    return {
      fx: settings.pkrPerAed,
      feePct: settings.psxFeePerSidePct,
      flat: 0,
      custodyPct: settings.psxCustodyPctYear,
      dividendTaxPct: settings.psxDividendTaxPct,
      cgtPct: settings.psxCgtPct,
      minOrderAed: settings.psxMinOrderAed,
    };
  }
  return {
    fx: 1,
    feePct: settings.feePerSidePct,
    flat: flatFee(stock, settings),
    custodyPct: settings.custodyPctYear,
    dividendTaxPct: 0,
    cgtPct: 0,
    minOrderAed: settings.minOrderAed,
  };
}

/** CA-08: dividends whose ex-date is inside (buyDate, sellDate]. */
export function dividendsInWindow(stock, shares, buyDate, sellDate) {
  let total = 0;
  for (const dv of stock.dividends ?? []) {
    if (dv.exDate > buyDate && dv.exDate <= sellDate) total += dv.amount * shares;
  }
  return total;
}

/**
 * Full result for one stock, one hold and one price scenario (CA-01..CA-10).
 * scenario: a number (percent change) or the string 'target' (use target sell
 * price where the stock has one, else 0 %).
 */
export function calcStock(stock, settings, months, scenario) {
  // Prices are in the stock's own currency (PKR for PSX); every money result is AED.
  const p = exchangeProfile(stock, settings);
  const fee = p.feePct / PCT;
  const shares = resolveShares(stock, settings);
  const price = buyPrice(stock);
  const cost = (shares * price) / p.fx; // CA-02
  const buyFees = cost * fee + p.flat; // CA-03
  const youPay = cost + buyFees; // CA-04

  const useTarget = scenario === 'target' && isNum(stock.targetSellPrice) && stock.targetSellPrice > 0;
  const scenarioPct = isNum(scenario) ? scenario : 0;
  const soldFor = useTarget ? (shares * stock.targetSellPrice) / p.fx : cost * (1 + scenarioPct / PCT); // CA-05
  const sellFees = soldFor * fee + p.flat; // CA-06
  const custody = cost * (p.custodyPct / PCT) * months / MONTHS_PER_YEAR; // CA-07
  const sellDate = addMonths(stock.buyDate, months);
  const grossDividends = dividendsInWindow(stock, shares, stock.buyDate, sellDate) / p.fx; // CA-08
  const dividendTax = grossDividends * (p.dividendTaxPct / PCT);
  const dividends = grossDividends - dividendTax;
  const gain = soldFor - sellFees - youPay;
  const tax = gain > 0 ? gain * (p.cgtPct / PCT) : 0; // capital gains tax (PSX only)
  const getBack = soldFor - sellFees - custody - tax + dividends; // CA-09
  const result = getBack - youPay; // CA-10
  const resultPct = youPay > 0 ? result / youPay : 0;

  return {
    shares, price, cost, buyFees, youPay, soldFor, sellFees, custody, tax,
    dividends, grossDividends, dividendTax, getBack, result, resultPct, sellDate,
    usedTarget: useTarget, fx: p.fx,
  };
}

/** CA-11: spread % = (ask - bid) / ask, as a fraction. */
export function spreadPct(stock) {
  return (stock.ask - stock.bid) / stock.ask;
}

/** CA-12: break-even % = (buy fees + sell fees + spread cost) / cost, at a flat price. */
export function breakEvenPct(stock, settings) {
  const r = calcStock(stock, settings, 0, 0);
  if (r.cost <= 0) return null;
  const spreadCost = (r.shares * (stock.ask - stock.bid)) / r.fx;
  return (r.buyFees + r.sellFees + spreadCost) / r.cost;
}

/** CA-13: where the ask sits in today's range, 0 = day low, 1 = day high. */
export function dayPosition(stock) {
  if (!isNum(stock.dayLow) || !isNum(stock.dayHigh)) return null;
  const range = stock.dayHigh - stock.dayLow;
  if (range <= 0) return null;
  return (stock.ask - stock.dayLow) / range;
}

/** CA-14: intraday move % = (ask - open) / open. */
export function intradayMovePct(stock) {
  if (!isNum(stock.open) || stock.open <= 0) return null;
  return (stock.ask - stock.open) / stock.open;
}

/** CA-11..CA-14 bundled for the order check card. */
export function orderCheck(stock, settings) {
  return {
    spreadPct: spreadPct(stock),
    breakEvenPct: breakEvenPct(stock, settings),
    dayPosition: dayPosition(stock),
    intradayMovePct: intradayMovePct(stock),
  };
}

/**
 * CA-15: split a budget by weights so every stock gets at least minOrder.
 * Stocks whose proportional share falls below the minimum are pinned to the
 * minimum and the rest is re-split among the others.
 */
export function splitBudget(budget, weights, minOrder) {
  const n = weights.length;
  if (n === 0) return { ok: true, allocations: [], warning: null };
  if (budget < n * minOrder) {
    return {
      ok: false,
      allocations: weights.map(() => 0),
      warning: `Budget ${budget} is below ${n} x minimum order ${minOrder}.`,
    };
  }
  const w = weights.map((x) => (isNum(x) && x > 0 ? x : 0));
  if (w.every((x) => x === 0)) w.fill(1);
  const alloc = new Array(n).fill(0);
  const pinned = new Array(n).fill(false);
  for (let guard = 0; guard <= n; guard++) {
    const free = w.map((x, i) => (pinned[i] ? 0 : x));
    const freeWeight = free.reduce((a, b) => a + b, 0);
    const freeBudget = budget - pinned.filter(Boolean).length * minOrder;
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (pinned[i]) { alloc[i] = minOrder; continue; }
      alloc[i] = freeWeight > 0 ? (freeBudget * free[i]) / freeWeight : 0;
      if (alloc[i] < minOrder) { pinned[i] = true; changed = true; }
    }
    if (!changed) break;
  }
  return { ok: true, allocations: alloc, warning: null };
}

/** Sum of per-share dividends with ex-date in the first 12 months after buy. */
export function annualDividendPerShare(stock) {
  const end = addMonths(stock.buyDate, MONTHS_PER_YEAR);
  return (stock.dividends ?? [])
    .filter((d) => d.exDate > stock.buyDate && d.exDate <= end)
    .reduce((a, d) => a + d.amount, 0);
}

/** Annual dividend per share in AED, after dividend tax (PSX converts from PKR). */
export function annualDividendPerShareAed(stock, settings) {
  const p = exchangeProfile(stock, settings);
  return (annualDividendPerShare(stock) / p.fx) * (1 - p.dividendTaxPct / PCT);
}

/** CA-16: shares needed = (monthly target x 12) / annual dividend per share. */
export function sharesForIncome(monthlyTargetAed, annualDps) {
  if (!isNum(monthlyTargetAed) || !isNum(annualDps) || annualDps <= 0) return null;
  return Math.ceil((monthlyTargetAed * MONTHS_PER_YEAR) / annualDps);
}

const SUM_KEYS = ['cost', 'buyFees', 'youPay', 'soldFor', 'sellFees', 'custody', 'tax', 'dividends', 'dividendTax', 'getBack', 'result'];

/** CA-17: totals for one plan at one hold and scenario. */
export function planTotals(stocks, settings, plan, months, scenario) {
  const rows = stocks
    .filter((s) => s.plan === plan)
    .map((s) => ({ stock: s, ...calcStock(s, settings, months, scenario) }));
  const totals = Object.fromEntries(SUM_KEYS.map((k) => [k, 0]));
  for (const r of rows) for (const k of SUM_KEYS) totals[k] += r[k];
  totals.resultPct = totals.youPay > 0 ? totals.result / totals.youPay : 0;
  return { rows, totals };
}

/** Decision matrix: result per (hold, scenario) for a plan. */
export function decisionMatrix(stocks, settings, plan, holds, scenarios) {
  return holds.map((m) => scenarios.map((sc) => planTotals(stocks, settings, plan, m, sc).totals));
}

/** Profit / loss / break-even classification on the rounded display value (FR-CL-1..3). */
export function classify(result, decimals = 0) {
  const f = 10 ** decimals;
  const r = Math.round(result * f) / f;
  if (r > 0) return 'profit';
  if (r < 0) return 'loss';
  return 'even';
}

/** Validate global settings; returns a list of messages. */
export function validateSettings(s) {
  const e = [];
  const pos = (k, label) => { if (!isNum(s[k]) || s[k] < 0) e.push(`${label} must be a number >= 0.`); };
  if (!Array.isArray(s.holdsMonths) || s.holdsMonths.length === 0 || !s.holdsMonths.every((m) => Number.isInteger(m) && m > 0)) {
    e.push('Holding periods must be a non-empty list of whole months.');
  }
  if (!Array.isArray(s.scenariosPct) || s.scenariosPct.length === 0 || !s.scenariosPct.every(isNum)) {
    e.push('Price-change scenarios must be a non-empty list of numbers.');
  } else if (s.scenariosPct.some((p) => p <= -PCT)) {
    e.push('Price-change scenarios must be above -100 %.');
  }
  pos('feePerSidePct', 'Fee per side');
  pos('dfmFlatFeeAed', 'DFM flat fee');
  pos('custodyPctYear', 'Custody fee');
  pos('minOrderAed', 'Minimum order');
  pos('budgetAed', 'Total budget');
  // PSX settings are optional: checked only when present.
  if (s.pkrPerAed !== undefined && (!isNum(s.pkrPerAed) || s.pkrPerAed <= 0)) e.push('PKR per AED must be greater than 0.');
  if (s.psxFeePerSidePct !== undefined) pos('psxFeePerSidePct', 'PSX fee per side');
  if (s.psxCustodyPctYear !== undefined) pos('psxCustodyPctYear', 'PSX custody fee');
  if (s.psxMinOrderAed !== undefined) pos('psxMinOrderAed', 'PSX minimum order');
  for (const [k, label] of [['psxDividendTaxPct', 'PSX dividend tax'], ['psxCgtPct', 'PSX capital gains tax']]) {
    if (s[k] !== undefined && (!isNum(s[k]) || s[k] < 0 || s[k] > PCT)) e.push(`${label} must be between 0 and 100.`);
  }
  if (s.monthlyIncomeTargetAed != null && (!isNum(s.monthlyIncomeTargetAed) || s.monthlyIncomeTargetAed < 0)) {
    e.push('Monthly income target must be a number >= 0.');
  }
  return e;
}

/**
 * Validate one stock (IN-01..IN-12). Returns { field: message } for every
 * invalid field; an empty object means valid.
 * rules: { exchanges, nameMin, nameMax, planMax }
 */
export function validateStock(st, settings, rules) {
  const e = {};
  const name = typeof st.name === 'string' ? st.name.trim() : '';
  if (name.length < rules.nameMin || name.length > rules.nameMax) {
    e.name = `Name must be ${rules.nameMin}-${rules.nameMax} characters.`;
  }
  const plan = typeof st.plan === 'string' ? st.plan.trim() : '';
  if (plan.length < 1 || plan.length > rules.planMax) e.plan = `Plan name must be 1-${rules.planMax} characters.`;
  if (!rules.exchanges.includes(st.exchange)) e.exchange = `Exchange must be one of ${rules.exchanges.join(', ')}.`;
  else if (isPsx(st, settings) && !(isNum(settings.pkrPerAed) && settings.pkrPerAed > 0)) {
    e.exchange = 'PSX needs a PKR per AED rate in Settings.';
  }
  const minOrder = e.exchange ? settings.minOrderAed : exchangeProfile(st, settings).minOrderAed;
  if (!isNum(st.bid) || st.bid <= 0) e.bid = 'Bid must be greater than 0.';
  if (!isNum(st.ask) || st.ask <= 0) e.ask = 'Ask must be greater than 0.';
  else if (isNum(st.bid) && st.ask < st.bid) e.ask = 'Ask must be greater than or equal to bid.';
  if (st.open != null && (!isNum(st.open) || st.open <= 0)) e.open = 'Open must be greater than 0.';
  const hasLow = st.dayLow != null;
  const hasHigh = st.dayHigh != null;
  if (hasLow !== hasHigh) e.dayRange = 'Enter both day low and day high, or neither.';
  else if (hasLow && (!isNum(st.dayLow) || !isNum(st.dayHigh) || st.dayLow <= 0 || st.dayLow > st.dayHigh)) {
    e.dayRange = 'Day low must be > 0 and <= day high.';
  }
  if (st.limitPrice != null && (!isNum(st.limitPrice) || st.limitPrice <= 0)) e.limitPrice = 'Limit price must be greater than 0.';
  if (st.targetSellPrice != null && (!isNum(st.targetSellPrice) || st.targetSellPrice <= 0)) e.targetSellPrice = 'Target sell price must be greater than 0.';

  const hasShares = st.shares != null;
  const hasAmount = st.amountAed != null;
  if (hasShares === hasAmount) {
    e.quantity = 'Enter either shares or amount (AED), not both.';
  } else if (hasShares && (!Number.isInteger(st.shares) || st.shares <= 0)) {
    e.quantity = 'Shares must be a whole number greater than 0.';
  } else if (hasAmount && (!isNum(st.amountAed) || st.amountAed <= 0)) {
    e.quantity = 'Amount must be greater than 0.';
  } else if (hasAmount && st.amountAed < minOrder) {
    e.quantity = `Amount must be at least the minimum order of AED ${minOrder}.`;
  } else if (!e.ask && !e.limitPrice && !e.exchange) {
    const shares = resolveShares(st, settings);
    const orderValue = (shares * buyPrice(st)) / fxRate(st, settings);
    if (shares < 1) {
      e.quantity = 'Amount is too small to buy even one share.';
    } else if (orderValue < minOrder) {
      e.quantity = `Order value AED ${orderValue.toFixed(0)} is below the minimum order of AED ${minOrder}.`;
    }
  }
  if (!isIsoDate(st.buyDate)) e.buyDate = 'Buy date must be a valid YYYY-MM-DD date.';
  if (st.dividends != null && !Array.isArray(st.dividends)) {
    e.dividends = 'Dividends must be a list.';
  } else {
    (st.dividends ?? []).forEach((d, i) => {
      if (!isIsoDate(d.exDate)) e.dividends = `Dividend ${i + 1}: ex-date must be YYYY-MM-DD.`;
      else if (d.payDate != null && d.payDate !== '' && !isIsoDate(d.payDate)) e.dividends = `Dividend ${i + 1}: pay date must be YYYY-MM-DD.`;
      else if (!isNum(d.amount) || d.amount < 0) e.dividends = `Dividend ${i + 1}: amount must be >= 0.`;
    });
  }
  if (st.weight != null && (!isNum(st.weight) || st.weight < 0)) e.weight = 'Weight must be a number >= 0.';
  return e;
}
