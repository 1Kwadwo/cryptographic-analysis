// Runs the same rule engine server-side on live data and returns a compact summary (health check).
import { analyze, stats } from '../lib/engine.js';
import { EVENTS } from '../lib/events.js';
import data from './data.js';

export default async function handler(req, res) {
  let payload;
  await data({}, { setHeader() {}, status() { return { json(x) { payload = x; } }; } });
  const btc = payload.coins.BTC ? stats(payload.coins.BTC.candles) : null;
  const out = { at: new Date(payload.at).toISOString(), fng: payload.fng?.[0], errors: payload.errors, coins: {} };
  for (const [sym, d] of Object.entries(payload.coins)) {
    try {
      const a = analyze(sym, d.candles, { btc, fng: payload.fng, funding: d.funding?.rate ?? null, events: EVENTS, now: Date.now(), flags: {} }, { quoteVolume24h: d.ticker?.quoteVolume24h });
      out.coins[sym] = { src: d.src, funding: d.funding, candles: d.candles.length, price: a.price, verdict: a.verdict, buyScore: a.buyScore, sellPressure: a.sellPressure, rsi: +a.rsi.toFixed(1), ma50: a.ma50, ma200: a.ma200, gates: a.gates, reason: a.reason, holder: a.holder, change: a.change, levels: a.levels, plan: a.plan, rules: a.rules.map((r) => [r.side, r.id, r.score, r.reading]) };
    } catch (e) { out.coins[sym] = { error: e.message }; }
  }
  res.status(200).json(out);
}
