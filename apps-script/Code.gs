/**
 * Crypto Vault — Private Google Apps Script Backend
 * -------------------------------------------------
 * Paste this into your Private Google Sheet:
 *   Extensions -> Apps Script -> paste -> Save -> Deploy -> New deployment -> Web app
 *   - Execute as: Me
 *   - Who has access: Anyone (protected by APP_PIN below!)
 *
 * Your Google Sheet stays 100% PRIVATE. No real numbers or PIN ever live in GitHub.
 */

// 1) เปลี่ยนรหัส PIN 6 หลักของคุณตรงนี้ (แนะนำ 6 หลัก)
const DEFAULT_APP_PIN = '123456';

function getExpectedPin_() {
  const propPin = PropertiesService.getScriptProperties().getProperty('APP_PIN');
  return (propPin || DEFAULT_APP_PIN).trim();
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Health check only — NEVER returns portfolio data on GET
function doGet() {
  return jsonOut_({ ok: true, status: 'Crypto Vault API Ready (POST with PIN required)' });
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const providedPin = String(body.pin || '').trim();

    if (!providedPin || providedPin !== getExpectedPin_()) {
      return jsonOut_({ ok: false, error: 'INVALID_PIN' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const portfolio = readPortfolioTab_(ss);
    const closedTrades = readClosedTradesTab_(ss);
    const watchlist = readWatchlistTab_(ss);

    // Collect all symbols needed for live THB price lookup
    const neededSymbols = new Set();
    portfolio.holdings.forEach(function (h) {
      if (h.symbol) neededSymbols.add(String(h.symbol).toUpperCase().trim());
    });
    watchlist.forEach(function (w) {
      if (w.symbol) {
        const base = String(w.symbol).toUpperCase().split('/')[0].trim();
        if (base) neededSymbols.add(base);
      }
    });

    const prices = fetchLiveThbPrices_(neededSymbols);

    return jsonOut_({
      ok: true,
      updatedAt: new Date().toISOString(),
      summary: portfolio.summary,
      holdings: portfolio.holdings,
      closedTrades: closedTrades,
      watchlist: watchlist,
      prices: prices
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function toNumberOrNull_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const cleaned = String(v).replace(/[,฿%\s]/g, '');
  const n = Number(cleaned);
  return cleaned !== '' && isFinite(n) ? n : null;
}

function readPortfolioTab_(ss) {
  const sheet = ss.getSheetByName('Portfolio');
  if (!sheet) {
    return { summary: { initialCapital: 0, cashThb: 0 }, holdings: [] };
  }
  const rows = sheet.getDataRange().getValues();
  const summary = {
    initialCapital: toNumberOrNull_(rows[1] ? rows[1][1] : 0) || 0,
    cashThb: toNumberOrNull_(rows[1] ? rows[1][3] : 0) || 0,
    lastSheetUpdate: rows[0] && rows[0][10] ? String(rows[0][10]) : ''
  };

  // Row 5 (index 4) is header; holdings start at row 6 (index 5) until "รวม" or empty
  const holdings = [];
  for (let i = 5; i < rows.length; i++) {
    const r = rows[i];
    const sym = String(r[0] || '').trim();
    if (!sym || sym === 'รวม' || sym.toLowerCase() === 'total') continue;
    const qty = toNumberOrNull_(r[2]);
    if (qty === null || qty <= 0) continue;

    holdings.push({
      symbol: sym.toUpperCase(),
      name: String(r[1] || '').trim(),
      qty: qty,
      avgCost: toNumberOrNull_(r[3]) || 0,
      costThb: toNumberOrNull_(r[4]) || 0,
      limitSell: toNumberOrNull_(r[5]),
      expectedNetThb: toNumberOrNull_(r[6]),
      expectedPnlThb: toNumberOrNull_(r[7]),
      strategy: String(r[8] || '').trim(),
      stopLoss: String(r[9] || '').trim(),
      notes: String(r[10] || '').trim()
    });
  }

  return { summary: summary, holdings: holdings };
}

function readClosedTradesTab_(ss) {
  const sheet = ss.getSheetByName('Closed_Trades');
  if (!sheet) return [];
  const rows = sheet.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const sym = String(r[1] || '').trim();
    if (!sym || sym.indexOf('ยังไม่มี') !== -1) continue;
    out.push({
      date: r[0] instanceof Date ? Utilities.formatDate(r[0], 'Asia/Bangkok', 'yyyy-MM-dd') : String(r[0] || ''),
      symbol: sym.toUpperCase(),
      qty: toNumberOrNull_(r[2]) || 0,
      avgCost: toNumberOrNull_(r[3]) || 0,
      sellPrice: toNumberOrNull_(r[4]) || 0,
      costThb: toNumberOrNull_(r[5]) || 0,
      netReceivedThb: toNumberOrNull_(r[6]) || 0,
      pnlThb: toNumberOrNull_(r[7]) || 0,
      pnlPct: toNumberOrNull_(r[8]) || 0,
      notes: String(r[9] || '').trim()
    });
  }
  return out;
}

function readWatchlistTab_(ss) {
  const sheet = ss.getSheetByName('Daily_Watchlist');
  if (!sheet) return [];
  const rows = sheet.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const sym = String(r[1] || '').trim();
    if (!sym) continue;
    out.push({
      date: r[0] instanceof Date ? Utilities.formatDate(r[0], 'Asia/Bangkok', 'yyyy-MM-dd') : String(r[0] || ''),
      symbol: sym,
      pairType: String(r[2] || '').trim(),
      scanPrice: toNumberOrNull_(r[3]),
      entryZone: String(r[4] || '').trim(),
      stopLoss: r[5],
      targets: String(r[6] || '').trim(),
      rr: String(r[7] || '').trim(),
      rationale: String(r[8] || '').trim()
    });
  }
  return out;
}

function fetchLiveThbPrices_(neededSymbols) {
  const result = {};
  try {
    const resp = UrlFetchApp.fetch('https://api.bitkub.com/api/v3/market/ticker', {
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) return result;
    const arr = JSON.parse(resp.getContentText());
    if (!Array.isArray(arr)) return result;

    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (!item || !item.symbol) continue;
      // v3 format: "BTC_THB"
      const parts = String(item.symbol).toUpperCase().split('_');
      if (parts.length !== 2 || parts[1] !== 'THB') continue;
      const base = parts[0];
      if (neededSymbols.has(base)) {
        result[base] = {
          last: Number(item.last),
          pct24h: Number(item.percent_change),
          high24h: Number(item.high_24_hr),
          low24h: Number(item.low_24_hr)
        };
      }
    }
  } catch (err) {
    // Graceful fallback: return empty price map so sheet data still renders
  }
  return result;
}
