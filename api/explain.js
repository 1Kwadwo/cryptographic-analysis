// AI analyst: Claude writes the report in the required format, following the user's spec prompt.
// Active only when ANTHROPIC_API_KEY is set in Vercel. Claude gets the engine's verified numbers and
// may search the web for news, unlocks and regulation. It may make the verdict more cautious, never more bullish.
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync } from 'node:fs';

const SPEC = readFileSync(new URL('../lib/spec-prompt.md', import.meta.url), 'utf8');
const RULES = `

OPERATING CONTEXT FOR THIS APP
- The user trades Binance spot with USDT from Ghana. No leverage unless they say so.
- You receive DATA: numbers computed by a deterministic engine from live exchange data (Binance spot candles, order book, funding, CoinGecko, alternative.me). Treat DATA as the only verified market data. Do not invent or adjust any number in it.
- You may use web search for news, regulatory developments, hacks, delistings, token unlock schedules and institutional flows. Cite each source inline as (source name, date). Label anything from search as "news (unverified by exchange data)".
- DATA.engine.verdict is a ceiling. You may move to a MORE cautious verdict (for example BUY to WAIT, HOLD to PARTIAL SELL) if news justifies it, and you must say why. You may never issue a more bullish verdict than the engine.
- Items listed in DATA.missing were not retrieved. Say so in DATA QUALITY; never claim to have checked them.
- Output exactly the REQUIRED VERDICT FORMAT, plain text, no markdown headings, no tables.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Claude analysis is off: add ANTHROPIC_API_KEY in Vercel settings.' });
  const a = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  const data = {
    asset: { symbol: a.sym, name: a.name, pair: `${a.sym}/USDT`, price: a.price, timestamp: new Date(a.at).toISOString(), priceCrossCheckPctDiff: a.xcheck },
    engine: { verdict: a.verdict, ifHolding: a.holder, holderReason: a.holderWhy, score: a.score, band: a.band, confidence: a.confidence, condition: a.condition, hardStopsBlockingBuy: a.gates, criticalRisks: a.critical, timeframeConflicts: a.conflicts },
    scoreBreakdown: (a.cats || []).map((c) => ({ category: c.name, points: c.pts, max: c.max, items: c.items.map((x) => ({ item: x.label, points: x.pts, max: x.max, evidence: x.ev })) })),
    timeframes: a.frames, daily: a.d, levels: a.levels, plan: a.plan, liquidity: a.liq, fundamentals: a.coin, global: a.global,
    fearGreed: a.fng, funding8h: a.funding, nextMacroEvent: a.event, whatWouldChange: a.change, dataQuality: a.quality, missing: a.missing,
  };
  try {
    const client = new Anthropic();
    const messages = [{ role: 'user', content: `Analyse ${a.sym}/USDT now. DATA:\n${JSON.stringify(data)}` }];
    let msg;
    for (let turn = 0; turn < 4; turn++) {
      msg = await client.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        system: SPEC + RULES,
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }],
        messages,
      });
      if (msg.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: msg.content });
    }
    if (msg.stop_reason === 'refusal') return res.status(200).json({ text: 'Claude declined this request. The engine report above still stands.' });
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    res.status(200).json({ text: text || 'Claude returned no text. The engine report above still stands.' });
  } catch (e) {
    res.status(500).json({ error: 'Claude call failed: ' + (e.status || '') + ' ' + (e.message || e) });
  }
}
