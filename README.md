# Market intelligence

Evidence-based STRONG BUY / BUY / WAIT / AVOID verdicts (plus HOLD / TRAILING STOP / PARTIAL SELL / SELL / EMERGENCY EXIT for holders)
for any Binance USDT pair, following the institutional-grade spec in `lib/spec-prompt.md`. Education, not financial advice.

- `index.html`: dashboard (runs the engine in the browser)
- `lib/engine.js`: EMA 9/20/50/200, RSI + divergence, MACD, Bollinger, VWAP, ATR, swing structure on 5m/15m/1h/4h/1d/1w; order-book liquidity;
  100-point score with the spec's weights (missing data scores 0); hard rules; trade plan with TP1–TP3 and net reward:risk after fees; report in the required format
- `lib/events.js`: US CPI and Fed (FOMC) dates; update once a year
- `api/data.js`: public data fetched server-side (Binance spot, Binance/OKX/Bybit funding, CoinGecko, alternative.me)
- `api/selftest.js?sym=ETH`: plain-text report from live data (health check)
- `api/explain.js`: Claude analyst (claude-opus-5-5) using the spec prompt, with web search for news/unlocks; can only make the verdict more cautious

Environment variables (Vercel → Settings → Environment Variables):
- `ANTHROPIC_API_KEY` (optional): turns on the Claude analyst button
- `COINGECKO_API_KEY` (optional, free demo key): more reliable fundamentals and price cross-check

Not connected (scored 0 and reported as missing): on-chain data, social sentiment, token-unlock calendars, smart-contract checks.
