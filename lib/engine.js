// Rule engine: turns daily candles + market context into a scored, explainable verdict.
// Pure functions only (no network), so it can be tested offline.

export const sma = (a, n, i = a.length - 1) => {
  if (i + 1 < n) return null;
  let s = 0;
  for (let k = i - n + 1; k <= i; k++) s += a[k];
  return s / n;
};

export function rsiSeries(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d; else l -= d;
  }
  g /= n; l /= n;
  out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n;
    l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}

export function atr(c, n = 14) {
  const tr = [];
  for (let i = 1; i < c.length; i++) {
    tr.push(Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c)));
  }
  return sma(tr, Math.min(n, tr.length));
}

// Swing points: a high/low that is the extreme of k bars on each side.
export function swings(c, k = 5) {
  const highs = [], lows = [];
  for (let i = k; i < c.length - k; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (c[j].h >= c[i].h) hi = false;
      if (c[j].l <= c[i].l) lo = false;
    }
    if (hi) highs.push({ i, t: c[i].t, p: c[i].h });
    if (lo) lows.push({ i, t: c[i].t, p: c[i].l });
  }
  return { highs, lows };
}

const pct = (a, b) => (a / b - 1) * 100;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmt = (p) => p >= 100 ? Math.round(p).toLocaleString('en-US') : p >= 1 ? p.toFixed(2) : p.toFixed(4);
const $ = (p) => '$' + fmt(p);

// Basic stats for one coin
export function stats(c) {
  const closes = c.map((x) => x.c), vols = c.map((x) => x.qv ?? x.v * x.c);
  const last = c.length - 1, price = closes[last];
  const rsi = rsiSeries(closes);
  const ma50 = sma(closes, 50), ma200 = sma(closes, 200), ma20 = sma(closes, 20), ma10 = sma(closes, 10);
  const ma50prev = sma(closes, 50, last - 10), ma200prev = sma(closes, 200, last - 20);
  const vol20 = sma(vols, 20, last - 1), vol5 = sma(vols, 5);
  const sw = swings(c);
  const hi30 = Math.max(...c.slice(-30).map((x) => x.h)), lo30 = Math.min(...c.slice(-30).map((x) => x.l));
  const hi20prev = Math.max(...c.slice(-21, -1).map((x) => x.h));
  return {
    price, closes, vols, rsi: rsi[last], rsi5ago: rsi[last - 5], rsiMin10: Math.min(...rsi.slice(-10)),
    ma10, ma20, ma50, ma200, ma50prev, ma200prev, vol20, vol5, volToday: vols[last],
    ch1: pct(price, closes[last - 1]), ch7: pct(price, closes[last - 7]), ch30: pct(price, closes[last - 30]),
    atr: atr(c.slice(-30)), sw, hi30, lo30, hi20prev, lo7: Math.min(...c.slice(-7).map((x) => x.l)),
  };
}

function structure(s) {
  const H = s.sw.highs.slice(-2), L = s.sw.lows.slice(-2);
  if (H.length < 2 || L.length < 2) return { label: 'unclear', score: 0 };
  const hh = H[1].p > H[0].p, hl = L[1].p > L[0].p;
  // A close under the last swing low counts as a fresh lower low even before a new pivot forms
  const brokeLow = s.price < L[1].p * 0.99;
  if (hh && hl && !brokeLow) return { label: 'higher highs and higher lows', score: 2, hh, hl };
  if (brokeLow) return { label: 'price closed below the last swing low (lower low)', score: -2, hh, hl, brokeLow };
  if (!hh && !hl) return { label: 'lower highs and lower lows', score: -2, hh, hl };
  return { label: hh ? 'higher high but a lower low (mixed)' : 'higher low but a lower high (mixed)', score: 0, hh, hl };
}

export function levels(s) {
  const p = s.price;
  const sup = [], res = [];
  for (const x of s.sw.lows) (x.p < p ? sup : res).push({ p: x.p, why: x.p < p ? 'swing low' : 'old support, now resistance' });
  for (const x of s.sw.highs) (x.p > p ? res : sup).push({ p: x.p, why: x.p > p ? 'swing high' : 'old resistance, now support' });
  if (s.lo30 < p * 0.995) sup.push({ p: s.lo30, why: '30-day low' });
  if (s.hi30 > p * 1.005) res.push({ p: s.hi30, why: '30-day high' });
  if (s.ma50) (s.ma50 < p ? sup : res).push({ p: s.ma50, why: '50-day MA' });
  if (s.ma200) (s.ma200 < p ? sup : res).push({ p: s.ma200, why: '200-day MA' });
  const dedupe = (arr, desc) => {
    arr.sort((a, b) => desc ? b.p - a.p : a.p - b.p);
    const out = [];
    for (const x of arr) if (!out.some((y) => Math.abs(y.p / x.p - 1) < 0.015)) out.push(x);
    return out.slice(0, 3);
  };
  return { support: dedupe(sup, true), resistance: dedupe(res, false) };
}

function nextEvent(events, now) {
  const up = events.map((e) => ({ ...e, ms: Date.parse(e.at) })).filter((e) => e.ms > now - 6 * 3600e3).sort((a, b) => a.ms - b.ms);
  return up[0] || null;
}

// ctx: { btc: stats(BTC), fng: [{value, ts}], funding: number|null (per 8h, fraction), events, now, flags: {badNews} }
export function analyze(sym, candles, ctx, meta = {}) {
  const s = stats(candles);
  const btc = ctx.btc || s;
  const p = s.price;
  const st = structure(s);
  const lv = levels(s);
  const rules = [];
  const add = (side, id, name, score, reading, why) => rules.push({ side, id, name, score: clamp(score, -2, 2), reading, why });

  // ---------- BUY checklist ----------
  const btcAbove = btc.ma200 && btc.price > btc.ma200;
  const btcMa200Rising = btc.ma200prev && btc.ma200 > btc.ma200prev;
  add('buy', 'regime', 'BTC above its 200-day MA', btcAbove ? (btcMa200Rising ? 2 : 1) : -2,
    `BTC ${$(btc.price)} vs 200-day MA ${$(btc.ma200)} (${pct(btc.price, btc.ma200).toFixed(1)}%)`,
    btcAbove ? 'The whole market is in an uptrend, so buying has the wind behind it.' : 'BTC is below its 200-day average: the market is in a downtrend. Most coins fall with BTC.');

  add('buy', 'structure', 'Coin making higher highs and higher lows', st.score + (p > s.ma50 && s.ma50 > (s.ma200 || 0) ? 0 : st.score > 0 ? -1 : 0),
    `${st.label}; price ${p > s.ma50 ? 'above' : 'below'} 50-day MA, ${s.ma200 ? (p > s.ma200 ? 'above' : 'below') + ' 200-day MA' : '200-day MA n/a'}`,
    st.score > 0 ? 'Each rally goes higher and each dip stops higher: a healthy uptrend.' : st.score < 0 ? 'Each bounce fails lower: sellers are in control.' : 'No clear trend yet.');

  const brokeOut = p > s.hi20prev;
  const volRatio = s.volToday && s.vol20 ? s.vol5 / s.vol20 : 1;
  const upVol = (() => { let u = 0, d = 0; const c = candles.slice(-20); c.forEach((x, i) => { if (!i) return; (x.c >= c[i - 1].c ? (u += x.qv ?? 0) : (d += x.qv ?? 0)); }); return d ? u / d : 1; })();
  add('buy', 'volume', 'Breakout confirmed by rising volume',
    brokeOut ? (volRatio > 1.2 ? 2 : -1) : upVol > 1.2 ? 1 : upVol < 0.8 ? -1 : 0,
    `${brokeOut ? 'New 20-day high' : 'No breakout'}; 5-day volume ${(volRatio * 100).toFixed(0)}% of 20-day avg; up-day vs down-day volume ${upVol.toFixed(2)}x`,
    brokeOut ? (volRatio > 1.2 ? 'The breakout has real buying behind it.' : 'Breakout on weak volume: these often fail.') : upVol < 0.8 ? 'More volume on red days than green days: selling pressure dominates.' : upVol > 1.2 ? 'Buyers are more active than sellers lately.' : 'Volume gives no strong signal.');

  const spike = s.ch1 > 30 || s.ch7 > 30;
  const nearSup = lv.support[0] ? pct(p, lv.support[0].p) : 99;
  const nearMa50 = s.ma50 ? Math.abs(pct(p, s.ma50)) : 99;
  add('buy', 'location', 'Buying a pullback to support, not a spike',
    spike ? -2 : (nearMa50 < 4 && p > s.ma50) || (nearSup < 4 && st.score >= 0) ? 2 : nearSup < 4 ? 0 : nearSup > 15 ? -1 : 0,
    `24h ${s.ch1.toFixed(1)}%, 7d ${s.ch7.toFixed(1)}%; nearest support ${lv.support[0] ? $(lv.support[0].p) + ' (' + lv.support[0].why + ', ' + nearSup.toFixed(1) + '% below)' : 'none found'}`,
    spike ? 'Price just spiked over 30%: chasing it usually means buying the top.' : nearSup < 4 ? 'Price is close to a support level, so a stop-loss can sit just below it.' : 'Price is far from support; you would need a wide stop.');

  const rsiRising = s.rsi > s.rsi5ago;
  let rsiScore = 0;
  if (s.rsi > 75) rsiScore = -2;
  else if (s.rsi >= 40 && s.rsi <= 60) rsiScore = rsiRising ? 2 : 0;
  else if (s.rsi > 60) rsiScore = rsiRising ? 1 : 0;
  else if (s.rsi < 30) rsiScore = rsiRising && s.rsiMin10 < 30 && p > s.lo7 * 1.03 ? 0 : -1;
  else rsiScore = rsiRising ? 1 : -1;
  add('buy', 'rsi', 'Daily RSI 40–60 and rising (over 75 = overheated)', rsiScore,
    `RSI ${s.rsi.toFixed(0)} (${rsiRising ? 'rising' : 'falling'}; 5 days ago ${s.rsi5ago.toFixed(0)})`,
    s.rsi > 75 ? 'Overheated: late buyers usually get caught in the pullback.' : s.rsi < 30 ? 'Oversold. That can bounce, but oversold can stay oversold in a crash; wait for it to stabilise.' : rsiScore > 0 ? 'Momentum is healthy and improving.' : 'Momentum is weak.');

  const qv24 = meta.quoteVolume24h;
  add('buy', 'liquidity', 'Enough liquidity (easy to get in and out)', qv24 == null ? 0 : qv24 > 100e6 ? 2 : qv24 > 20e6 ? 1 : -2,
    qv24 == null ? 'n/a' : `24h spot volume on Binance $${(qv24 / 1e6).toFixed(0)}M`,
    qv24 > 100e6 ? 'Deep market: your orders will fill near the price you see.' : 'Thin market: slippage risk.');

  const fng = ctx.fng?.[0]?.value, fng7 = ctx.fng?.[7]?.value;
  const stabilising = p > s.ma10 && s.ch7 > -3 && rsiRising;
  let sentScore = 0, sentWhy;
  if (fng == null) sentWhy = 'Fear & Greed index unavailable.';
  else if (fng >= 75) { sentScore = -2; sentWhy = 'Extreme greed: everyone is already in. That is usually late.'; }
  else if (fng >= 56) { sentScore = -1; sentWhy = 'Greed is building; be careful chasing.'; }
  else if (fng <= 45) { sentScore = stabilising ? 2 : 0; sentWhy = stabilising ? 'Fear with price stabilising: historically a good zone to start buying.' : 'Fear, but price has not stabilised yet. Fear alone is not a buy signal.'; }
  else sentWhy = 'Neutral sentiment.';
  const fr = ctx.funding;
  if (fr != null) {
    if (fr > 0.0005) { sentScore -= 2; sentWhy += ' Funding is very high: leveraged longs are crowded.'; }
    else if (fr > 0.0003) { sentScore -= 1; sentWhy += ' Funding is elevated.'; }
    else if (fr < 0 && stabilising) { sentScore += 1; sentWhy += ' Negative funding while price holds: shorts may get squeezed.'; }
  }
  add('buy', 'sentiment', 'Sentiment: Fear & Greed and funding rates', sentScore,
    `Fear & Greed ${fng ?? 'n/a'}${fng7 != null ? ' (7 days ago ' + fng7 + ')' : ''}; funding ${fr == null ? 'n/a' : (fr * 100).toFixed(4) + '% per 8h'}`, sentWhy);

  const ev = nextEvent(ctx.events || [], ctx.now);
  const hoursTo = ev ? (ev.ms - ctx.now) / 3600e3 : null;
  add('buy', 'macro', 'Not buying right before CPI or a Fed decision',
    hoursTo == null ? 0 : hoursTo < 48 ? -2 : hoursTo < 120 ? -1 : 1,
    ev ? `${ev.name}: ${new Date(ev.ms).toUTCString().slice(0, 22)} UTC (${hoursTo < 0 ? 'today' : hoursTo < 48 ? Math.round(hoursTo) + ' hours' : Math.round(hoursTo / 24) + ' days'})` : 'No event loaded',
    hoursTo != null && hoursTo < 120 ? 'Big news soon can swing price 5–10% either way. Let it pass first.' : 'No major US macro release in the next 5 days.');

  const bad = ctx.flags?.badNews;
  add('buy', 'fundamentals', 'No bad fundamental news (unlocks, hacks, delisting) and real usage', bad ? -2 : 0,
    bad ? 'You flagged bad news for this coin' : meta.note || 'Not checked automatically',
    bad ? 'A fundamental problem overrides the chart.' : 'Check token unlocks (tokenomist.ai) and news yourself before buying; tick the box if you find something bad.');

  // ---------- SELL checklist (for someone already holding) ----------
  const below50 = s.ma50 && p < s.ma50;
  add('sell', 'trend-break', 'Trend break: close below 50-day MA or a lower low', below50 && (st.score < 0) ? 2 : below50 || st.score < 0 ? 1 : 0,
    `${below50 ? 'Closed below' : 'Above'} 50-day MA ${$(s.ma50)}; ${st.label}`,
    below50 && st.score < 0 ? 'The uptrend is broken on both tests.' : below50 || st.score < 0 ? 'One of the two trend tests has failed.' : 'Trend intact.');
  const parabolic = s.ma50 && pct(p, s.ma50) > 40;
  const euph = (s.rsi > 80 ? 1 : 0) + (fr != null && fr > 0.0005 ? 1 : 0) + (parabolic ? 1 : 0) + (fng >= 80 ? 1 : 0);
  add('sell', 'euphoria', 'Euphoria: RSI over 80, high funding, parabolic move', euph >= 2 ? 2 : euph === 1 ? 1 : 0,
    `RSI ${s.rsi.toFixed(0)}; ${pct(p, s.ma50).toFixed(0)}% from 50-day MA; Fear & Greed ${fng ?? 'n/a'}`,
    euph ? 'Signs of a blow-off top; take some profit.' : 'No euphoria.');
  const atHigh = p >= s.hi30 * 0.98;
  add('sell', 'fading', 'Volume fading on new highs', atHigh && volRatio < 0.8 ? 2 : 0,
    atHigh ? `At 30-day high with volume ${(volRatio * 100).toFixed(0)}% of average` : 'Not at a new high',
    atHigh && volRatio < 0.8 ? 'Price rising on shrinking volume: buyers are running out.' : 'Not applicable right now.');
  const btcHard = btc.ch7 < -12 || (btc.price < btc.ma200 && btc.ma200 < btc.ma200prev && btc.ch30 < -20);
  add('sell', 'btc-down', 'BTC turning down hard', btcHard ? 2 : btc.price < btc.ma50 ? 1 : 0,
    `BTC 7d ${btc.ch7.toFixed(1)}%, 30d ${btc.ch30.toFixed(1)}%`,
    btcHard ? 'BTC is falling hard; altcoins usually fall faster.' : 'BTC is not in a hard decline.');
  add('sell', 'fundamental', 'Fundamental change (hack, unlock, delisting)', bad ? 2 : 0,
    bad ? 'Flagged by you' : 'None flagged', bad ? 'Exit: the reason you bought may no longer be true.' : 'Nothing flagged.');

  // ---------- Verdict ----------
  const buyRules = rules.filter((r) => r.side === 'buy');
  const sellRules = rules.filter((r) => r.side === 'sell');
  const buyScore = Math.round((buyRules.reduce((a, r) => a + r.score, 0) + 2 * buyRules.length) / (4 * buyRules.length) * 100);
  const sellPressure = sellRules.reduce((a, r) => a + r.score, 0);
  const gates = [];
  if (!btcAbove) gates.push('BTC is below its 200-day MA');
  if (s.rsi > 75) gates.push('RSI is overheated');
  if (spike) gates.push('price just spiked over 30%');
  if (hoursTo != null && hoursTo < 48) gates.push(`${ev.name} is less than 2 days away`);
  if (bad) gates.push('bad fundamental news');
  if (st.score < 0) gates.push('the coin is making lower lows');

  let verdict, holder;
  if (sellPressure >= 4 || bad) verdict = 'SELL';
  else if (buyScore >= 65 && !gates.length) verdict = 'BUY';
  else verdict = 'WAIT';
  if (bad || sellPressure >= 5) holder = 'Exit or cut the position; protect your capital.';
  else if (sellPressure >= 3) holder = 'Reduce: sell part, keep a tight stop under the nearest support.';
  else if (euph >= 2) holder = 'Take profit in stages (+25%, +50%), trail the rest.';
  else holder = 'Hold with your stop-loss in place.';
  let newMoney = verdict === 'BUY' ? 'Buy in 2–3 parts using the plan below.' : verdict === 'SELL' ? 'Do not buy. Keep your USDT.' : 'Do not buy yet. Keep your USDT and wait for the conditions below.';

  // What would change it
  const change = [];
  if (!btcAbove) change.push(`BTC closes a day above ${$(btc.ma200)} (its 200-day MA) and holds it.`);
  if (st.score < 0 && lv.resistance[0]) change.push(`${sym} makes a higher low and closes above ${$(lv.resistance[0].p)} (${lv.resistance[0].why}).`);
  if (below50) change.push(`${sym} closes back above its 50-day MA at ${$(s.ma50)} on rising volume.`);
  if (s.rsi < 40) change.push(`RSI climbs back into 40–60 and keeps rising (now ${s.rsi.toFixed(0)}).`);
  if (s.rsi > 75) change.push(`RSI cools below 65, ideally on a pullback to ${lv.support[0] ? $(lv.support[0].p) : 'support'}.`);
  if (hoursTo != null && hoursTo < 120) change.push(`${ev.name} passes without a big drop.`);
  if (verdict === 'BUY') {
    if (lv.support[0]) change.push(`Turns to WAIT if ${sym} closes below ${$(lv.support[0].p)} (${lv.support[0].why}).`);
    if (s.rsi > 65) change.push('Turns to WAIT if RSI goes over 75.');
  }
  if (verdict === 'SELL' && !change.length) change.push('Sell pressure fades: price reclaims the 50-day MA and BTC stabilises.');

  // Trade plan (reference): entry near support, stop under it, targets at resistance
  const sup = lv.support[0]?.p ?? p * 0.95;
  const entry = verdict === 'BUY' ? p : Math.max(sup, p * 0.9);
  const lowerSup = lv.support[1]?.p;
  const A = s.atr || p * 0.03;
  const stop = Math.min(Math.min(sup, entry) - A * 0.5, entry - A);
  const t1 = lv.resistance.find((r) => r.p > entry * 1.02)?.p ?? entry * 1.25;
  const risk = entry - stop, reward = t1 - entry;
  const plan = { entry, stop, t1, t2: entry * 1.5, rr: risk > 0 ? reward / risk : 0, riskPct: risk / entry * 100, lowerSup };
  if (verdict === 'BUY' && plan.rr < 2) {
    verdict = 'WAIT'; gates.push(`reward:risk is only ${plan.rr.toFixed(1)}:1 (need 2:1)`);
    change.push(`A pullback closer to ${$(sup)} would improve reward:risk to 2:1 or better.`);
  }

  if (verdict === 'WAIT') newMoney = 'Do not buy yet. Keep your USDT and wait for the conditions below.';
  // Plain-English reason
  const worst = [...buyRules].sort((a, b) => a.score - b.score).filter((r) => r.score < 0).slice(0, 2);
  const best = [...buyRules].sort((a, b) => b.score - a.score).filter((r) => r.score > 0).slice(0, 2);
  let reason;
  if (verdict === 'BUY') reason = `${sym} passes the checklist (${buyScore}/100). ${best.map((r) => r.why).join(' ')} Buy in parts with a stop under ${$(plan.stop)}.`;
  else if (verdict === 'SELL') reason = `If you hold ${sym}, the sell rules are firing. ${sellRules.filter((r) => r.score >= 2).map((r) => r.why).join(' ')} Do not add money here.`;
  else reason = `Not yet. ${gates.length ? 'Hard stop: ' + gates.join(', ') + '. ' : ''}${worst.map((r) => r.why).join(' ')}${best.length ? ' On the plus side: ' + best[0].why.charAt(0).toLowerCase() + best[0].why.slice(1) : ''}`;

  return {
    sym, price: p, ch1: s.ch1, ch7: s.ch7, ch30: s.ch30, rsi: s.rsi, ma50: s.ma50, ma200: s.ma200, ma20: s.ma20,
    verdict, buyScore, sellPressure, gates, newMoney, holder, reason, change, rules, levels: lv, plan,
    event: ev ? { name: ev.name, at: ev.at, hours: hoursTo } : null, fng, funding: fr,
    chart: candles.slice(-180).map((x) => [x.t, x.o, x.h, x.l, x.c]),
    ma50s: s.closes.map((_, i) => sma(s.closes, 50, i)).slice(-180), ma200s: s.closes.map((_, i) => sma(s.closes, 200, i)).slice(-180),
  };
}
