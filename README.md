# AH AI PROFIT — Powered by AH TRADERS

Production full-stack AI trading platform featuring live verified market feeds, TradingView Lightweight Charts with UDF-compatible endpoints, Gemini-powered technical analysis, real-time WebSocket VIP community, risk management tools, trading journal, Firebase Firestore persistence, and Admin Console.

---

## Architecture & Modules

- **Server (`server.ts`, `server/*.ts`)**:
  - Express HTTP server + `ws` WebSocket server running on port `3000`.
  - **Authentication (`server/auth.ts`)**: `scrypt` salted PIN verification (initial PIN `1100`), per-IP rate limiting (5 failures -> 60s lockout), HMAC-SHA256 Bearer session tokens stored only in browser memory, and Admin passcode verification / first-run claim.
  - **Live Market Feeds (`server/marketData.ts`)**:
    - Crypto (`BTCUSD`, `ETHUSD`, `SOLUSD`): Binance Spot REST (`/api/v3/klines`, `/api/v3/ticker/24hr`)
    - Gold (`XAUUSD`): Yahoo Finance COMEX (`GC=F`) + Gold-API (`https://api.gold-api.com/price/XAU`)
    - Forex (`EURUSD`, `GBPUSD`, `USDJPY`, `USDCAD`, `AUDUSD`): Yahoo Finance FX (`*=X`)
    - Index (`US100`): Yahoo Finance Nasdaq-100 Futures (`NQ=F`)
    - **TradingView UDF Endpoints**: `/api/udf/config`, `/api/udf/symbols`, `/api/udf/history`, `/api/udf/time`
    - **Exness Integration**: Reads optional `EXNESS_API_TOKEN` & `EXNESS_ACCOUNT_ID` from server environment; never scrapes Exness or fabricates feeds. Clearly reports connection status.
  - **Technical Analysis Engine (`server/taEngine.ts`)**: Computes EMA (20/50/200), RSI (14), MACD (12/26/9), ATR (14), Volume ratio, Swing High/Low, BOS, CHoCH, FVG, Liquidity levels, Support/Resistance, Candlestick Patterns, and Multi-Timeframe alignment.
  - **AI Trading Service (`server/aiService.ts`)**: Server-side `@google/genai` (`gemini-4-hydrogen`) grounded strictly in verified live snapshots and technical computations.
- **Database (`firebase-blueprint.json`, `firestore.rules`)**:
  - Provisioned Firebase Firestore database with Eight-Pillar hardened security rules (`users`, `users/{uid}/private/info`, `tradeSignals`, `journalEntries`, `priceAlerts`, `chartLayouts`, `vipMemberships`, `vipMessages`, `auditLogs`, `admins`).

---

## Environment Configuration

Configure secrets in `.env` or the platform Secrets panel (see `.env.example`):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Yes | Server-side Gemini API key for AI Assistant & Analysis |
| `APP_URL` | Yes | Public URL of deployed service |
| `ACCESS_PIN` | Optional | Initial platform PIN (defaults to `1100`, rotatable in Admin Console) |
| `ADMIN_PASSCODE` | Optional | Admin console passcode (if unset, use the first-run setup form in Admin) |
| `EXNESS_API_TOKEN` | Optional | Authorized Exness API bearer token |
| `EXNESS_ACCOUNT_ID` | Optional | Authorized Exness trading account ID |

---

## Commands

```bash
# Install dependencies
npm install

# Development server (Express + Vite + WebSocket on port 3000)
npm run dev

# Type-check TypeScript
npm run lint

# Build production client bundle
npm run build

# Run production server
npm start
```

---

## Adding New Chart Drawing Tools

To register a new interactive chart drawing tool cleanly:

1. **Declare the tool type** in `src/types/trading.ts` by adding your tool identifier to `ChartDrawingType` (and any tool-specific metadata fields on `ChartDrawing`).
2. **Add the toolbar option** in `src/components/ChartDrawingToolbar.tsx` under the appropriate category in `TOOL_GROUPS` (plus optional property controls inside `SelectedDrawingPropertyBar`).
3. **Implement hit-testing & canvas rendering** in `src/lib/chartDrawings.ts`:
   - Add geometric hit-testing and handle detection inside `hitTestDrawings()`.
   - Add Canvas 2D rendering inside `renderChartOverlay()` using `coordForTime(p.time)` and `series.priceToCoordinate(p.price)`.
4. **Wire click / multi-point placement & dragging** in `src/components/LiveChartView.tsx` (`handleCanvasClick` point count, optional 1-click presets, and `handleViewportMouseMoveCapture` drag transforms).

