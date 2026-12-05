// Market intelligence engine v2. Pure functions: raw market data in, scored and explained verdict out.
// Every point awarded carries the evidence it came from; missing data scores 0 and is listed as missing.
// Candle rows: [openTime, open, high, low, close, baseVolume, quoteVolume]

const T = 0, H = 2, L = 3, C = 4, QV = 6;
export const FEE = 0.001; // Binance spot taker fee per side (0.1%)

// ---------- indicators ----------
export function ema(a, n) {
  const out = new Array(a.length).fill(null);
  if (a.length < n) return out;
  let s = 0; for (let i = 0; i < n; i++) s += a[i];
  out[n - 1] = s / n;
  const k = 2 / (n + 1);
  for (let i = n; i < a.length; i++) out[i] = a[i] * k + out[i - 1] * (1 - k);
  return out;
}
export function sma(a, n, i = a.length - 1) {
  if (i + 1 < n || i < 0) return null;
  let s = 0; for (let k = i - n + 1; k <= i; k++) s += a[k];
  return s / n;
}
export function rsi(c, n = 14) {
  const out = new Array(c.length).fill(null);
  if (c.length <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n; out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}
export function macd(c) {
  const e12 = ema(c, 12), e26 = ema(c, 26);
  const line = c.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const start = line.findIndex((x) => x != null);
  const sig = new Array(c.length).fill(null);
  if (start >= 0) { const s = ema(line.slice(start), 9); s.forEach((v, i) => { sig[start + i] = v; }); }
  const hist = line.map((v, i) => v != null && sig[i] != null ? v - sig[i] : null);
  return { line, sig, hist };
}
export function atr(r, n = 14) {
  if (r.length < n + 1) return null;
  const tr = []; for (let i = 1; i < r.length; i++) tr.push(Math.max(r[i][H] - r[i][L], Math.abs(r[i][H] - r[i - 1][C]), Math.abs(r[i][L] - r[i - 1][C])));
  let a = sma(tr.slice(0, n), n); for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}
export function swings(r, k = 5) {
  const highs = [], lows = [];
  for (let i = k; i < r.length - k; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (r[j][H] >= r[i][H]) hi = false; if (r[j][L] <= r[i][L]) lo = false; }
    if (hi) highs.push({ i, p: r[i][H] });
    if (lo) lows.push({ i, p: r[i][L] });
  }
  return { highs, lows };
}

const pct = (a, b) => (a / b - 1) * 100;
const fmtN = (p) => p == null || !isFinite(p) ? 'n/a' : p >= 1000 ? Math.round(p).toLocaleString('en-US') : p >= 1 ? p.toFixed(2) : p >= 0.01 ? p.toFixed(4) : p.toPrecision(4);
export const usd = (p) => p == null || !isFinite(p) ? 'n/a' : '$' + fmtN(p);
export const big = (x) => x == null ? 'n/a' : x >= 1e12 ? '$' + (x / 1e12).toFixed(2) + 'T' : x >= 1e9 ? '$' + (x / 1e9).toFixed(2) + 'B' : x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + 'M' : '$' + Math.round(x).toLocaleString('en-US');
export const TREND = { 2: 'Strongly bullish', 1: 'Moderately bullish', 0: 'Neutral', '-1': 'Moderately bearish', '-2': 'Strongly bearish' };

// ---------- one timeframe ----------
export function frame(r) {
  if (!r || r.length < 60) return null;
  const c = r.map((x) => x[C]), last = c.length - 1, price = c[last];
  const e9 = ema(c, 9), e20 = ema(c, 20), e50 = ema(c, 50), e200 = ema(c, 200);
  const R = rsi(c), M = macd(c);
  const bbAt = (i) => { const m = sma(c, 20, i); const s = Math.sqrt(c.slice(i - 19, i + 1).reduce((a, x) => a + (x - m) ** 2, 0) / 20); return { m, s }; };
  const { m: mid, s: sd } = bbAt(last);
  const widths = []; for (let i = Math.max(19, c.length - 120); i < c.length; i++) { const b = bbAt(i); widths.push(4 * b.s / b.m); }
  const width = 4 * sd / mid, widthPct = widths.filter((x) => x <= width).length / widths.length * 100;
  const vw = (() => { let pv = 0, v = 0; for (const x of r.slice(-20)) { const tp = (x[H] + x[L] + x[C]) / 3; pv += tp * x[5]; v += x[5]; } return v ? pv / v : null; })();
  const sw = swings(r, r.length > 200 ? 5 : 3);
  const Hs = sw.highs.slice(-2), Ls = sw.lows.slice(-2);
  let st = { label: 'not enough swing points', score: 0 };
  if (Hs.length === 2 && Ls.length === 2) {
    const hh = Hs[1].p > Hs[0].p, hl = Ls[1].p > Ls[0].p, broke = price < Ls[1].p * 0.99, breakUp = price > Hs[1].p * 1.01;
    if (broke) st = { label: 'breakdown below the last swing low (lower low)', score: -1, broke: true };
    else if (hh && hl) st = { label: 'higher highs and higher lows', score: 1 };
    else if (!hh && !hl) st = breakUp ? { label: 'broke above the last lower high (possible reversal)', score: 0 } : { label: 'lower highs and lower lows', score: -1 };
    else st = { label: hh ? 'higher high but lower low (range/mixed)' : 'higher low but lower high (consolidating)', score: 0 };
  }
  let div = null; const minI = last - 60;
  if (Ls.length === 2 && Ls[0].i > minI && Ls[1].p < Ls[0].p && R[Ls[1].i] > R[Ls[0].i] + 2) div = 'bullish';
  if (Hs.length === 2 && Hs[0].i > minI && Hs[1].p > Hs[0].p && R[Hs[1].i] < R[Hs[0].i] - 2) div = 'bearish';
  const cross = (a, b, n) => { for (let i = last; i > last - n && i > 0; i--) { if (a[i] == null || b[i] == null || a[i - 1] == null || b[i - 1] == null) break; if (a[i] > b[i] && a[i - 1] <= b[i - 1]) return 'bull'; if (a[i] < b[i] && a[i - 1] >= b[i - 1]) return 'bear'; } return null; };
  const q = r.map((x) => x[QV]);
  let up = 0, dn = 0; for (let i = last - 19; i <= last; i++) if (i > 0) (c[i] >= c[i - 1] ? (up += q[i]) : (dn += q[i]));
  const hi20 = Math.max(...r.slice(-21, -1).map((x) => x[H])), lo20 = Math.min(...r.slice(-21, -1).map((x) => x[L]));
  let ts = 0;
  if (e200[last] != null) { ts += price > e200[last] ? 1 : -1; ts += e50[last] > e200[last] ? 1 : -1; }
  ts += price > e50[last] ? 1 : -1; ts += e9[last] > e20[last] ? 0.5 : -0.5; ts += st.score; ts += M.hist[last] > 0 ? 0.5 : -0.5;
  const trend = ts >= 3 ? 2 : ts >= 1 ? 1 : ts > -1 ? 0 : ts > -3 ? -1 : -2;
  return {
    price, t: r[last][T], n: r.length, e9: e9[last], e20: e20[last], e50: e50[last], e200: e200[last],
    rsi: R[last], rsi5: R[last - 5], hist: M.hist[last], histPrev: M.hist[last - 1],
    macdCross: cross(M.line, M.sig, 3), maCross: cross(e50, e200, 20),
    bb: { up: mid + 2 * sd, mid, lo: mid - 2 * sd, pctB: (price - (mid - 2 * sd)) / (4 * sd || 1), widthPct },
    vwap: vw, atr: atr(r), st, div, trend, trendScore: ts,
    volRatio: sma(q, 5) / (sma(q, 20, last - 5) || 1), upDown: dn ? up / dn : up ? 9 : 1,
    breakout: price > hi20, breakdown: price < lo20, hi20, lo20, sw,
    ch: (n) => pct(price, c[Math.max(0, last - n)]),
  };
}

// ---------- order book ----------
export function liquidity(book, orderUsd = 1000) {
  if (!book?.bids?.length || !book?.asks?.length) return null;
  const bid = book.bids[0][0], ask = book.asks[0][0], mid = (bid + ask) / 2;
  const depth = (side, lim) => side.filter(([p]) => Math.abs(p / mid - 1) <= lim).reduce((a, [p, q]) => a + p * q, 0);
  let left = orderUsd, cost = 0, qty = 0;
  for (const [p, q] of book.asks) { const take = Math.min(left, p * q); cost += take; qty += take / p; left -= take; if (left <= 0) break; }
  return { bid, ask, mid, spreadPct: (ask - bid) / mid * 100, bidDepth2: depth(book.bids, 0.02), askDepth2: depth(book.asks, 0.02), slipPct: left > 0 ? null : pct(cost / qty, ask), orderUsd };
}

// ---------- levels ----------
export function levels(d, w, price) {
  const sup = [], res = [];
  const put = (p, why) => { if (p != null && isFinite(p)) (p < price ? sup : res).push({ p, why }); };
  if (d) {
    d.sw.lows.forEach((x) => put(x.p, x.p < price ? 'daily swing low' : 'old daily support, now resistance'));
    d.sw.highs.forEach((x) => put(x.p, x.p > price ? 'daily swing high' : 'old daily resistance, now support'));
    put(d.e50, 'daily EMA 50'); put(d.e200, 'daily EMA 200');
    put(d.lo20, '20-day low'); put(d.hi20, '20-day high');
  }
  if (w) { w.sw.lows.forEach((x) => put(x.p, 'weekly swing low')); w.sw.highs.forEach((x) => put(x.p, 'weekly swing high')); put(w.e50, 'weekly EMA 50'); }
  const dd = (arr, desc) => { arr.sort((a, b) => desc ? b.p - a.p : a.p - b.p); const out = []; for (const x of arr) if (Math.abs(x.p / price - 1) > 0.003 && !out.some((y) => Math.abs(y.p / x.p - 1) < 0.015)) out.push(x); return out.slice(0, 4); };
  return { support: dd(sup, true), resistance: dd(res, false) };
}

// ---------- news scan (keyword rules, no AI) ----------
const NEG = /\b(hack(ed|s)?|exploit(ed|s)?|drain(ed)?|stolen|breach|delist(ed|s|ing)?|halt(s|ed)? (withdrawals|trading)|insolven\w*|bankrupt\w*|rug ?pull|lawsuit|sues|sued|charged|charges|indict\w*|ban(s|ned)?|crackdown|outage|vulnerab\w*|depeg\w*|liquidat\w*|sell-?off|plunge[sd]?|crash(es|ed)?|outflows?)\b/i;
const UNLOCK = /\b(token )?unlock(s|ed)?\b|\bvesting\b/i;
const POS = /\b(approv(al|ed|es)|etf inflows?|inflows?|partnership|partners with|adopt(s|ion|ed)|upgrade|launch(es|ed)?|record high|all-time high|rall(y|ies|ied)|surge[sd]?|accumulat\w*|integrat\w*)\b/i;
export function scanNews(news, now = Date.now()) {
  if (!news) return null;
  const items = news.items.map((x) => {
    const t = x.title + ' ' + x.text, neg = NEG.test(x.title), unlock = UNLOCK.test(t), pos = !neg && POS.test(x.title);
    return { ...x, tag: neg ? 'negative' : unlock ? 'unlock' : pos ? 'positive' : 'neutral', fresh: now - x.ts < 72 * 3600e3 };
  });
  const c = (tag, fresh) => items.filter((x) => x.tag === tag && (!fresh || x.fresh)).length;
  return { items, feedsOk: news.feedsOk, feedsTotal: news.feedsTotal, neg72: c('negative', true), unlock: c('unlock'), pos: c('positive'), neg: c('negative') };
}

// ---------- full analysis ----------
// D: payload from /api/data; ctx: { now, events, flags: {badNews}, orderUsd }
export function analyze(D, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const order = ['5m', '15m', '1h', '4h', '1d', '1w'];
  const F = {}; for (const tf of order) F[tf] = frame(D.tf?.[tf]);
  const d = F['1d'], w = F['1w'];
  const btcD = D.sym === 'BTC' ? d : frame(D.btc?.['1d']), btcW = D.sym === 'BTC' ? w : frame(D.btc?.['1w']);
  const price = D.ticker?.last ?? F['5m']?.price ?? d?.price;
  const liq = liquidity(D.book, ctx.orderUsd || 1000);
  const coin = D.coin, fng = D.fng?.[0]?.value ?? null, fr = D.funding?.rate ?? null;
  const news = scanNews(D.news, now);
  const missing = [], warn = [], conflicts = [];

  // ---- verification ----
  const lastBar = D.tf?.['1h']?.at(-1)?.[T] ?? D.tf?.['1d']?.at(-1)?.[T];
  const ageMin = lastBar ? (now - lastBar) / 60e3 : Infinity;
  const xcheck = coin?.price && price ? Math.abs(pct(price, coin.price)) : null;
  const insufficient = [];
  if (!d) insufficient.push('no daily price history');
  else if (d.n < 200) insufficient.push(`only ${d.n} days of history (EMA 200 needs 200)`);
  if (!price) insufficient.push('no live price');
  if (ageMin > 180) insufficient.push('price data is more than 3 hours old');
  if (xcheck != null && xcheck > 3) insufficient.push(`Binance and CoinGecko prices disagree by ${xcheck.toFixed(1)}%`);
  const quality = insufficient.length ? 'Insufficient' : (D.ticker && D.book && F['1h'] && F['4h'] && coin && xcheck != null && xcheck <= 1 && D.funding) ? 'Verified' : 'Partially verified';
  if (xcheck == null) missing.push('independent price cross-check (CoinGecko unavailable)');
  if (!liq) missing.push('order book depth and spread');
  if (!D.funding) missing.push('funding rate');
  if (fng == null) missing.push('Fear & Greed index');
  if (!coin) missing.push('fundamentals (supply, rank, developer activity)');
  for (const tf of ['5m', '15m', '1h', '4h', '1w']) if (!F[tf]) missing.push(`${tf} chart`);
  if (!news) missing.push('news headlines');
  missing.push('on-chain data (exchange flows, whales, active addresses)', 'social media sentiment', 'token unlock calendar');

  const ev = (ctx.events || []).map((e) => ({ ...e, ms: Date.parse(e.at) })).filter((e) => e.ms > now - 6 * 3600e3).sort((a, b) => a.ms - b.ms)[0];
  const hoursTo = ev ? (ev.ms - now) / 3600e3 : null;

  // ---- levels & plan ----
  const lv = levels(d, w, price);
  const A = d?.atr ?? price * 0.03;
  const sup = lv.support[0]?.p;
  let stop = sup != null ? sup - 0.5 * A : price - 2 * A;
  if (price - stop > 3 * A) stop = price - 2 * A;
  if (price - stop < A) stop = price - A;
  const risk = price - stop;
  const tps = lv.resistance.filter((x) => x.p > price + A).slice(0, 3).map((x) => ({ p: x.p, why: x.why }));
  for (const m of [2, 3, 4]) if (tps.length < 3 && !tps.some((t) => t.p >= price + m * risk * 0.95)) tps.push({ p: price + m * risk, why: `${m}R projection (no clear resistance)` });
  tps.sort((a, b) => a.p - b.p); tps.length = Math.min(tps.length, 3);
  const cost = 2 * FEE + (liq ? liq.spreadPct / 100 + Math.max(0, liq.slipPct || 0) / 100 * 2 : 0.002);
  const rr = (tp) => (tp - price - price * cost) / (risk + price * cost);
  const plan = { entry: price, entryLo: Math.max(stop + 0.5 * risk, price - 0.5 * A), stop, tps: tps.map((t) => ({ ...t, rr: rr(t.p), upPct: pct(t.p, price) })), rr: tps[0] ? rr(tps[0].p) : 0, downPct: pct(stop, price), costPct: cost * 100, atr: A };

  // ---- scoring (weights from the spec) ----
  const cats = [];
  const cat = (name, max, items) => cats.push({ name, max, pts: Math.min(max, items.reduce((a, x) => a + x.pts, 0)), items });
  const it = (label, pts, max, evd, ok = true) => ({ label, pts: ok ? Math.max(0, Math.min(max, pts)) : 0, max, ev: ok ? evd : 'Not retrieved', missing: !ok });
  const res0 = lv.resistance[0];
  cat('Market structure', 20, [
    it('Daily swing structure', d ? (d.st.score > 0 ? 8 : d.st.score === 0 ? 4 : 0) : 0, 8, d?.st.label, !!d),
    it('Daily price vs EMA 50 / EMA 200', d ? (d.e200 != null && d.price > d.e200 ? 3 : 0) + (d.e200 != null && d.e50 > d.e200 ? 2 : 0) + (d.price > d.e50 ? 1 : 0) : 0, 6, d && `price ${usd(d.price)}, EMA50 ${usd(d.e50)}, EMA200 ${usd(d.e200)}${d.maCross ? ` (${d.maCross === 'bull' ? 'golden' : 'death'} cross in the last 20 days)` : ''}`, !!d),
    it('Weekly trend', w ? (w.trend >= 1 ? 3 : w.trend === 0 ? 1.5 : 0) : 0, 3, w && TREND[w.trend], !!w),
    it('Room to nearest resistance', res0 ? (res0.p - price >= 2 * A ? 3 : res0.p - price >= A ? 1.5 : 0) : 3, 3, res0 ? `${usd(res0.p)} (${res0.why}) is ${((res0.p - price) / A).toFixed(1)} ATR away` : 'no resistance overhead', !!d),
  ]);
  const rsiUp = d && d.rsi > d.rsi5;
  cat('Technical indicators', 15, [
    it('RSI 14 (daily)', !d ? 0 : d.rsi > 75 ? 0 : d.rsi >= 40 && d.rsi <= 60 ? (rsiUp ? 4 : 2) : d.rsi > 60 ? (rsiUp ? 3 : 1) : d.rsi >= 30 ? (rsiUp ? (d.div === 'bullish' ? 3 : 2) : 0) : (d.div === 'bullish' && rsiUp ? 2 : 0), 4,
      d && `RSI ${d.rsi.toFixed(1)}, ${rsiUp ? 'rising' : 'falling'} (5 days ago ${d.rsi5.toFixed(1)})${d.div ? `; ${d.div} divergence` : ''}`, !!d),
    it('MACD (daily)', !d ? 0 : d.macdCross === 'bull' ? 4 : d.hist > 0 ? (d.hist > d.histPrev ? 4 : 2) : (d.hist > d.histPrev ? 1.5 : 0), 4,
      d && `histogram ${d.hist > 0 ? 'positive' : 'negative'} and ${d.hist > d.histPrev ? 'rising' : 'falling'}${d.macdCross ? `; ${d.macdCross === 'bull' ? 'bullish' : 'bearish'} crossover` : ''}`, !!d),
    it('EMA 9 / 20 / 50 alignment', !d ? 0 : d.e9 > d.e20 && d.e20 > d.e50 ? 3 : d.e9 > d.e20 ? 1.5 : 0, 3, d && `EMA9 ${usd(d.e9)}, EMA20 ${usd(d.e20)}, EMA50 ${usd(d.e50)}`, !!d),
    it('Bollinger Bands (20, 2)', !d ? 0 : d.bb.pctB > 1 ? 0.5 : d.bb.pctB >= 0.5 ? 2 : d.bb.widthPct < 20 && d.price > d.bb.mid ? 2 : 0, 2,
      d && `%B ${d.bb.pctB.toFixed(2)}; width in percentile ${d.bb.widthPct.toFixed(0)} of the last 120 days (${d.bb.widthPct < 20 ? 'contraction' : d.bb.widthPct > 80 ? 'expansion' : 'normal'})`, !!d),
    it('VWAP (20-day)', !d || d.vwap == null ? 0 : d.price > d.vwap ? 2 : 0, 2, d?.vwap && `price ${d.price > d.vwap ? 'above' : 'below'} VWAP ${usd(d.vwap)}`, !!d?.vwap),
  ]);
  const depth2 = liq ? liq.bidDepth2 + liq.askDepth2 : null;
  cat('Volume and liquidity', 15, [
    it('Buying vs selling volume (20 days)', d ? (d.upDown >= 1.2 ? 4 : d.upDown >= 0.9 ? 2 : 0) : 0, 4, d && `up-day volume is ${d.upDown.toFixed(2)}x down-day volume`, !!d),
    it('Breakout volume confirmation', !d ? 0 : d.breakout ? (d.volRatio > 1.2 ? 3 : 0) : 1, 3, d && (d.breakout ? `20-day breakout on ${(d.volRatio * 100).toFixed(0)}% of normal volume${d.volRatio > 1.2 ? '' : ' (unconfirmed: possible fake breakout)'}` : `no breakout; recent volume ${(d.volRatio * 100).toFixed(0)}% of average`), !!d),
    it('Bid/ask spread', liq ? (liq.spreadPct < 0.05 ? 3 : liq.spreadPct < 0.2 ? 1.5 : 0) : 0, 3, liq && `${liq.spreadPct.toFixed(3)}%`, !!liq),
    it('Order book depth within ±2%', liq ? (depth2 > 5e6 ? 5 : depth2 > 1e6 ? 3 : depth2 > 2e5 ? 1 : 0) : 0, 5, liq && `${big(depth2)} (bids ${big(liq.bidDepth2)}, asks ${big(liq.askDepth2)}); 24h volume ${big(D.ticker?.quoteVolume24h)}`, !!liq),
  ]);
  const supplyRatio = coin ? (coin.max ? coin.circulating / coin.max : coin.total ? coin.circulating / coin.total : null) : null;
  cat('Fundamentals', 10, [
    it('Market-cap rank', coin?.rank ? (coin.rank <= 20 ? 3 : coin.rank <= 100 ? 2 : coin.rank <= 300 ? 1 : 0) : 0, 3, coin?.rank && `#${coin.rank}, market cap ${big(coin.marketCap)}`, !!coin?.rank),
    it('Supply already circulating', supplyRatio == null ? 0 : !coin.max ? (supplyRatio >= 0.9 ? 2 : 1) : supplyRatio >= 0.9 ? 3 : supplyRatio >= 0.7 ? 2 : supplyRatio >= 0.5 ? 1 : 0, 3, supplyRatio != null && `${(supplyRatio * 100).toFixed(0)}% of ${coin.max ? 'max' : 'total'} supply circulating${coin.max ? '' : ' (no max supply)'}`, supplyRatio != null),
    it('Developer activity (GitHub, 4 weeks)', coin?.commits4w == null ? 0 : coin.commits4w > 20 ? 2 : coin.commits4w > 0 ? 1 : 0, 2, coin?.commits4w != null && `${coin.commits4w} commits`, coin?.commits4w != null),
    it('Exchange availability', D.ticker ? 2 : 0, 2, D.ticker && `trades on Binance spot (${D.sym}/USDT)`, !!D.ticker),
  ]);
  cat('On-chain intelligence', 10, [it('Exchange flows, whale activity, active addresses', 0, 10, '', false)]);
  const stab = d && d.price > d.e9 && d.ch(7) > -3 && rsiUp;
  const newsPts = !news ? 0 : news.neg72 ? 0 : !news.items.length ? 1 : news.neg > news.pos ? 1 : news.pos > news.neg ? 3 : 2;
  const newsEv = news && (news.items.length ? `${news.items.length} headlines in 7 days from ${news.feedsOk}/${news.feedsTotal} feeds: ${news.pos} positive, ${news.neg} negative (${news.neg72} in the last 72h), ${news.unlock} about unlocks` : `no ${D.sym} headlines in 7 days across ${news.feedsOk} feeds`);
  cat('Market sentiment', 10, [
    it('Fear & Greed index', fng == null ? 0 : fng >= 75 ? 0 : fng >= 56 ? 1.5 : fng >= 46 ? 2.5 : stab ? (fng <= 25 ? 4 : 3) : 1.5, 4, fng != null && `${fng} (${D.fng[0].label})${stab ? ', price stabilising' : ', price not yet stabilising'}`, fng != null),
    it('Perpetual funding rate', fr == null ? 0 : fr > 0.0005 ? 0 : fr > 0.0003 ? 0.5 : fr > 0.0001 ? 2 : fr >= 0 ? 3 : stab ? 2.5 : 1.5, 3, fr != null && `${(fr * 100).toFixed(4)}% per 8h (${D.funding.src})`, fr != null),
    it('News scan (keyword rules)', newsPts, 3, newsEv, !!news),
  ]);
  cat('Bitcoin and macro', 10, [
    it('Bitcoin daily trend', btcD ? (btcD.trend >= 2 ? 4 : btcD.trend === 1 ? 3 : btcD.trend === 0 ? 1.5 : 0) : 0, 4, btcD && `${TREND[btcD.trend]}; BTC ${usd(btcD.price)} vs EMA200 ${usd(btcD.e200)}`, !!btcD),
    it('Bitcoin weekly trend', btcW ? (btcW.trend >= 1 ? 2 : btcW.trend === 0 ? 1 : 0) : 0, 2, btcW && TREND[btcW.trend], !!btcW),
    it('Total crypto market cap (24h)', D.global?.capChange24h == null ? 0 : D.global.capChange24h >= 0 ? 1 : 0, 1, D.global && `${big(D.global.totalCap)}, ${D.global.capChange24h?.toFixed(1)}% in 24h; BTC dominance ${D.global.btcDominance?.toFixed(1)}%`, !!D.global),
    it('US CPI / Fed calendar', hoursTo == null ? 3 : hoursTo < 48 ? 0 : hoursTo < 120 ? 1.5 : 3, 3, ev ? `${ev.name} in ${hoursTo < 48 ? Math.max(0, Math.round(hoursTo)) + ' hours' : Math.round(hoursTo / 24) + ' days'}` : 'no event in calendar'),
  ]);
  cat('Risk to reward', 10, [it('Net reward:risk to TP1 (after fees and slippage)', plan.rr >= 3 ? 10 : plan.rr >= 2 ? 7 : plan.rr >= 1.5 ? 4 : plan.rr >= 1 ? 2 : 0, 10, `${plan.rr.toFixed(2)} : 1 (entry ${usd(price)}, stop ${usd(stop)}, TP1 ${usd(tps[0]?.p)})`, !!d)]);
  const score = Math.round(cats.reduce((a, c) => a + c.pts, 0));
  const band = score >= 85 ? 'Strong setup' : score >= 70 ? 'Favourable setup' : score >= 55 ? 'Mixed setup' : score >= 40 ? 'Weak setup' : 'Unfavourable setup';

  // ---- multi-timeframe ----
  if (d) for (const tf of order) { const f = F[tf]; if (!f || tf === '1d') continue; if (Math.sign(f.trend) && Math.sign(d.trend) && Math.sign(f.trend) !== Math.sign(d.trend)) conflicts.push(`${tf} chart is ${TREND[f.trend].toLowerCase()} while the daily is ${TREND[d.trend].toLowerCase()}`); }
  const agree = ['1h', '4h', '1w'].filter((tf) => F[tf] && d && Math.sign(F[tf].trend) === Math.sign(d.trend)).length;

  // ---- critical risks & small caps ----
  const meme = !!coin?.categories?.some((c) => /meme/i.test(c));
  const small = !coin?.rank || coin.rank > 200;
  const critical = [];
  if (liq && depth2 < 5e4) critical.push(`order book within ±2% holds only ${big(depth2)}`);
  if (D.ticker && D.ticker.quoteVolume24h < 5e5) critical.push(`24h volume only ${big(D.ticker.quoteVolume24h)}`);
  if (d && d.ch(7) > 100 && small) critical.push(`up ${d.ch(7).toFixed(0)}% in 7 days on a small-cap coin (pump-and-dump pattern)`);
  if (ctx.flags?.badNews) critical.push('you flagged a hack, delisting, large unlock or broken project');

  // ---- new-money verdict ----
  const gates = [];
  if (d && d.trend < 1) gates.push(`daily trend is ${TREND[d.trend].toLowerCase()}`);
  if (w && w.trend < 0) gates.push(`weekly trend is ${TREND[w.trend].toLowerCase()}`);
  if (btcD && btcD.trend < 0) gates.push(`Bitcoin is ${TREND[btcD.trend].toLowerCase()} on the daily`);
  if (F['4h'] && F['4h'].trend < 0) gates.push('the 4h trend is against the entry');
  if (d && d.rsi > 75) gates.push(`daily RSI ${d.rsi.toFixed(0)} is overheated`);
  if (d && (d.ch(7) > 30 || d.ch(1) > 15)) gates.push(`vertical move (${d.ch(1).toFixed(0)}% in 24h, ${d.ch(7).toFixed(0)}% in 7 days): no chasing`);
  if (plan.rr < 2) gates.push(`net reward:risk ${plan.rr.toFixed(1)}:1 is below 2:1`);
  if (hoursTo != null && hoursTo < 48) gates.push(`${ev.name} is less than 48 hours away`);
  if (d && d.breakout && d.volRatio <= 1.2) gates.push('the breakout lacks volume confirmation');
  if (meme || small) gates.push(`${meme ? 'memecoin' : 'small-cap'}: contract, liquidity lock and holder concentration cannot be verified here`);
  if (news?.neg72) gates.push(`${news.neg72} negative headline${news.neg72 > 1 ? 's' : ''} in the last 72 hours: read ${news.neg72 > 1 ? 'them' : 'it'} first`);
  if (score < 70) gates.push(`score ${score}/100 is below 70`);

  let verdict;
  if (insufficient.length) verdict = 'INSUFFICIENT DATA';
  else if (critical.length) verdict = 'AVOID — CRITICAL RISK DETECTED';
  else if (!gates.length) verdict = score >= 85 && quality === 'Verified' && ['1h', '4h', '1d', '1w'].every((tf) => F[tf]?.trend >= 1) ? 'STRONG BUY' : 'BUY';
  else if (score < 40 && d && d.trend <= -1) verdict = 'AVOID';
  else verdict = 'WAIT';

  // ---- holder verdict ----
  let holder, holderWhy;
  const brokeDown = d && d.st.score < 0 && d.price < d.e50 && d.upDown < 1;
  if (critical.length) { holder = 'EMERGENCY EXIT'; holderWhy = 'Critical risk: ' + critical.join('; ') + '.'; }
  else if (brokeDown || (d && btcD && d.trend === -2 && btcD.trend === -2)) { holder = 'SELL'; holderWhy = `Structure has broken (${d.st.label}), price is below the daily EMA 50${d.upDown < 1 ? ' and selling volume outweighs buying' : ''}${btcD?.trend === -2 ? ', with Bitcoin also strongly bearish' : ''}. The holding thesis is invalid until price reclaims ${usd(d.e50)}.`; }
  else if (d && (d.rsi > 80 || d.price > d.e50 * 1.4 || (d.div === 'bearish' && d.rsi > 70) || (fr != null && fr > 0.0005))) { holder = 'PARTIAL SELL'; holderWhy = 'Signs of euphoria (overheated RSI, far above the EMA 50, bearish divergence or crowded funding). Take part of the profit and trail a stop on the rest.'; }
  else if (d && d.trend >= 1 && d.price > d.e20 * 1.08) { holder = 'TRAILING STOP'; holderWhy = `Uptrend intact but stretched. Trail a stop under ${usd(Math.max(d.e20, sup ?? 0))} to protect gains.`; }
  else { holder = 'HOLD'; holderWhy = d ? `No sell trigger has fired. A daily close below ${usd(sup ?? stop)} on rising volume, or a lower low below the EMA 50 at ${usd(d.e50)}, would trigger SELL.` : 'Not enough data.'; }

  const confidence = quality === 'Insufficient' ? 'Low' : quality === 'Verified' && agree >= 2 && conflicts.length <= 2 ? 'High' : agree >= 1 ? 'Moderate' : 'Low';
  const condition = !d ? 'Unknown' : d.trend > 0 ? 'Bullish' : d.trend < 0 ? 'Bearish' : 'Neutral';

  // ---- explanation ----
  const all = cats.flatMap((c) => c.items.map((x) => ({ ...x, cat: c.name })));
  const reasons = all.filter((x) => !x.missing && x.pts >= x.max * 0.7).sort((a, b) => b.pts / b.max - a.pts / a.max).slice(0, 6).map((x) => `${x.label}: ${x.ev}`);
  const negatives = all.filter((x) => !x.missing && x.pts <= x.max * 0.25).map((x) => `${x.label}: ${x.ev}`);
  warn.push(...critical, ...negatives, ...conflicts);
  if (news) news.items.filter((x) => x.tag === 'negative' && x.fresh).slice(0, 3).forEach((x) => warn.push(`Negative headline (${x.src}): ${x.title}`));
  if (news?.unlock) warn.push(`${news.unlock} headline${news.unlock > 1 ? 's' : ''} mention token unlocks or vesting`);
  warn.push('Token unlock schedule not retrieved: check tokenomist.ai before trading');
  if (meme || small) warn.push('Memecoin/small-cap checks NOT verified: contract ownership, mint/freeze rights, liquidity lock, holder concentration, buy/sell tax');

  const change = [];
  if (insufficient.length) change.push('Fresh, complete data: ' + insufficient.join('; '));
  if (btcD && btcD.trend < 0) change.push(`Bitcoin reclaims its daily EMA 200 (${usd(btcD.e200)}) and makes a higher low`);
  if (d && d.trend < 1) change.push(`${D.sym} closes above ${usd(res0?.p ?? d.e50)} on rising volume and forms a higher low`);
  if (d && d.e200 != null && d.price < d.e200 && D.sym !== 'BTC') change.push(`${D.sym} closes back above its daily EMA 200 at ${usd(d.e200)}`);
  if (d && d.rsi < 40) change.push(`Daily RSI recovers into 40–60 and keeps rising (now ${d.rsi.toFixed(0)})`);
  if (d && d.rsi > 75) change.push('RSI cools below 65 on a pullback to support');
  if (plan.rr < 2 && sup) change.push(`A pullback towards ${usd(sup)} would lift reward:risk to 2:1 or better`);
  if (hoursTo != null && hoursTo < 120) change.push(`${ev.name} passes without a breakdown`);
  if (verdict.includes('BUY')) change.push(`Turns to WAIT on a daily close below ${usd(sup ?? stop)} or if Bitcoin loses its daily EMA 50 (${usd(btcD?.e50)})`);

  let explain;
  if (verdict === 'INSUFFICIENT DATA') explain = `No verdict: ${insufficient.join('; ')}. The engine does not guess.`;
  else if (verdict.startsWith('AVOID —')) explain = `Critical risk overrides the score: ${critical.join('; ')}.`;
  else if (verdict.includes('BUY')) explain = `${D.sym} scores ${score}/100 (${band.toLowerCase()}) and passes every hard rule: trend, Bitcoin, volume, entry location and at least 2:1 net reward:risk. Enter in parts inside the entry zone; the trade is wrong below ${usd(stop)}.`;
  else explain = `${score}/100 (${band.toLowerCase()}). Not a buy because ${gates.slice(0, 3).join('; ')}. ${verdict === 'AVOID' ? 'Most of the evidence is unfavourable: stay out.' : 'Wait for the conditions below; a missed trade costs nothing.'}`;

  return {
    sym: D.sym, name: coin?.name || D.sym, price, at: D.at, ageMin, quality, insufficient, missing: [...new Set(missing)], xcheck,
    verdict, holder, holderWhy, confidence, condition, score, band, cats, gates, critical, conflicts, reasons, warn: [...new Set(warn)], change, explain,
    plan, levels: lv, liq,
    frames: Object.fromEntries(order.map((tf) => [tf, F[tf] && { trend: F[tf].trend, rsi: F[tf].rsi, histPos: F[tf].hist > 0, histUp: F[tf].hist > F[tf].histPrev, aboveE50: F[tf].price > F[tf].e50, aboveE200: F[tf].e200 == null ? null : F[tf].price > F[tf].e200, st: F[tf].st.label, div: F[tf].div }])),
    d: d && { e9: d.e9, e20: d.e20, e50: d.e50, e200: d.e200, rsi: d.rsi, atr: d.atr, vwap: d.vwap, bb: d.bb, ch1: d.ch(1), ch7: d.ch(7), ch30: d.ch(30) },
    event: ev ? { name: ev.name, at: ev.at, hours: hoursTo } : null, news, fng, funding: fr, global: D.global, coin, meme, small,
  };
}

// ---------- required verdict format ----------
export function report(a) {
  const ts = new Date(a.at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const buy = a.verdict.includes('BUY');
  return [
    'ASSET:', `${a.name} (${a.sym}/USDT, Binance spot)`,
    'CURRENT PRICE:', `${usd(a.price)} at ${ts}${a.xcheck != null ? ` (CoinGecko cross-check: ${a.xcheck.toFixed(2)}% apart)` : ' (not cross-checked)'}`,
    'FINAL VERDICT:', `${a.verdict}   |   If you already hold: ${a.holder}`,
    'CONFIDENCE:', a.confidence,
    'ANALYTICAL SCORE:', `${a.score}/100 (${a.band}). ${a.cats.map((c) => `${c.name} ${+c.pts.toFixed(1)}/${c.max}`).join(', ')}`,
    'MARKET CONDITION:', `${a.condition} (daily ${TREND[a.frames['1d']?.trend] ?? 'n/a'}, weekly ${TREND[a.frames['1w']?.trend] ?? 'n/a'})`,
    'ENTRY ZONE:', buy ? `${usd(a.plan.entryLo)} – ${usd(a.plan.entry)}` : 'Not recommended',
    'STOP-LOSS:', buy ? `${usd(a.plan.stop)} (${a.plan.downPct.toFixed(1)}%)` : `Not applicable (reference invalidation level ${usd(a.plan.stop)})`,
    'TAKE-PROFIT:', ...a.plan.tps.map((t, i) => `* TP${i + 1}: ${usd(t.p)} (+${t.upPct.toFixed(1)}%, ${t.why}, net R:R ${t.rr.toFixed(2)})`),
    'RISK-TO-REWARD:', `${a.plan.rr.toFixed(2)} : 1 to TP1, after ${a.plan.costPct.toFixed(2)}% round-trip fees and slippage`,
    'KEY REASONS:', ...(a.reasons.length ? a.reasons : ['No category scored strongly.']).map((x) => '* ' + x),
    'WARNING SIGNS:', ...a.warn.slice(0, 10).map((x) => '* ' + x),
    'NEWS SCAN (last 7 days, keyword rules):', ...(!a.news ? ['* No news feed reachable.'] : !a.news.items.length ? ['* No headlines about this coin.'] : a.news.items.slice(0, 8).map((x) => `* [${x.tag}] ${x.title} (${x.src})`)),
    'WHAT COULD CHANGE THIS VERDICT:', ...a.change.map((x) => '* ' + x),
    'DATA QUALITY:', `${a.quality}. Not retrieved: ${a.missing.join('; ')}`,
    'DATA TIMESTAMP:', `${ts}; latest candle opened ${Math.round(a.ageMin)} min earlier`,
    'FINAL EXPLANATION:', `${a.explain} Holder view (${a.holder}): ${a.holderWhy} The score is an analytical assessment, not a probability of profit. Education, not financial advice.`,
  ].join('\n');
}
