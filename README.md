# Market verdict

A strict, rule-based BUY / WAIT / SELL checklist for BTC, ETH, SOL, BNB and XRP on Binance spot.
Education, not financial advice.

- `index.html`: the dashboard (runs the rule engine in the browser)
- `lib/engine.js`: indicators (50/200-day MA, RSI, swings, ATR) and the scored checklist
- `lib/events.js`: US CPI and Fed (FOMC) dates; update once a year
- `api/data.js`: fetches public market data server-side (Binance, OKX/Bybit funding, alternative.me Fear & Greed)
- `api/selftest.js`: runs the engine on live data and returns a JSON summary
- `api/explain.js`: optional Claude second opinion; set `ANTHROPIC_API_KEY` in Vercel to turn it on

Deploy: import this repo on Vercel (no build settings needed). Functions run in Frankfurt (`vercel.json`).
