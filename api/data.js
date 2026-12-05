// Fetches raw market data server-side (no keys needed) so the browser avoids CORS and geo blocks.

const COINS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'];
const KRAKEN = { BTC: 'XBTUSD', ETH: 'ETHUSD', SOL: 'SOLUSD', XRP: 'XRPUSD' };

async function j(url, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'market-verdict/1.0' } });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function candles(sym) {
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com']) {
    try {
      const k = await j(`${host}/api/v3/klines?symbol=${sym}USDT&interval=1d&limit=400`);
      return { src: 'Binance spot ' + sym + '/USDT', rows: k.map((x) => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5], qv: +x[7] })) };
    } catch (e) { /* try next */ }
  }
  if (KRAKEN[sym]) {
    const k = await j(`https://api.kraken.com/0/public/OHLC?pair=${KRAKEN[sym]}&interval=1440`);
    const rows = Object.values(k.result).find(Array.isArray);
    return { src: 'Kraken ' + sym + '/USD', rows: rows.map((x) => ({ t: x[0] * 1000, o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[6], qv: +x[6] * +x[5] })) };
  }
  throw new Error('no candle source for ' + sym);
}

async function ticker(sym) {
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try { const t = await j(`${host}/api/v3/ticker/24hr?symbol=${sym}USDT`); return { quoteVolume24h: +t.quoteVolume, last: +t.lastPrice }; } catch (e) {}
  }
  return null;
}

async function funding(sym) {
  try { const f = await j(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${sym}USDT`); return { rate: +f.lastFundingRate, src: 'Binance futures' }; } catch (e) {}
  try { const f = await j(`https://www.okx.com/api/v5/public/funding-rate?instId=${sym}-USDT-SWAP`); return { rate: +f.data[0].fundingRate, src: 'OKX perpetual' }; } catch (e) {}
  try { const f = await j(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${sym}USDT`); return { rate: +f.result.list[0].fundingRate, src: 'Bybit perpetual' }; } catch (e) {}
  return null;
}

export default async function handler(req, res) {
  const out = { at: Date.now(), coins: {}, errors: [], aiEnabled: !!process.env.ANTHROPIC_API_KEY };
  const [fng] = await Promise.all([
    j('https://api.alternative.me/fng/?limit=30').then((d) => d.data.map((x) => ({ value: +x.value, label: x.value_classification, ts: +x.timestamp * 1000 }))).catch((e) => { out.errors.push('Fear & Greed: ' + e.message); return null; }),
    ...COINS.map(async (sym) => {
      try {
        const [c, t, f] = await Promise.all([candles(sym), ticker(sym), funding(sym)]);
        out.coins[sym] = { candles: c.rows, src: c.src, ticker: t, funding: f };
      } catch (e) { out.errors.push(sym + ': ' + e.message); }
    }),
  ]);
  out.fng = fng;
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  res.status(200).json(out);
}
