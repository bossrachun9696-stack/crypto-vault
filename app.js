/* Crypto Vault — Client App (Zero real data or PIN stored in public code) */
(() => {
  'use strict';

  const STORAGE_ENDPOINT_KEY = 'cv_endpoint_url_v1';
  const SESSION_PIN_KEY = 'cv_session_pin_v1';
  const MIN_PIN_LEN = 4;
  const MAX_PIN_LEN = 6;

  const COIN_COLORS = {
    BTC: '#F7931A',
    ETH: '#627EEA',
    CFG: '#2EC4E6',
    LIT: '#02C076',
    PYBOBO: '#F0B90B',
    CC: '#9B72FF',
    PEPE: '#4CAF50',
    SOL: '#14F195',
    XRP: '#3B82F6',
    THB: '#64748B'
  };

  // Purely fictional sample dataset for UI preview only (Demo Mode)
  const DEMO_PAYLOAD = {
    ok: true,
    updatedAt: new Date().toISOString(),
    summary: {
      initialCapital: 10000,
      cashThb: 1200,
      lastSheetUpdate: 'โหมดตัวอย่าง (Sample Data)'
    },
    holdings: [
      {
        symbol: 'BTC',
        name: 'Bitcoin',
        qty: 0.003,
        avgCost: 2000000,
        costThb: 6000,
        limitSell: null,
        expectedNetThb: null,
        expectedPnlThb: null,
        strategy: 'ถือยาว (Core Hold)',
        stopLoss: 'เฝ้าระวัง < 1,500,000',
        notes: 'ตัวอย่างข้อมูลสำหรับดูหน้าตาเว็บแอป (ไม่เชื่อมข้อมูลจริง)'
      },
      {
        symbol: 'ETH',
        name: 'Ethereum',
        qty: 0.035,
        avgCost: 52000,
        costThb: 1820,
        limitSell: 57500,
        expectedNetThb: 2007.47,
        expectedPnlThb: 187.47,
        strategy: 'ตั้ง Limit Sell ล็อกกำไร',
        stopLoss: '49,500',
        notes: 'ตัวอย่างการ์ดแสดงแถบ Stop-Loss ถึงเป้าขาย'
      },
      {
        symbol: 'SOL',
        name: 'Solana',
        qty: 0.45,
        avgCost: 2180,
        costThb: 981,
        limitSell: 2400,
        expectedNetThb: 1077.3,
        expectedPnlThb: 96.3,
        strategy: 'เก็งรอบสั้น (Swing)',
        stopLoss: '1,980',
        notes: 'ด่วน! ตัวอย่างป้ายแจ้งเตือนความเสี่ยง/อีเวนต์สำคัญ'
      }
    ],
    closedTrades: [
      {
        date: '2026-12-20',
        symbol: 'ETH',
        qty: 0.02,
        avgCost: 50000,
        sellPrice: 54500,
        costThb: 1000,
        netReceivedThb: 1087.28,
        pnlThb: 87.28,
        pnlPct: 8.73,
        notes: 'ตัวอย่างรายการปิดทำกำไรแล้ว'
      }
    ],
    watchlist: [
      {
        date: '2026-12-26',
        symbol: 'ETH/THB',
        pairType: 'Native (0.04%)',
        scanPrice: 54000,
        entryZone: '52,200 - 53,000',
        stopLoss: 49300,
        targets: '57,080 / 60,000',
        rr: '1:2.5',
        rationale: 'ตัวอย่างสัญญาณ: Higher Low ชัดเจน ยืนเหนือ EMA20 และทะลุ 4H EMA200 พร้อม Volume ขยายตัว'
      },
      {
        date: '2026-12-26',
        symbol: 'SOL/THB',
        pairType: 'Native (0.08%)',
        scanPrice: 2080,
        entryZone: '2,000 - 2,090',
        stopLoss: 1920,
        targets: '2,320 / 2,500',
        rr: '1:2.4',
        rationale: 'ตัวอย่างสัญญาณ: ราคากำลังย่อทดสอบโซนเข้าซื้อ RSI 54 ไม่ Overbought'
      }
    ],
    prices: {
      BTC: { last: 1720000, pct24h: 1.45 },
      ETH: { last: 54200, pct24h: 2.1 },
      SOL: { last: 2065, pct24h: -0.8 }
    }
  };

  // ==================== STATE ====================
  const state = {
    pinBuffer: '',
    activePin: '',
    isDemo: false,
    filter: 'all',
    data: null,
    isLoading: false,
    ws: null,
    wsConnected: false,
    wsReconnectTimer: null,
    wsBackoffMs: 1500,
    pollTimer: null,
    renderTimer: null,
    priceFlash: {} // { BTC: 'up' | 'down' }
  };

  // ==================== DOM HELPERS ====================
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatThb(num, decimals = 2) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return '—';
    const n = Number(num);
    const neg = n < 0 ? '-' : '';
    return neg + '฿' + Math.abs(n).toLocaleString('th-TH', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function formatSignedThb(num, decimals = 2) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return '—';
    const n = Number(num);
    const sign = n > 0 ? '+' : n < 0 ? '-' : '';
    return sign + '฿' + Math.abs(n).toLocaleString('th-TH', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function formatSmartPrice(num) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return '—';
    const n = Number(num);
    if (n === 0) return '฿0';
    const abs = Math.abs(n);
    let maxDec = 2;
    if (abs < 0.001) maxDec = 8;
    else if (abs < 0.1) maxDec = 7;
    else if (abs < 10) maxDec = 4;
    else if (abs < 1000) maxDec = 3;
    return '฿' + n.toLocaleString('th-TH', {
      minimumFractionDigits: abs >= 100 ? 2 : 0,
      maximumFractionDigits: maxDec
    });
  }

  function formatQty(num) {
    const n = Number(num);
    if (!Number.isFinite(n)) return '0';
    if (Math.abs(n) >= 100) return n.toLocaleString('th-TH', { maximumFractionDigits: 2 });
    if (Math.abs(n) >= 1) return n.toLocaleString('th-TH', { maximumFractionDigits: 4 });
    return n.toLocaleString('th-TH', { maximumFractionDigits: 8 });
  }

  function parseFirstNumber(text) {
    if (typeof text === 'number') return Number.isFinite(text) ? text : null;
    if (!text) return null;
    const cleaned = String(text).replace(/,/g, '');
    const m = cleaned.match(/-?\d+(\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }

  function parseRange(text) {
    if (!text) return null;
    const cleaned = String(text).replace(/,/g, '');
    const matches = cleaned.match(/\d+(\.\d+)?/g);
    if (!matches || matches.length < 2) return null;
    const a = parseFloat(matches[0]);
    const b = parseFloat(matches[1]);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }

  function coinColor(sym) {
    const key = String(sym || '').toUpperCase().split('/')[0];
    if (COIN_COLORS[key]) return COIN_COLORS[key];
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = key.charCodeAt(i) + ((hash << 5) - hash);
    const palette = ['#02C076', '#2EC4E6', '#9B72FF', '#F7931A', '#EC4899', '#38BDF8'];
    return palette[Math.abs(hash) % palette.length];
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function getEndpointUrl() {
    return (localStorage.getItem(STORAGE_ENDPOINT_KEY) || '').trim();
  }

  // ==================== LOCK SCREEN LOGIC ====================
  function updateEndpointBadge() {
    const url = getEndpointUrl();
    const badge = $('endpoint-badge');
    const text = $('endpoint-badge-text');
    if (url) {
      badge.classList.add('connected');
      text.textContent = 'เชื่อมต่อ Google Sheets พร้อมแล้ว';
    } else {
      badge.classList.remove('connected');
      text.textContent = 'ยังไม่ได้เชื่อมต่อ Google Sheets';
    }
  }

  function renderPinDots() {
    const dots = $('pin-dots').querySelectorAll('.pin-dot');
    dots.forEach((dot, idx) => {
      dot.classList.toggle('filled', idx < state.pinBuffer.length);
    });
  }

  function triggerPinError(msg) {
    $('lock-error').textContent = msg;
    const dotsEl = $('pin-dots');
    dotsEl.classList.remove('shake');
    void dotsEl.offsetWidth;
    dotsEl.classList.add('shake');
    state.pinBuffer = '';
    renderPinDots();
  }

  function appendPinDigit(digit) {
    if (state.isLoading) return;
    $('lock-error').textContent = '';
    if (state.pinBuffer.length >= MAX_PIN_LEN) return;
    state.pinBuffer += digit;
    renderPinDots();
    if (state.pinBuffer.length === MAX_PIN_LEN) {
      attemptUnlock();
    }
  }

  function backspacePin() {
    if (state.isLoading) return;
    state.pinBuffer = state.pinBuffer.slice(0, -1);
    renderPinDots();
  }

  async function fetchLiveVault(pin) {
    const url = getEndpointUrl();
    if (!url) {
      throw new Error('NO_ENDPOINT');
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ pin, action: 'sync' })
    });
    if (!res.ok) {
      throw new Error('HTTP_' + res.status);
    }
    const json = await res.json();
    if (!json || !json.ok) {
      throw new Error(json?.error || 'INVALID_PIN');
    }
    return json;
  }

  async function attemptUnlock(explicitPin) {
    const pin = explicitPin ?? state.pinBuffer;
    const url = getEndpointUrl();
    if (!url) {
      openModal('modal-setup');
      $('lock-error').textContent = 'กรุณาวางลิงก์ Apps Script ก่อนปลดล็อก';
      return;
    }
    if (pin.length < MIN_PIN_LEN) {
      triggerPinError(`กรุณากรอกรหัส PIN อย่างน้อย ${MIN_PIN_LEN} หลัก`);
      return;
    }

    state.isLoading = true;
    const btn = $('btn-unlock-submit');
    btn.disabled = true;
    btn.textContent = 'กำลังตรวจสอบรหัส...';
    $('lock-error').textContent = '';

    try {
      const payload = await fetchLiveVault(pin);
      state.activePin = pin;
      state.isDemo = false;
      state.data = payload;
      if ($('remember-session').checked) {
        sessionStorage.setItem(SESSION_PIN_KEY, pin);
      } else {
        sessionStorage.removeItem(SESSION_PIN_KEY);
      }
      enterApp();
      showToast('ปลดล็อกและซิงก์ข้อมูลล่าสุดแล้ว');
    } catch (err) {
      sessionStorage.removeItem(SESSION_PIN_KEY);
      if (err.message === 'INVALID_PIN') {
        triggerPinError('รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่');
      } else {
        triggerPinError('เชื่อมต่อไม่สำเร็จ ตรวจสอบลิงก์ Apps Script หรืออินเทอร์เน็ต');
      }
    } finally {
      state.isLoading = false;
      btn.disabled = false;
      btn.textContent = 'ปลดล็อก';
    }
  }

  function enterDemoMode() {
    state.isDemo = true;
    state.activePin = '';
    state.data = structuredClone(DEMO_PAYLOAD);
    enterApp();
    showToast('เปิดโหมดตัวอย่างแล้ว');
  }

  function updateLiveStatusUI() {
    const statusEl = $('live-status');
    const statusText = $('live-status-text');
    statusEl.classList.remove('demo', 'realtime');
    if (state.isDemo) {
      statusEl.classList.add('demo');
      statusText.textContent = 'Demo Mode';
    } else if (state.wsConnected) {
      statusEl.classList.add('realtime');
      statusText.textContent = 'เรียลไทม์ (Live)';
    } else {
      statusText.textContent = 'ซิงก์อัตโนมัติ';
    }
  }

  function collectWatchedSymbols() {
    const set = new Set();
    if (!state.data) return [];
    (state.data.holdings || []).forEach((h) => {
      if (h.symbol) set.add(String(h.symbol).toUpperCase().trim());
    });
    (state.data.watchlist || []).forEach((w) => {
      if (w.symbol) {
        const base = String(w.symbol).toUpperCase().split('/')[0].trim();
        if (base) set.add(base);
      }
    });
    return Array.from(set).filter((s) => /^[A-Z0-9]+$/.test(s));
  }

  function scheduleLiveRender() {
    if (state.renderTimer) return;
    state.renderTimer = setTimeout(() => {
      state.renderTimer = null;
      if (state.data && !$('app-shell').classList.contains('hidden')) {
        renderAll();
      }
      // Clear flash flags after paint cycle
      setTimeout(() => { state.priceFlash = {}; }, 650);
    }, 600);
  }

  function stopRealtimeEngine() {
    clearTimeout(state.wsReconnectTimer);
    state.wsReconnectTimer = null;
    clearInterval(state.pollTimer);
    state.pollTimer = null;
    clearTimeout(state.renderTimer);
    state.renderTimer = null;
    state.wsConnected = false;
    if (state.ws) {
      try {
        state.ws.onopen = null;
        state.ws.onmessage = null;
        state.ws.onerror = null;
        state.ws.onclose = null;
        state.ws.close();
      } catch (_) {}
      state.ws = null;
    }
  }

  function startFallbackPolling() {
    if (state.pollTimer || state.isDemo) return;
    state.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && !state.wsConnected && state.activePin && !state.isLoading) {
        refreshData(true);
      }
    }, 15000);
  }

  function connectRealtimeWebSocket() {
    if (state.isDemo || !state.data) return;
    const symbols = collectWatchedSymbols();
    if (symbols.length === 0) return;

    stopRealtimeEngine();
    const streams = symbols.map((s) => `market.ticker.thb_${s.toLowerCase()}`);
    const wsUrl = `wss://api.bitkub.com/websocket-api/${streams.join(',')}`;

    try {
      const ws = new WebSocket(wsUrl);
      state.ws = ws;

      ws.onopen = () => {
        state.wsConnected = true;
        state.wsBackoffMs = 1500;
        clearInterval(state.pollTimer);
        state.pollTimer = null;
        updateLiveStatusUI();
      };

      ws.onmessage = (evt) => {
        if (!state.data || typeof evt.data !== 'string') return;
        const lines = evt.data.split('\n');
        let changed = false;
        if (!state.data.prices) state.data.prices = {};

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const msg = JSON.parse(trimmed);
            if (!msg || !msg.stream) continue;
            const m = String(msg.stream).toLowerCase().match(/^market\.ticker\.thb_([a-z0-9]+)$/);
            if (!m) continue;
            const sym = m[1].toUpperCase();
            const newLast = Number(msg.last);
            if (!Number.isFinite(newLast) || newLast <= 0) continue;

            const prev = state.data.prices[sym];
            const prevLast = prev ? Number(prev.last) : null;
            if (prevLast !== null && newLast !== prevLast) {
              state.priceFlash[sym] = newLast > prevLast ? 'up' : 'down';
            }

            const pct = msg.percentChange !== undefined ? Number(msg.percentChange) : (prev ? prev.pct24h : null);
            state.data.prices[sym] = {
              last: newLast,
              pct24h: Number.isFinite(pct) ? pct : null,
              high24h: Number(msg.high24hr) || (prev ? prev.high24h : null),
              low24h: Number(msg.low24hr) || (prev ? prev.low24h : null)
            };
            state.data.updatedAt = new Date().toISOString();
            changed = true;
          } catch (_) {
            // ignore non-JSON frames
          }
        }

        if (changed) scheduleLiveRender();
      };

      ws.onerror = () => {
        // onclose handles fallback and reconnect
      };

      ws.onclose = () => {
        if (state.ws !== ws) return;
        state.ws = null;
        state.wsConnected = false;
        updateLiveStatusUI();
        startFallbackPolling();

        if (!state.isDemo && state.activePin && !$('app-shell').classList.contains('hidden')) {
          const delay = state.wsBackoffMs;
          state.wsBackoffMs = Math.min(state.wsBackoffMs * 1.6, 20000);
          state.wsReconnectTimer = setTimeout(connectRealtimeWebSocket, delay);
        }
      };
    } catch (_) {
      state.wsConnected = false;
      updateLiveStatusUI();
      startFallbackPolling();
    }
  }

  function enterApp() {
    $('lock-screen').classList.add('hidden');
    $('app-shell').classList.remove('hidden');
    $('demo-banner').classList.toggle('hidden', !state.isDemo);
    updateLiveStatusUI();
    renderAll();
    if (!state.isDemo) {
      connectRealtimeWebSocket();
    }
  }

  function lockApp() {
    stopRealtimeEngine();
    state.activePin = '';
    state.pinBuffer = '';
    state.isDemo = false;
    state.data = null;
    state.priceFlash = {};
    sessionStorage.removeItem(SESSION_PIN_KEY);
    renderPinDots();
    $('lock-error').textContent = '';
    $('app-shell').classList.add('hidden');
    $('lock-screen').classList.remove('hidden');
    updateEndpointBadge();
  }

  async function refreshData(silent = false) {
    if (state.isLoading) return;
    const btn = $('btn-refresh');
    if (!silent) btn.classList.add('spinning');

    if (state.isDemo) {
      setTimeout(() => {
        btn.classList.remove('spinning');
        if (!silent) showToast('โหมดตัวอย่าง (เชื่อมต่อชีตเพื่อรับราคาสดจริง)');
      }, 450);
      return;
    }

    state.isLoading = true;
    try {
      const payload = await fetchLiveVault(state.activePin);
      state.data = payload;
      renderAll();
      if (!state.wsConnected) connectRealtimeWebSocket();
      if (!silent) showToast('อัปเดตข้อมูลล่าสุดจากชีตเรียบร้อย');
    } catch (err) {
      if (err.message === 'INVALID_PIN') {
        lockApp();
        triggerPinError('รหัส PIN ถูกเปลี่ยน กรุณากรอกใหม่');
      } else if (!silent) {
        showToast('รีเฟรชไม่สำเร็จ ลองใหม่อีกครั้ง');
      }
    } finally {
      state.isLoading = false;
      btn.classList.remove('spinning');
    }
  }

  // ==================== RENDERING ====================
  function enrichHoldings() {
    const d = state.data;
    const prices = d.prices || {};
    return (d.holdings || []).map((h) => {
      const sym = String(h.symbol || '').toUpperCase().trim();
      const ticker = prices[sym] || null;
      const livePrice = ticker && Number.isFinite(Number(ticker.last)) ? Number(ticker.last) : null;
      const pct24h = ticker && Number.isFinite(Number(ticker.pct24h)) ? Number(ticker.pct24h) : null;
      const qty = Number(h.qty) || 0;
      const avgCost = Number(h.avgCost) || 0;
      const costThb = Number(h.costThb) || qty * avgCost;
      const currentValue = livePrice !== null ? qty * livePrice : costThb;
      const pnlThb = livePrice !== null ? currentValue - costThb : 0;
      const pnlPct = costThb > 0 && livePrice !== null ? (pnlThb / costThb) * 100 : 0;
      return {
        ...h,
        symbol: sym,
        qty,
        avgCost,
        costThb,
        livePrice,
        pct24h,
        currentValue,
        pnlThb,
        pnlPct,
        slNum: parseFirstNumber(h.stopLoss),
        limitSellNum: parseFirstNumber(h.limitSell)
      };
    });
  }

  function renderAll() {
    if (!state.data) return;
    const holdings = enrichHoldings();
    renderOverview(holdings);
    renderHoldings(holdings);
    renderWatchlist();
    renderClosedTrades();
  }

  function renderOverview(holdings) {
    const summary = state.data.summary || {};
    const initialCapital = Number(summary.initialCapital) || holdings.reduce((s, h) => s + h.costThb, 0);
    const cashThb = Number(summary.cashThb) || 0;
    const holdingsValue = holdings.reduce((s, h) => s + h.currentValue, 0);
    const totalValue = holdingsValue + cashThb;
    const netPnl = totalValue - initialCapital;
    const netPnlPct = initialCapital > 0 ? (netPnl / initialCapital) * 100 : 0;

    const openOrdersTotal = holdings.reduce((s, h) => s + (Number(h.expectedNetThb) || 0), 0);
    const validClosed = (state.data.closedTrades || []).filter((t) => t.symbol && !String(t.symbol).includes('ยังไม่มี'));
    const realizedPnl = validClosed.reduce((s, t) => s + (Number(t.pnlThb) || 0), 0);

    $('hero-total-value').textContent = formatThb(totalValue, 2);
    $('hero-initial-cap').textContent = formatThb(initialCapital, 2);
    $('hero-cash').textContent = formatThb(cashThb, 2);
    $('hero-open-orders').textContent = formatThb(openOrdersTotal, 2);

    const realEl = $('hero-realized');
    realEl.textContent = formatSignedThb(realizedPnl, 2);
    realEl.className = 'sub-val tabular ' + (realizedPnl > 0 ? 'text-up' : realizedPnl < 0 ? 'text-down' : '');

    const pill = $('hero-pnl-pill');
    const sign = netPnl > 0 ? '+' : '';
    pill.textContent = `${formatSignedThb(netPnl, 2)} (${sign}${netPnlPct.toFixed(2)}%)`;
    pill.className = 'pnl-pill tabular ' + (netPnl > 0.01 ? 'up' : netPnl < -0.01 ? 'down' : 'neutral');

    const timeStr = state.data.updatedAt
      ? new Date(state.data.updatedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : '—';
    $('hero-updated').textContent = `อัปเดต ${timeStr}`;
    $('holding-count-badge').textContent = `${holdings.length} เหรียญ`;

    // Urgent Alerts extracted from notes / stopLoss
    const alerts = [];
    holdings.forEach((h) => {
      const note = String(h.notes || '');
      if (/ด่วน|unlock|🚨|ระวัง/i.test(note)) {
        const isCritical = /ด่วน|🚨/i.test(note);
        alerts.push({ symbol: h.symbol, text: note, critical: isCritical });
      }
      if (h.livePrice !== null && h.slNum !== null && h.livePrice <= h.slNum * 1.03 && !/ห้าม|ไม่ตั้ง/i.test(String(h.stopLoss))) {
        alerts.push({
          symbol: h.symbol,
          text: `ราคาปัจจุบัน (${formatSmartPrice(h.livePrice)}) ใกล้จุด Stop-Loss (${formatSmartPrice(h.slNum)})`,
          critical: true
        });
      }
    });

    const alertSec = $('alerts-section');
    const alertList = $('alerts-list');
    if (alerts.length > 0) {
      alertSec.classList.remove('hidden');
      alertList.innerHTML = alerts.map((a) => `
        <div class="alert-pill ${a.critical ? '' : 'warn'}">
          <span>${a.critical ? '🚨' : '⚠️'}</span>
          <div><span class="alert-sym">${escapeHtml(a.symbol)}:</span> ${escapeHtml(a.text)}</div>
        </div>
      `).join('');
    } else {
      alertSec.classList.add('hidden');
    }

    // Allocation Donut Chart
    const slices = holdings.map((h) => ({
      label: h.symbol,
      value: h.currentValue,
      color: coinColor(h.symbol)
    }));
    if (cashThb > 0) {
      slices.push({ label: 'THB', value: cashThb, color: COIN_COLORS.THB });
    }
    renderDonut(slices, totalValue);

    // Overview Mini List
    $('overview-mini-list').innerHTML = holdings.map((h) => {
      const cls = h.pnlThb >= 0 ? 'text-up' : 'text-down';
      const s = h.pnlThb >= 0 ? '+' : '';
      return `
        <div class="mini-item" data-jump-tab="holdings">
          <div class="mini-left">
            <div class="coin-avatar" style="background:${coinColor(h.symbol)}">${escapeHtml(h.symbol.slice(0, 4))}</div>
            <div>
              <div class="mini-sym">${escapeHtml(h.symbol)}</div>
              <div class="mini-sub tabular">${formatQty(h.qty)} • ${h.livePrice !== null ? formatSmartPrice(h.livePrice) : 'รอราคา'}</div>
            </div>
          </div>
          <div class="mini-right">
            <div class="mini-val tabular">${formatThb(h.currentValue, 2)}</div>
            <div class="mini-sub tabular ${cls}">${s}${h.pnlPct.toFixed(2)}%</div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderDonut(slices, total) {
    const wrap = $('donut-chart-wrap');
    const legend = $('donut-legend');
    if (!total || total <= 0 || slices.length === 0) {
      wrap.innerHTML = '';
      legend.innerHTML = '<div class="text-muted">ยังไม่มีข้อมูลพอร์ต</div>';
      return;
    }

    const r = 56;
    const cx = 75;
    const cy = 75;
    const circ = 2 * Math.PI * r;
    let offset = 0;

    const paths = slices.map((s) => {
      const pct = s.value / total;
      const dash = pct * circ;
      const gap = slices.length > 1 ? 2.5 : 0;
      const seg = `
        <circle
          cx="${cx}" cy="${cy}" r="${r}"
          fill="none"
          stroke="${s.color}"
          stroke-width="18"
          stroke-dasharray="${Math.max(dash - gap, 0)} ${circ}"
          stroke-dashoffset="${-offset}"
          transform="rotate(-90 ${cx} ${cy})"
        />`;
      offset += dash;
      return seg;
    }).join('');

    wrap.innerHTML = `
      <svg viewBox="0 0 150 150" width="150" height="150" aria-label="กราฟสัดส่วนพอร์ต">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="18" />
        ${paths}
        <text x="75" y="71" text-anchor="middle" fill="#8E9BAE" font-size="10" font-weight="600">มูลค่ารวม</text>
        <text x="75" y="88" text-anchor="middle" fill="#F2F6FA" font-size="13" font-weight="800">${escapeHtml(formatThb(total, 0))}</text>
      </svg>
    `;

    legend.innerHTML = slices.map((s) => {
      const pct = ((s.value / total) * 100).toFixed(1);
      return `
        <div class="legend-row">
          <div class="legend-left">
            <span class="legend-dot" style="background:${s.color}"></span>
            <span>${escapeHtml(s.label)}</span>
          </div>
          <div class="tabular">
            <span class="legend-pct">${pct}%</span>
            <span class="text-muted"> (${formatThb(s.value, 0)})</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderHoldings(holdings) {
    let list = holdings;
    if (state.filter === 'profit') list = holdings.filter((h) => h.pnlThb > 0);
    else if (state.filter === 'loss') list = holdings.filter((h) => h.pnlThb < 0);
    else if (state.filter === 'orders') list = holdings.filter((h) => h.limitSellNum !== null);

    const container = $('holdings-list');
    if (list.length === 0) {
      container.innerHTML = '<div class="empty-state">ไม่พบเหรียญในหมวดหมู่นี้</div>';
      return;
    }

    container.innerHTML = list.map((h) => {
      const pnlCls = h.pnlThb >= 0 ? 'text-up' : 'text-down';
      const sign = h.pnlThb >= 0 ? '+' : '';
      const pct24Str = h.pct24h !== null
        ? `<span class="tag ${h.pct24h >= 0 ? 'emerald' : 'red'} tabular">24h ${h.pct24h >= 0 ? '+' : ''}${h.pct24h.toFixed(2)}%</span>`
        : '';

      // Visual Progress Bar if we have livePrice + (SL or LimitSell)
      let rangeHtml = '';
      if (h.livePrice !== null && (h.slNum !== null || h.limitSellNum !== null)) {
        const low = h.slNum !== null ? h.slNum : Math.min(h.avgCost, h.livePrice) * 0.9;
        const high = h.limitSellNum !== null ? h.limitSellNum : Math.max(h.avgCost, h.livePrice) * 1.15;
        if (high > low) {
          const pctPos = Math.max(2, Math.min(98, ((h.livePrice - low) / (high - low)) * 100));
          const leftLabel = h.slNum !== null ? `SL ${formatSmartPrice(h.slNum)}` : `ฐาน ${formatSmartPrice(low)}`;
          const rightLabel = h.limitSellNum !== null ? `Limit Sell ${formatSmartPrice(h.limitSellNum)}` : `เป้า ${formatSmartPrice(high)}`;
          rangeHtml = `
            <div class="range-box">
              <div class="range-labels tabular">
                <span>${escapeHtml(leftLabel)}</span>
                <span>ปัจจุบัน ${formatSmartPrice(h.livePrice)}</span>
                <span>${escapeHtml(rightLabel)}</span>
              </div>
              <div class="range-track">
                <div class="range-fill" style="width:${pctPos}%"></div>
                <div class="range-marker" style="left:${pctPos}%"></div>
              </div>
            </div>
          `;
        }
      }

      const orderTag = h.limitSellNum !== null
        ? `<span class="tag emerald tabular">ตั้งขาย ${formatSmartPrice(h.limitSellNum)}${h.expectedPnlThb ? ` (${formatSignedThb(h.expectedPnlThb, 2)})` : ''}</span>`
        : '';

      const stratTag = h.strategy ? `<span class="tag">${escapeHtml(h.strategy)}</span>` : '';
      const slTag = h.stopLoss ? `<span class="tag ${/ไม่ตั้ง|ห้าม/.test(String(h.stopLoss)) ? 'amber' : 'red'}">SL: ${escapeHtml(h.stopLoss)}</span>` : '';
      const tvUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(h.symbol + 'USDT')}`;

      return `
        <article class="coin-card">
          <div class="coin-card-top">
            <div class="coin-title-wrap">
              <div class="coin-avatar" style="background:${coinColor(h.symbol)}">${escapeHtml(h.symbol.slice(0, 4))}</div>
              <div>
                <div class="coin-sym">${escapeHtml(h.symbol)}</div>
                <div class="coin-name">${escapeHtml(h.name || '')} • ${formatQty(h.qty)}</div>
              </div>
            </div>
            <div class="coin-price-col">
              <div class="coin-live-price tabular ${state.priceFlash[h.symbol] ? 'flash-' + state.priceFlash[h.symbol] : ''}">${h.livePrice !== null ? formatSmartPrice(h.livePrice) : '—'}</div>
              <div class="coin-pnl tabular ${pnlCls}">${formatSignedThb(h.pnlThb, 2)} (${h.pnlPct > 0 ? '+' : ''}${h.pnlPct.toFixed(2)}%)</div>
            </div>
          </div>

          <div class="metrics-row-3">
            <div class="metric-cell">
              <span class="metric-label">ต้นทุนเฉลี่ยจริง</span>
              <span class="metric-val tabular">${formatSmartPrice(h.avgCost)}</span>
            </div>
            <div class="metric-cell">
              <span class="metric-label">เงินต้นจริง</span>
              <span class="metric-val tabular">${formatThb(h.costThb, 2)}</span>
            </div>
            <div class="metric-cell">
              <span class="metric-label">มูลค่าปัจจุบัน</span>
              <span class="metric-val tabular">${formatThb(h.currentValue, 2)}</span>
            </div>
          </div>

          ${rangeHtml}

          <div class="badges-row">
            ${pct24Str}
            ${stratTag}
            ${orderTag}
            ${slTag}
          </div>

          ${h.notes ? `<div class="note-box">${escapeHtml(h.notes)}</div>` : ''}

          <div class="card-footer-row">
            <span class="text-muted">ดูกราฟเทคนิคสากล (USDT)</span>
            <a class="chart-link" href="${tvUrl}" target="_blank" rel="noopener noreferrer">เปิดกราฟ ↗</a>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderWatchlist() {
    const list = state.data.watchlist || [];
    const prices = state.data.prices || {};
    const container = $('watchlist-list');

    if (list.length === 0) {
      $('watchlist-date-badge').textContent = '—';
      container.innerHTML = '<div class="empty-state">ยังไม่มีรายการเหรียญน่าจับตาในชีต</div>';
      return;
    }

    $('watchlist-date-badge').textContent = list[0].date || 'วันนี้';

    container.innerHTML = list.map((w) => {
      const baseSym = String(w.symbol || '').toUpperCase().split('/')[0].trim();
      const ticker = prices[baseSym] || null;
      const livePrice = ticker && Number.isFinite(Number(ticker.last)) ? Number(ticker.last) : parseFirstNumber(w.scanPrice);
      const pct24h = ticker && Number.isFinite(Number(ticker.pct24h)) ? Number(ticker.pct24h) : null;

      // Auto-check Entry Zone
      let statusTag = '';
      const entryRange = parseRange(w.entryZone);
      const slNum = parseFirstNumber(w.stopLoss);
      if (livePrice !== null && entryRange) {
        if (slNum !== null && livePrice <= slNum) {
          statusTag = '<span class="tag red">⚠️ หลุดจุด Stop-Loss</span>';
        } else if (livePrice >= entryRange.min && livePrice <= entryRange.max) {
          statusTag = '<span class="tag emerald">🎯 อยู่ในโซนเข้าซื้อแล้ว!</span>';
        } else if (livePrice > entryRange.max) {
          const pctAbove = (((livePrice - entryRange.max) / entryRange.max) * 100).toFixed(1);
          statusTag = `<span class="tag amber">รอย่อเข้าโซน (+${pctAbove}%)</span>`;
        } else {
          statusTag = '<span class="tag purple">ต่ำกว่าโซนเข้าเล็กน้อย</span>';
        }
      }

      const isNative = /native/i.test(String(w.pairType || ''));
      const tvUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(baseSym + 'USDT')}`;

      return `
        <article class="coin-card">
          <div class="coin-card-top">
            <div class="coin-title-wrap">
              <div class="coin-avatar" style="background:${coinColor(baseSym)}">${escapeHtml(baseSym.slice(0, 4))}</div>
              <div>
                <div class="coin-sym">${escapeHtml(w.symbol)}</div>
                <div class="coin-name">${escapeHtml(w.date || '')}</div>
              </div>
            </div>
            <div class="coin-price-col">
              <div class="coin-live-price tabular ${state.priceFlash[baseSym] ? 'flash-' + state.priceFlash[baseSym] : ''}">${livePrice !== null ? formatSmartPrice(livePrice) : '—'}</div>
              ${pct24h !== null ? `<div class="coin-pnl tabular ${pct24h >= 0 ? 'text-up' : 'text-down'}">${pct24h >= 0 ? '+' : ''}${pct24h.toFixed(2)}%</div>` : ''}
            </div>
          </div>

          <div class="badges-row">
            <span class="tag ${isNative ? 'emerald' : 'amber'}">${escapeHtml(w.pairType || 'Market')}</span>
            ${statusTag}
          </div>

          <div class="wl-grid">
            <div class="wl-cell">
              <span class="metric-label">โซนเข้าซื้อ (Entry)</span>
              <span class="metric-val tabular text-up">${escapeHtml(w.entryZone || '—')}</span>
            </div>
            <div class="wl-cell">
              <span class="metric-label">Stop-Loss</span>
              <span class="metric-val tabular text-down">${escapeHtml(String(w.stopLoss ?? '—'))}</span>
            </div>
            <div class="wl-cell">
              <span class="metric-label">เป้า TP1 / TP2</span>
              <span class="metric-val tabular">${escapeHtml(w.targets || '—')}</span>
            </div>
            <div class="wl-cell">
              <span class="metric-label">Risk : Reward</span>
              <span class="metric-val tabular">${escapeHtml(w.rr || '—')}</span>
            </div>
          </div>

          ${w.rationale ? `<div class="note-box">${escapeHtml(w.rationale)}</div>` : ''}

          <div class="card-footer-row">
            <span class="text-muted">ห้ามไล่ราคา รอเข้าตามโซนเสมอ</span>
            <a class="chart-link" href="${tvUrl}" target="_blank" rel="noopener noreferrer">ดูกราฟ ↗</a>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderClosedTrades() {
    const raw = state.data.closedTrades || [];
    const trades = raw.filter((t) => t.symbol && !String(t.symbol).includes('ยังไม่มี'));

    const totalPnl = trades.reduce((s, t) => s + (Number(t.pnlThb) || 0), 0);
    const wins = trades.filter((t) => (Number(t.pnlThb) || 0) > 0).length;

    const pnlEl = $('hist-total-pnl');
    pnlEl.textContent = formatSignedThb(totalPnl, 2);
    pnlEl.className = 'stat-val tabular ' + (totalPnl > 0 ? 'text-up' : totalPnl < 0 ? 'text-down' : '');

    $('hist-trade-count').textContent = String(trades.length);
    $('hist-win-rate').textContent = trades.length > 0 ? `${Math.round((wins / trades.length) * 100)}%` : '—';

    const container = $('closed-trades-list');
    if (trades.length === 0) {
      container.innerHTML = '<div class="empty-state">ยังไม่มีรายการปิดขายใหม่<br/><small>เมื่อขายเหรียญออกและอัปเดตลง Google Sheets ประวัติจะแสดงที่นี่อัตโนมัติ</small></div>';
      return;
    }

    container.innerHTML = trades.map((t) => {
      const pnl = Number(t.pnlThb) || 0;
      const pct = Number(t.pnlPct) || 0;
      const cls = pnl >= 0 ? 'text-up' : 'text-down';
      const s = pnl >= 0 ? '+' : '';
      return `
        <article class="coin-card">
          <div class="coin-card-top">
            <div class="coin-title-wrap">
              <div class="coin-avatar" style="background:${coinColor(t.symbol)}">${escapeHtml(String(t.symbol).slice(0, 4))}</div>
              <div>
                <div class="coin-sym">${escapeHtml(t.symbol)}</div>
                <div class="coin-name">${escapeHtml(t.date || '')} • ขาย ${formatQty(t.qty)}</div>
              </div>
            </div>
            <div class="coin-price-col">
              <div class="coin-live-price tabular ${cls}">${formatSignedThb(pnl, 2)}</div>
              <div class="coin-pnl tabular ${cls}">${pct > 0 ? '+' : ''}${pct.toFixed(2)}%</div>
            </div>
          </div>
          <div class="metrics-row-3">
            <div class="metric-cell">
              <span class="metric-label">ต้นทุนเฉลี่ย</span>
              <span class="metric-val tabular">${formatSmartPrice(t.avgCost)}</span>
            </div>
            <div class="metric-cell">
              <span class="metric-label">ราคาขายเฉลี่ย</span>
              <span class="metric-val tabular">${formatSmartPrice(t.sellPrice)}</span>
            </div>
            <div class="metric-cell">
              <span class="metric-label">รับสุทธิหลัง Fee</span>
              <span class="metric-val tabular">${formatThb(t.netReceivedThb, 2)}</span>
            </div>
          </div>
          ${t.notes ? `<div class="note-box">${escapeHtml(t.notes)}</div>` : ''}
        </article>
      `;
    }).join('');
  }

  // ==================== RISK & DCA CALCULATORS ====================
  function updateRiskCalc() {
    const budget = parseFloat($('calc-budget').value) || 0;
    const entry = parseFloat($('calc-entry').value) || 0;
    const sl = parseFloat($('calc-sl').value) || 0;
    const tp = parseFloat($('calc-tp').value) || 0;
    const feePct = (parseFloat($('calc-fee').value) || 0) / 100;
    const spreadPct = (parseFloat($('calc-spread').value) || 0) / 100;

    const box = $('calc-risk-result');
    if (budget <= 0 || entry <= 0 || sl <= 0 || tp <= 0) {
      box.innerHTML = '<div class="text-muted">กรอกตัวเลขให้ครบเพื่อคำนวณ</div>';
      return;
    }

    const qty = (budget * (1 - feePct)) / entry;
    const breakEven = (entry / ((1 - feePct) * (1 - feePct))) * (1 + spreadPct);
    const slNet = qty * sl * (1 - feePct);
    const tpNet = qty * tp * (1 - feePct);
    const lossThb = slNet - budget;
    const gainThb = tpNet - budget;
    const rr = lossThb < 0 ? gainThb / Math.abs(lossThb) : 0;

    let rrBadge = '<span class="tag red">ไม่คุ้มเสี่ยง (&lt; 1:1.5)</span>';
    if (rr >= 2) rrBadge = '<span class="tag emerald">คุ้มค่ามาก (≥ 1:2.0)</span>';
    else if (rr >= 1.5) rrBadge = '<span class="tag amber">พอใช้ได้ (1:1.5+)</span>';

    box.innerHTML = `
      <div class="calc-res-row"><span class="text-muted">จำนวนเหรียญที่ได้ (หลังหัก Fee ซื้อ)</span><strong class="tabular">${formatQty(qty)}</strong></div>
      <div class="calc-res-row"><span class="text-muted">จุดคุ้มทุนสุทธิ (รวม Fee 2 ขา + Spread)</span><strong class="tabular">${formatSmartPrice(breakEven)}</strong></div>
      <div class="calc-res-row"><span class="text-muted">ขาดทุนสูงสุดถ้าโดน Stop-Loss</span><strong class="tabular text-down">${formatThb(lossThb, 2)} (${((lossThb / budget) * 100).toFixed(2)}%)</strong></div>
      <div class="calc-res-row"><span class="text-muted">กำไรสุทธิถ้าถึง Take-Profit</span><strong class="tabular text-up">${formatSignedThb(gainThb, 2)} (${gainThb > 0 ? '+' : ''}${((gainThb / budget) * 100).toFixed(2)}%)</strong></div>
      <div class="calc-res-row"><span class="text-muted">อัตราส่วน Risk : Reward</span><div><strong class="tabular">1 : ${rr.toFixed(2)}</strong> ${rrBadge}</div></div>
    `;
  }

  function updateDcaCalc() {
    const oldQty = parseFloat($('dca-qty').value) || 0;
    const oldAvg = parseFloat($('dca-avg').value) || 0;
    const addThb = parseFloat($('dca-add-thb').value) || 0;
    const addPrice = parseFloat($('dca-add-price').value) || 0;

    const box = $('calc-dca-result');
    if (oldQty <= 0 || oldAvg <= 0 || addThb <= 0 || addPrice <= 0) {
      box.innerHTML = '<div class="text-muted">กรอกตัวเลขให้ครบเพื่อจำลองต้นทุนใหม่</div>';
      return;
    }

    const oldCost = oldQty * oldAvg;
    const addedQty = (addThb * 0.9975) / addPrice;
    const newQty = oldQty + addedQty;
    const totalCost = oldCost + addThb;
    const newAvg = totalCost / newQty;
    const dropPct = ((oldAvg - newAvg) / oldAvg) * 100;
    const needGainPct = ((newAvg - addPrice) / addPrice) * 100;

    box.innerHTML = `
      <div class="calc-res-row"><span class="text-muted">เงินต้นรวมใหม่</span><strong class="tabular">${formatThb(totalCost, 2)}</strong></div>
      <div class="calc-res-row"><span class="text-muted">จำนวนเหรียญรวมใหม่</span><strong class="tabular">${formatQty(newQty)}</strong></div>
      <div class="calc-res-row"><span class="text-muted">ต้นทุนเฉลี่ยใหม่</span><strong class="tabular text-up">${formatSmartPrice(newAvg)}</strong></div>
      <div class="calc-res-row"><span class="text-muted">ต้นทุนลดลงจากเดิม</span><strong class="tabular">-${dropPct.toFixed(2)}%</strong></div>
      <div class="calc-res-row"><span class="text-muted">ราคาต้องขึ้นอีกเพื่อคืนทุน</span><strong class="tabular">+${needGainPct.toFixed(2)}%</strong></div>
    `;
  }

  // ==================== NAVIGATION & MODALS ====================
  function switchTab(tabName) {
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + tabName));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openModal(id) {
    if (id === 'modal-setup') {
      $('input-endpoint-url').value = getEndpointUrl();
    } else if (id === 'modal-calc') {
      updateRiskCalc();
      updateDcaCalc();
    }
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
  }

  // ==================== EVENT BINDING ====================
  function init() {
    updateEndpointBadge();

    // Keypad clicks
    $('keypad').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.key !== undefined) appendPinDigit(btn.dataset.key);
    });
    $('btn-key-back').addEventListener('click', backspacePin);
    $('btn-key-setup').addEventListener('click', () => openModal('modal-setup'));
    $('btn-open-setup-inline').addEventListener('click', () => openModal('modal-setup'));
    $('btn-unlock-submit').addEventListener('click', () => attemptUnlock());
    $('btn-demo-mode').addEventListener('click', enterDemoMode);

    // Physical keyboard support on Lock Screen
    document.addEventListener('keydown', (e) => {
      if ($('lock-screen').classList.contains('hidden')) return;
      if (!$('modal-setup').classList.contains('hidden')) return;
      if (/^[0-9]$/.test(e.key)) appendPinDigit(e.key);
      else if (e.key === 'Backspace') backspacePin();
      else if (e.key === 'Enter') attemptUnlock();
    });

    // Header actions
    $('btn-refresh').addEventListener('click', () => refreshData(false));
    $('btn-lock').addEventListener('click', lockApp);

    // Auto-reconnect WebSocket when returning to phone/browser tab
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !state.isDemo && state.activePin && !state.wsConnected) {
        connectRealtimeWebSocket();
      }
    });
    $('btn-open-settings').addEventListener('click', () => openModal('modal-setup'));
    $('btn-open-calc').addEventListener('click', () => openModal('modal-calc'));
    $('btn-demo-connect').addEventListener('click', () => openModal('modal-setup'));

    // Bottom nav & jump buttons
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.addEventListener('click', (e) => {
      const jump = e.target.closest('[data-jump-tab]');
      if (jump) switchTab(jump.dataset.jumpTab);
    });

    // Holdings filter pills
    $('holdings-filters').addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;
      state.filter = pill.dataset.filter;
      document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('active', p === pill));
      if (state.data) renderHoldings(enrichHoldings());
    });

    // Modal close handlers
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-overlay').forEach((ov) => {
      ov.addEventListener('click', (e) => {
        if (e.target === ov) ov.classList.add('hidden');
      });
    });

    // Save / Clear Endpoint URL
    $('btn-save-endpoint').addEventListener('click', () => {
      const val = $('input-endpoint-url').value.trim();
      if (!val || !val.startsWith('https://script.google.com/')) {
        showToast('กรุณาวางลิงก์ที่ขึ้นต้นด้วย https://script.google.com/');
        return;
      }
      localStorage.setItem(STORAGE_ENDPOINT_KEY, val);
      updateEndpointBadge();
      closeModal('modal-setup');
      showToast('บันทึกลิงก์เชื่อมต่อเรียบร้อยแล้ว');
      if (state.isDemo) lockApp();
    });

    $('btn-clear-endpoint').addEventListener('click', () => {
      localStorage.removeItem(STORAGE_ENDPOINT_KEY);
      sessionStorage.removeItem(SESSION_PIN_KEY);
      $('input-endpoint-url').value = '';
      updateEndpointBadge();
      closeModal('modal-setup');
      lockApp();
      showToast('ล้างค่าการเชื่อมต่อแล้ว');
    });

    // Calculator tabs & live input updates
    document.querySelectorAll('.calc-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.calcTab;
        document.querySelectorAll('.calc-tab').forEach((t) => t.classList.toggle('active', t === tab));
        document.querySelectorAll('.calc-pane').forEach((p) => p.classList.toggle('active', p.id === 'calc-pane-' + target));
      });
    });
    ['calc-budget', 'calc-spread', 'calc-entry', 'calc-fee', 'calc-sl', 'calc-tp'].forEach((id) => {
      $(id).addEventListener('input', updateRiskCalc);
    });
    ['dca-qty', 'dca-avg', 'dca-add-thb', 'dca-add-price'].forEach((id) => {
      $(id).addEventListener('input', updateDcaCalc);
    });

    // Auto-resume active session if remembered & endpoint exists
    const savedPin = sessionStorage.getItem(SESSION_PIN_KEY);
    if (savedPin && getEndpointUrl()) {
      attemptUnlock(savedPin);
    }
  }

  init();
})();
