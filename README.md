# Crypto Vault

Personal, mobile-first, PIN-protected crypto portfolio & daily watchlist web app powered by a private Google Sheet + Google Apps Script backend.

## Features
- **Server-Side PIN Lock:** No portfolio data, Spreadsheet ID, or PIN is ever stored in this repository. Your Google Sheet remains 100% Private.
- **Live THB Valuation:** Fetches real-time THB market prices server-side via Apps Script (zero CORS issues) and computes live unrealized PnL.
- **4 Clean Mobile-First Tabs:** Overview (Hero Card + Allocation Donut + Urgent Alerts), Holdings (with visual Stop-Loss to Limit Sell progress bars), Daily Watchlist (with auto Entry-Zone detection), and Closed Trades history.
- **Built-in Risk & DCA Calculator:** Quickly verify net break-even after trading fees & spreads, max THB loss, Risk:Reward ratio, and DCA simulations.
- **PWA Ready:** Add to Home Screen on iOS or Android for a native app experience.

## One-Time Setup (Google Apps Script)
1. Open your private Google Sheet (`Portfolio`, `Closed_Trades`, `Daily_Watchlist`).
2. Go to **Extensions → Apps Script**.
3. Paste the contents of `apps-script/Code.gs` and set your `DEFAULT_APP_PIN` (or add `APP_PIN` in **Project Settings → Script Properties**).
4. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` (data is locked behind your PIN on `POST`)
5. Copy the Web App URL (`https://script.google.com/macros/s/.../exec`), open the Crypto Vault web app, tap **ตั้งค่า**, paste the URL, and unlock with your PIN.
