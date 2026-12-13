// Small "?" help buttons next to every input. Text is plain strings set with textContent (NF-07).
import { showTip, hideTip } from './charts.js';

export const HELP = {
  // Stock fields (quick add and full form share names)
  plan: 'A name that groups stocks together, e.g. "Plan A". Stocks with the same plan name are added up, and you switch between plans with the Plan buttons.',
  name: 'Company name as you want it shown, e.g. Emirates NBD (1-60 characters).',
  exchange: 'Where the stock trades. DFM trades add the flat DFM fee on both buy and sell; ADX and Nasdaq Dubai do not. PSX is the Pakistan Stock Exchange: enter its prices in PKR, and it uses the PSX fees and taxes in Settings.',
  ask: 'Lowest price a seller accepts right now. This is what you pay when you buy at market. Find it on your broker app\'s order screen. In PKR for PSX stocks.',
  bid: 'Highest price a buyer offers right now: roughly what you would get selling immediately. Must be no higher than the ask. In quick add, empty means "same as ask".',
  shares: 'Number of shares to buy. Fill in Shares or Amount, not both.',
  amountAed: 'How much AED to invest. Shares = amount / price, rounded down (for PSX the AED is converted to PKR first). Must be at least the minimum order.',
  buyDate: 'The day you plan to buy. A dividend only counts if its ex-date is after this day.',
  divAmount: 'Cash dividend per share for one payment, e.g. 0.25 (in PKR for PSX stocks). For several payments use "More fields…" or Edit.',
  divExDate: 'Ex-dividend date: you must own the shares before this date to get the dividend.',
  divPayDate: 'Date the dividend cash is paid. Shown on the timeline only; it does not change the result.',
  dividends: 'One row per expected payment. Add a row for each time the company pays (e.g. two rows for twice a year).',
  open: 'Today\'s opening price. Used for "Intraday move" in Order check.',
  limitPrice: 'Price of your limit order. If set, it is used as your buy price instead of the ask.',
  dayLow: 'Lowest price traded today. Used with Day high for "Day position". Enter both or neither.',
  dayHigh: 'Highest price traded today. Used with Day low for "Day position". Enter both or neither.',
  qty: 'Choose Shares (number of shares) or Amount (AED to invest), then type the number. Orders must reach the minimum order.',
  targetSellPrice: 'Price you hope to sell at. Adds a "Target" option to the Price change buttons.',
  weight: 'Share of the budget in Budget split. 2 gets twice as much as a stock with 1. Empty counts as 1.',
  // Settings
  holds: 'Holding periods to compare. Each one becomes a "Sell after" button and a row in the decision matrix.',
  scenariosPct: 'Price changes to compare, in %, separated by commas (e.g. -10, -5, 0, 5, 10). Each one becomes a column in the decision matrix.',
  feePerSidePct: 'Broker + exchange fee as % of trade value, including VAT. Charged on the buy and again on the sell.',
  dfmFlatFeeAed: 'Fixed AED amount added to every DFM trade, both buy and sell.',
  custodyPctYear: 'Yearly fee for holding shares, as % of cost, pro-rated by the months you hold.',
  minOrderAed: 'Smallest order allowed per stock. Smaller orders are rejected.',
  budgetAed: 'Total money you plan to invest. Used by Budget split.',
  monthlyIncomeTargetAed: 'Monthly dividend income you want. Income target shows how many shares of each stock would pay it.',
  dataDate: 'The date your prices were taken. Shown in the header and as a dashed "today" line on the timeline.',
  // Pakistan Stock Exchange settings
  psx: 'Settings used only for stocks on the PSX exchange. Prices are in PKR and every result is converted to AED with the rate below.',
  pkrPerAed: 'How many Pakistani rupees one dirham buys, e.g. 76.5. Used to convert PSX prices and dividends to AED. Update it yourself when the rate moves.',
  psxFeePerSidePct: 'Brokerage plus exchange, CDC and government charges on a PSX trade, as % of trade value. Charged on the buy and again on the sell.',
  psxCustodyPctYear: 'Yearly custody charge for PSX shares, as % of cost, pro-rated by months held. Use 0 if your broker charges none.',
  psxDividendTaxPct: 'Tax withheld from each PSX dividend, in %. Typically 15% for filers and higher for non-filers. Check current rules.',
  psxCgtPct: 'Capital gains tax on PSX shares, in %. Taken from the profit (after fees) when you sell at a gain; nothing on a loss.',
  psxMinOrderAed: 'Smallest PSX order allowed, in AED. Use 0 for no minimum.',
};

let counter = 0;

function makeButton(key, labelText) {
  const text = HELP[key];
  const id = `help-${key}-${++counter}`;
  const desc = document.createElement('span');
  desc.id = id;
  desc.className = 'visually-hidden';
  desc.textContent = text;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'help-btn';
  btn.textContent = '?';
  btn.setAttribute('aria-label', `Help: ${labelText}`);
  btn.setAttribute('aria-describedby', id);
  const lines = [labelText, text];
  const show = () => {
    const r = btn.getBoundingClientRect();
    showTip(lines, r.right, r.bottom);
  };
  let pinned = false;
  btn.addEventListener('pointerenter', show);
  btn.addEventListener('pointerleave', () => { if (!pinned) hideTip(); });
  btn.addEventListener('focus', show);
  btn.addEventListener('blur', () => { pinned = false; hideTip(); });
  btn.addEventListener('click', (e) => {
    // Inside a <label>, a click would otherwise focus the input.
    e.preventDefault();
    e.stopPropagation();
    pinned = !pinned;
    if (pinned) show(); else hideTip();
  });
  btn.addEventListener('keydown', (e) => { if (e.key === 'Escape') { pinned = false; hideTip(); } });
  return { btn, desc, id };
}

/** Add help buttons to labels wrapping a named control, and to [data-help] elements. */
export function attachHelp(root = document) {
  for (const label of root.querySelectorAll('label')) {
    if (label.dataset.helpDone) continue;
    const control = label.querySelector('input[name], select[name]');
    if (!control || control.type === 'radio' || control.type === 'checkbox' || control.type === 'file') continue;
    const key = control.name;
    if (!HELP[key]) continue;
    const textNode = [...label.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (!textNode) continue;
    const labelText = textNode.textContent.trim().replace(/\s*\*$/, '');
    const { btn, desc, id } = makeButton(key, labelText);
    const head = document.createElement('span');
    head.className = 'label-head';
    head.append(document.createTextNode(textNode.textContent.trim()), btn);
    label.replaceChild(head, textNode);
    label.append(desc);
    const prev = control.getAttribute('aria-describedby');
    control.setAttribute('aria-describedby', prev ? `${prev} ${id}` : id);
    label.dataset.helpDone = '1';
  }
  for (const el of root.querySelectorAll('[data-help]')) {
    if (el.dataset.helpDone) continue;
    const key = el.dataset.help;
    if (!HELP[key]) continue;
    const labelText = el.textContent.trim().replace(/\s*\*$/, '');
    const { btn, desc } = makeButton(key, labelText);
    el.append(' ', btn, desc);
    el.dataset.helpDone = '1';
  }
}
