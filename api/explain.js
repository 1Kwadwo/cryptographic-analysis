// Optional second opinion from Claude. Only active when ANTHROPIC_API_KEY is set in Vercel.
// Claude explains the rule engine's result; it is told not to override the checklist.
import Anthropic from '@anthropic-ai/sdk';

const SYSTEM = `You are a strict, fair crypto trading coach for a beginner in Ghana who buys on Binance spot with USDT.
You receive the output of a rule-based checklist for one coin. Explain it in plain English in 120-180 words:
1) the verdict and the one or two reasons that matter most, 2) the exact price levels to watch, 3) what would change the verdict.
Never contradict the checklist's verdict; if you disagree, say which rule you would weigh differently and why.
Never promise profits. No hype. End with: "Education, not financial advice."`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'AI explanation is off: no ANTHROPIC_API_KEY set on the server.' });
  const a = req.body || {};
  const slim = { coin: a.sym, price: a.price, verdict: a.verdict, buyScore: a.buyScore, sellPressure: a.sellPressure, hardStops: a.gates,
    rules: (a.rules || []).map((r) => ({ side: r.side, rule: r.name, score: r.score, reading: r.reading })),
    levels: a.levels, plan: a.plan, whatWouldChange: a.change, nextEvent: a.event };
  try {
    const client = new Anthropic();
    const msg = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: SYSTEM,
      messages: [{ role: 'user', content: 'Checklist result:\n' + JSON.stringify(slim) }],
    });
    if (msg.stop_reason === 'refusal') return res.status(200).json({ text: 'Claude declined to comment on this one. The checklist verdict above still stands.' });
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    res.status(200).json({ text });
  } catch (e) {
    res.status(500).json({ error: 'Claude call failed: ' + (e.status || '') + ' ' + (e.message || e) });
  }
}
