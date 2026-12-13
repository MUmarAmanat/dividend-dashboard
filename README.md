# UAE Dividend Decision Dashboard

A static site for GitHub Pages. It shows whether buying a UAE stock (DFM / ADX / Nasdaq Dubai) ends in **profit or loss** for different holding periods and price changes, after fees and dividends.

Everything runs in your browser. The site has no backend, no login, no live prices, no analytics and no third-party scripts.

> Estimates only, based on user-entered prices and assumed fees. This isn't financial advice.

## Run locally

The page uses ES modules and `fetch`, so it must be served over HTTP. Opening `index.html` from disk won't work.

```bash
npm run serve          # http://localhost:8080  (uses npx http-server)
# or
python -m http.server 8080
```

## Tests

```bash
npm test               # Node's built-in test runner, no dependencies
```

`tests/calc.test.js` covers calculations CA-01 to CA-17, plus the AC-1 sample results, AC-4 (dividend window), AC-5 (validation), AC-6 (round trip) and the NF-05 timing budget.

## Files

| Path | What it is |
|---|---|
| `index.html` | Page markup |
| `css/style.css` | Styles: light/dark, responsive, print |
| `js/calc.js` | Pure calculation and validation functions (no DOM) |
| `js/app.js` | State, forms, upload/export, rendering |
| `js/charts.js` | SVG bar chart and dividend timeline |
| `js/help.js` | Help text for every input, shown by the "?" buttons |
| `js/shell.js` | Light/dark theme button and Dashboard / Guide tabs (plain script, runs before the app) |
| `config.json` | Fee defaults, exchanges, hold options, display rounding |
| `data/holdings.json` | Default data loaded on first visit |
| `tests/calc.test.js` | Unit tests |
| `.github/workflows/pages.yml` | Runs the tests, then deploys to Pages if they pass |

## Editing data

Use any of these:

1. **In the page.** Use the Holdings and Settings panels. Changes save to this browser's `localStorage`. **Reset to defaults** reloads `data/holdings.json`.
2. **Upload** a `holdings.json` (same shape as **Download holdings.json**) or a `holdings.csv`.
3. **Edit `data/holdings.json`** in the repo. This changes what first-time visitors see.

### `holdings.json` schema

```json
{
  "dataDate": "2026-12-13",
  "settings": {
    "holdsMonths": [3, 6, 12],
    "scenariosPct": [-10, -5, 0, 5, 10],
    "feePerSidePct": 0.16,
    "dfmFlatFeeAed": 10.5,
    "custodyPctYear": 0.105,
    "minOrderAed": 5000,
    "budgetAed": 40000,
    "monthlyIncomeTargetAed": null
  },
  "stocks": [
    {
      "plan": "Plan A", "name": "ADNOC Gas", "exchange": "ADX",
      "bid": 3.60, "ask": 3.61, "open": 3.58, "dayLow": 3.57, "dayHigh": 3.63,
      "limitPrice": null, "shares": 2770, "amountAed": null,
      "buyDate": "2026-12-15", "targetSellPrice": null, "weight": 1,
      "dividends": [{ "exDate": "2027-03-25", "payDate": "2027-04-14", "amount": 0.04725 }]
    }
  ]
}
```

- Give either `shares` or `amountAed`. Leave the other one `null`.
- `exchange` is one of `ADX`, `DFM`, `NASDAQ_DUBAI`, `PSX`. The flat per-trade fee applies to the exchanges listed in `config.json` under `flatFeeExchanges`, which defaults to DFM only.
- `PSX` (Pakistan Stock Exchange) stocks have their prices and dividends in **PKR**. `amountAed` is still in AED. Every result is converted to AED with the `pkrPerAed` setting.
- PSX stocks use their own settings instead of the UAE fee settings. These are `psxFeePerSidePct`, `psxCustodyPctYear`, `psxDividendTaxPct` (withheld from dividends), `psxCgtPct` (capital gains tax, charged only on a profitable sale, after fees) and `psxMinOrderAed`. UAE exchanges have no tax. The exchange rate stays fixed for the whole hold, so currency moves are not modelled.
- `weight` (optional, default 1) drives the budget split.
- `dataDate` (optional) appears in the header and assumptions. It also draws the "today" line on the timeline.
- Percent settings are plain percents: `0.16` means 0.16 %.

### `holdings.csv` format

There is one row per stock, with this header:

```
plan,name,exchange,bid,ask,open,dayLow,dayHigh,limitPrice,shares,amountAed,buyDate,targetSellPrice,weight,dividends
```

The `dividends` cell holds `exDate|payDate|amount`, with entries separated by `;`. Example: `2027-03-25|2027-04-14|0.04725;2027-09-23|2027-10-13|0.04725`. Leave optional cells empty. A CSV upload keeps the current settings.

## How results are calculated

| Step | Rule |
|---|---|
| Shares | quantity, or floor(amount / (limit price or ask)) |
| Cost | shares × (limit price or ask) |
| Buy fees | cost × fee % (+ DFM flat fee) |
| Sold for | cost × (1 + price change %), or shares × target sell price for the **Target** scenario |
| Sell fees | sold for × fee % (+ DFM flat fee) |
| Custody | cost × custody % × months / 12 |
| Dividends | Σ amount × shares for each ex-date with buy date < ex-date ≤ sell date |
| Result | (sold for − sell fees − custody + dividends) − (cost + buy fees) |

The **Target** price-change option appears when a stock in the selected plan has a target sell price. Stocks without a target sell price use 0 % in that column.

## Deploy to GitHub Pages

1. Push this repo to GitHub on `main`.
2. In the repo, open **Settings → Pages → Build and deployment** and set **Source = GitHub Actions**. The workflow runs `npm test` and deploys only if the tests pass.
   - Without Actions, set **Source = Deploy from a branch**, `main`, folder `/ (root)`. The site is plain static files, so this works too, but it skips the tests.
3. The site is served at `https://<username>.github.io/<repo>/`.

### Keep real holdings private

On a free GitHub plan, the repo and everything in `data/holdings.json` are **public**. Keep the committed file as sample data only. Enter your real holdings through the page or upload them as a file. They then live only in your browser's `localStorage`.

The sample data uses real company names, but the prices and dividends are illustrative. They are not market data.
