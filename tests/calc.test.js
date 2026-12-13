// Run with: npm test   (or: node --test tests/calc.test.js)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addMonths, isIsoDate, buyPrice, resolveShares, flatFee, dividendsInWindow, calcStock,
  spreadPct, breakEvenPct, dayPosition, intradayMovePct, orderCheck, splitBudget,
  annualDividendPerShare, sharesForIncome, planTotals, decisionMatrix, classify,
  validateStock, validateSettings, exchangeProfile, fxRate, annualDividendPerShareAed,
} from '../js/calc.js';

const root = new URL('../', import.meta.url);
const config = JSON.parse(readFileSync(new URL('config.json', root), 'utf8'));
const data = JSON.parse(readFileSync(new URL('data/holdings.json', root), 'utf8'));
const settings = { ...data.settings, flatFeeExchanges: config.flatFeeExchanges };
const rules = { exchanges: config.exchanges, ...config.validation };

const close = (actual, expected, tol = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${expected}, got ${actual}`);

const base = {
  plan: 'P', name: 'Test', exchange: 'ADX', bid: 9.9, ask: 10, open: 9.8, dayLow: 9.5, dayHigh: 10.5,
  limitPrice: null, shares: 1000, amountAed: null, buyDate: '2026-12-15', targetSellPrice: null, dividends: [],
};
const S = { ...config.defaultSettings, flatFeeExchanges: config.flatFeeExchanges, psxExchanges: config.psxExchanges };

describe('dates', () => {
  test('addMonths adds months and clamps month end', () => {
    assert.equal(addMonths('2026-12-15', 3), '2027-03-15');
    assert.equal(addMonths('2026-12-15', 12), '2027-12-15');
    assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
    assert.equal(addMonths('2027-11-30', 3), '2028-02-29');
  });
  test('isIsoDate rejects bad dates', () => {
    assert.ok(isIsoDate('2027-02-28'));
    assert.ok(!isIsoDate('2027-02-30'));
    assert.ok(!isIsoDate('15/12/2026'));
    assert.ok(!isIsoDate(null));
  });
});

describe('CA-01 shares', () => {
  test('uses share quantity when given', () => assert.equal(resolveShares(base), 1000));
  test('floors amount / ask', () => assert.equal(resolveShares({ ...base, shares: null, amountAed: 10005 }), 1000));
  test('floors amount / limit price when set', () =>
    assert.equal(resolveShares({ ...base, shares: null, amountAed: 10000, limitPrice: 9.95 }), 1005));
});

describe('CA-02..CA-10 single stock', () => {
  test('CA-02 cost uses limit price if set, else ask', () => {
    assert.equal(buyPrice(base), 10);
    assert.equal(buyPrice({ ...base, limitPrice: 9.95 }), 9.95);
    close(calcStock({ ...base, limitPrice: 9.95 }, S, 3, 0).cost, 9950);
  });
  test('CA-03 / CA-04 buy fees and you pay (ADX: no flat fee)', () => {
    const r = calcStock(base, S, 3, 0);
    close(r.cost, 10000);
    close(r.buyFees, 16);
    close(r.youPay, 10016);
  });
  test('CA-03 DFM adds the flat fee per trade', () => {
    assert.equal(flatFee({ exchange: 'DFM' }, S), 10.5);
    assert.equal(flatFee({ exchange: 'NASDAQ_DUBAI' }, S), 0);
    const r = calcStock({ ...base, exchange: 'DFM' }, S, 3, 0);
    close(r.buyFees, 26.5);
    close(r.sellFees, 26.5);
  });
  test('CA-05 sold for applies scenario %', () => {
    close(calcStock(base, S, 3, 10).soldFor, 11000);
    close(calcStock(base, S, 3, -5).soldFor, 9500);
  });
  test('CA-05 target sell price when scenario is target', () => {
    const st = { ...base, targetSellPrice: 11.5 };
    const r = calcStock(st, S, 3, 'target');
    close(r.soldFor, 11500);
    assert.equal(r.usedTarget, true);
    close(calcStock(base, S, 3, 'target').soldFor, 10000); // no target -> flat
  });
  test('CA-06 sell fees on sold-for value', () => close(calcStock(base, S, 3, 10).sellFees, 17.6));
  test('CA-07 custody pro-rated by months', () => {
    close(calcStock(base, S, 12, 0).custody, 10.5);
    close(calcStock(base, S, 6, 0).custody, 5.25);
  });
  test('CA-09 / CA-10 get back, result and result %', () => {
    const st = { ...base, dividends: [{ exDate: '2027-02-01', payDate: '2027-02-15', amount: 0.2 }] };
    const r = calcStock(st, S, 12, 0);
    close(r.dividends, 200);
    close(r.getBack, 10000 - 16 - 10.5 + 200);
    close(r.result, r.getBack - 10016);
    close(r.resultPct, r.result / 10016);
  });
});

describe('CA-08 / AC-4 dividends only inside the hold window', () => {
  const st = {
    ...base,
    dividends: [
      { exDate: '2026-12-15', amount: 1 }, // on buy date: excluded
      { exDate: '2027-03-15', amount: 2 }, // on 3M sell date: included
      { exDate: '2027-03-16', amount: 4 }, // day after 3M sell: excluded at 3M
    ],
  };
  test('buy date < ex-date <= sell date', () => {
    close(dividendsInWindow(st, 10, '2026-12-15', '2027-03-15'), 20);
    close(calcStock(st, S, 3, 0).dividends, 2000);
    close(calcStock(st, S, 6, 0).dividends, 6000);
  });
});

describe('CA-11..CA-14 order check', () => {
  test('CA-11 spread %', () => close(spreadPct(base), 0.01));
  test('CA-12 break-even %', () => {
    // buy fee 16 + sell fee 16 + spread 1000 x 0.1 = 132 on cost 10000
    close(breakEvenPct(base, S), 0.0132);
  });
  test('CA-13 day position', () => {
    close(dayPosition(base), 0.5);
    assert.equal(dayPosition({ ...base, dayLow: null, dayHigh: null }), null);
    assert.equal(dayPosition({ ...base, dayLow: 10, dayHigh: 10 }), null);
  });
  test('CA-14 intraday move %', () => {
    close(intradayMovePct(base), (10 - 9.8) / 9.8);
    assert.equal(intradayMovePct({ ...base, open: null }), null);
  });
  test('orderCheck bundles all four', () => {
    const oc = orderCheck(base, S);
    assert.deepEqual(Object.keys(oc), ['spreadPct', 'breakEvenPct', 'dayPosition', 'intradayMovePct']);
  });
});

describe('CA-15 budget split', () => {
  test('splits by weight', () => {
    const r = splitBudget(40000, [1, 1, 2], 5000);
    assert.ok(r.ok);
    r.allocations.forEach((a, i) => close(a, [10000, 10000, 20000][i]));
  });
  test('raises small allocations to the minimum', () => {
    const r = splitBudget(40000, [1, 10, 10], 5000);
    assert.ok(r.ok);
    close(r.allocations[0], 5000);
    close(r.allocations[1], 17500);
    close(r.allocations.reduce((a, b) => a + b, 0), 40000);
    r.allocations.forEach((a) => assert.ok(a >= 5000 - 1e-9));
  });
  test('warns when budget cannot cover the minimum for every stock', () => {
    const r = splitBudget(12000, [1, 1, 1], 5000);
    assert.equal(r.ok, false);
    assert.match(r.warning, /minimum/);
  });
});

describe('CA-16 income target', () => {
  test('shares needed = monthly x 12 / annual DPS', () => {
    assert.equal(sharesForIncome(100, 0.5), 2400);
    assert.equal(sharesForIncome(100, 0.7), Math.ceil(1200 / 0.7));
    assert.equal(sharesForIncome(100, 0), null);
  });
  test('annual DPS counts ex-dates in the 12 months after buy', () => {
    const st = { ...base, dividends: [{ exDate: '2027-03-01', amount: 0.1 }, { exDate: '2027-09-01', amount: 0.1 }, { exDate: '2028-03-01', amount: 0.1 }] };
    close(annualDividendPerShare(st), 0.2);
  });
});

describe('CA-17 plan totals and matrix', () => {
  test('totals equal the sum of per-stock values', () => {
    const { rows, totals } = planTotals(data.stocks, settings, 'Plan A', 6, 5);
    assert.equal(rows.length, 4);
    for (const k of ['youPay', 'soldFor', 'sellFees', 'custody', 'dividends', 'getBack', 'result']) {
      close(totals[k], rows.reduce((a, r) => a + r[k], 0), 1e-6);
    }
  });
  test('matrix shape is holds x scenarios', () => {
    const m = decisionMatrix(data.stocks, settings, 'Plan A', [3, 6, 12], [-10, 0, 10]);
    assert.equal(m.length, 3);
    assert.equal(m[0].length, 3);
    assert.ok(m[2][2].result > m[2][0].result);
  });
});

describe('AC-1 sample Plan A', () => {
  test('3M / 0% is LOSS 180 (+/-1)', () => {
    const { totals } = planTotals(data.stocks, settings, 'Plan A', 3, 0);
    assert.ok(Math.abs(totals.result - -180) <= 1, `got ${totals.result}`);
    assert.equal(classify(totals.result), 'loss');
  });
  test('1Y / 0% is PROFIT 1,776 (+/-1)', () => {
    const { totals } = planTotals(data.stocks, settings, 'Plan A', 12, 0);
    assert.ok(Math.abs(totals.result - 1776) <= 1, `got ${totals.result}`);
    assert.equal(classify(totals.result), 'profit');
  });
});

describe('labels (FR-CL / AC-3)', () => {
  test('classify follows the sign of the rounded value', () => {
    assert.equal(classify(12.4), 'profit');
    assert.equal(classify(-0.6), 'loss');
    assert.equal(classify(0.4), 'even');
    assert.equal(classify(-0.4), 'even');
  });
});

describe('validation (FR-IN-5 / AC-5)', () => {
  test('sample data is valid', () => {
    assert.deepEqual(validateSettings(data.settings), []);
    for (const st of data.stocks) assert.deepEqual(validateStock(st, data.settings, rules), {}, st.name);
  });
  test('ask < bid is an error', () => {
    assert.ok(validateStock({ ...base, ask: 9.8 }, S, rules).ask);
  });
  test('amount below minimum order is an error', () => {
    assert.ok(validateStock({ ...base, shares: null, amountAed: 4000 }, S, rules).quantity);
  });
  test('share order below minimum order is an error', () => {
    assert.ok(validateStock({ ...base, shares: 100 }, S, rules).quantity);
  });
  test('shares and amount together is an error', () => {
    assert.ok(validateStock({ ...base, amountAed: 10000 }, S, rules).quantity);
  });
  test('name length, exchange, dates, day range, dividends', () => {
    assert.ok(validateStock({ ...base, name: '' }, S, rules).name);
    assert.ok(validateStock({ ...base, name: 'x'.repeat(61) }, S, rules).name);
    assert.ok(validateStock({ ...base, exchange: 'NYSE' }, S, rules).exchange);
    assert.ok(validateStock({ ...base, buyDate: '2026-13-01' }, S, rules).buyDate);
    assert.ok(validateStock({ ...base, dayLow: 11, dayHigh: 10 }, S, rules).dayRange);
    assert.ok(validateStock({ ...base, dividends: [{ exDate: '2027-01-01', amount: -1 }] }, S, rules).dividends);
    assert.ok(validateStock({ ...base, plan: '' }, S, rules).plan);
  });
  test('bad settings are reported', () => {
    assert.ok(validateSettings({ ...config.defaultSettings, holdsMonths: [] }).length > 0);
    assert.ok(validateSettings({ ...config.defaultSettings, feePerSidePct: -1 }).length > 0);
  });
});

describe('AC-6 export round trip', () => {
  test('JSON round trip gives identical results', () => {
    const copy = JSON.parse(JSON.stringify(data));
    const a = decisionMatrix(data.stocks, settings, 'Plan B', [3, 6, 12], [-10, 0, 10, 'target']);
    const b = decisionMatrix(copy.stocks, { ...copy.settings, flatFeeExchanges: config.flatFeeExchanges }, 'Plan B', [3, 6, 12], [-10, 0, 10, 'target']);
    assert.deepEqual(a, b);
  });
});

describe('NF-05 performance', () => {
  test('50 stocks x 5 holds x 10 scenarios under 100 ms', () => {
    const stocks = Array.from({ length: 50 }, (_, i) => ({
      ...base, name: `S${i}`, dividends: [{ exDate: '2027-04-01', amount: 0.1 }, { exDate: '2027-10-01', amount: 0.1 }],
    }));
    const t0 = performance.now();
    decisionMatrix(stocks, S, 'P', [3, 6, 12, 24, 36], [-20, -15, -10, -5, 0, 5, 10, 15, 20, 25]);
    assert.ok(performance.now() - t0 < 100);
  });
});

describe("PSX (Pakistan, prices in PKR)", () => {
  const fx = S.pkrPerAed;
  const psx = { ...base, exchange: "PSX", bid: 99, ask: 100, open: null, dayLow: null, dayHigh: null, shares: 1000,
    dividends: [{ exDate: "2027-03-01", payDate: null, amount: 5 }] };

  test("profile uses PSX settings, no flat fee, and the PKR rate", () => {
    const p = exchangeProfile(psx, S);
    assert.equal(p.fx, fx);
    assert.equal(p.flat, 0);
    assert.equal(p.feePct, S.psxFeePerSidePct);
    assert.equal(fxRate(base, S), 1);
  });

  test("money results are converted to AED, with dividend tax and capital gains tax", () => {
    const r = calcStock(psx, S, 12, 10);
    const cost = 100000 / fx;
    const fee = S.psxFeePerSidePct / 100;
    const youPay = cost * (1 + fee);
    const soldFor = cost * 1.1;
    const sellFees = soldFor * fee;
    const cgt = (soldFor - sellFees - youPay) * S.psxCgtPct / 100;
    const div = (5000 / fx) * (1 - S.psxDividendTaxPct / 100);
    close(r.cost, cost);
    close(r.youPay, youPay);
    close(r.tax, cgt);
    close(r.dividends, div);
    close(r.result, soldFor - sellFees - cgt + div - youPay);
    assert.equal(r.price, 100);
  });

  test("no capital gains tax on a loss", () => {
    assert.equal(calcStock(psx, S, 12, -10).tax, 0);
  });

  test("amount in AED is converted to PKR before working out shares", () => {
    const st = { ...psx, shares: null, amountAed: 5000 };
    assert.equal(resolveShares(st, S), Math.floor((5000 * fx) / 100));
    assert.equal(calcStock(st, S, 3, 0).shares, Math.floor((5000 * fx) / 100));
  });

  test("UAE stocks are unchanged by PSX settings", () => {
    const a = calcStock(base, S, 12, 5);
    const b = calcStock(base, { ...S, pkrPerAed: 1, psxCgtPct: 50 }, 12, 5);
    close(a.result, b.result);
    assert.equal(a.tax, 0);
  });

  test("income target uses AED dividends after tax", () => {
    close(annualDividendPerShareAed(psx, S), (5 / fx) * (1 - S.psxDividendTaxPct / 100));
  });

  test("validation: PSX uses its own minimum order and needs a valid rate", () => {
    const small = { ...psx, shares: 10 };
    assert.equal(validateStock(small, S, rules).quantity, undefined);
    assert.match(validateStock(small, { ...S, psxMinOrderAed: 5000 }, rules).quantity, /below the minimum/);
    assert.match(validateStock(psx, { ...S, pkrPerAed: 0 }, rules).exchange, /PKR per AED/);
    assert.ok(validateSettings({ ...S, pkrPerAed: 0 }).some((m) => /PKR per AED/.test(m)));
    assert.ok(validateSettings({ ...S, psxCgtPct: 120 }).some((m) => /between 0 and 100/.test(m)));
    assert.deepEqual(validateSettings(S), []);
  });
});
