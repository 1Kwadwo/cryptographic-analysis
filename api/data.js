// Fetches raw market data server-side (no keys needed) so the browser avoids CORS and geo blocks.
// GET /api/data?sym=ETH  -> candles on 6 timeframes, order book, ticker, funding, Fear & Greed,
// global market (BTC dominance, total cap), coin fundamentals (CoinGecko), and BTC context.

const TFS = { '5m': 300, '15m': 300, '1h': 300, '4h': 300, '1d': 400, '1w': 300 };
const GECKO = { BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', BNB: 'binancecoin', XRP: 'ripple', DOGE: 'dogecoin', ADA: 'cardano', TRX: 'tron', LINK: 'chainlink', AVAX: 'avalanche-2', TON: 'the-open-network', DOT: 'polkadot', LTC: 'litecoin', SUI: 'sui', PEPE: 'pepe', SHIB: 'shiba-inu' };
const KRAKEN = { BTC: 'XBTUSD', ETH: 'ETHUSD', SOL: 'SOLUSD', XRP: 'XRPUSD' };
const SPOT = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com'];

async function j(url, ms = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const headers = { 'user-agent': 'market-verdict/2.0', accept: 'application/json' };
    if (url.includes('coingecko.com') && process.env.COINGECKO_API_KEY) headers['x-cg-demo-api-key'] = process.env.COINGECKO_API_KEY;
    const r = await fetch(url, { signal: ctl.signal, headers });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function spot(path) {
  let err;
  for (const h of SPOT) { try { return await j(h + path); } catch (e) { err = e; } }
  throw err;
}
const rows = (k) => k.map((x) => [x[0], +x[1], +x[2], +x[3], +x[4], +x[5], +x[7]]);

async function candles(sym, tf, limit) {
  try { return { src: 'Binance spot', rows: rows(await spot(`/api/v3/klines?symbol=${sym}USDT&interval=${tf}&limit=${limit}`)) }; }
  catch (e) {
    if (tf !== '1d' || !KRAKEN[sym]) throw e;
    const k = await j(`https://api.kraken.com/0/public/OHLC?pair=${KRAKEN[sym]}&interval=1440`);
    const r = Object.values(k.result).find(Array.isArray);
    return { src: 'Kraken (fallback)', rows: r.map((x) => [x[0] * 1000, +x[1], +x[2], +x[3], +x[4], +x[6], +x[6] * +x[5]]) };
  }
}

async function funding(sym) {
  try { const f = await j(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${sym}USDT`); return { rate: +f.lastFundingRate, src: 'Binance futures' }; } catch (e) {}
  try { const f = await j(`https://www.okx.com/api/v5/public/funding-rate?instId=${sym}-USDT-SWAP`); return { rate: +f.data[0].fundingRate, src: 'OKX perpetual' }; } catch (e) {}
  try { const f = await j(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${sym}USDT`); return { rate: +f.result.list[0].fundingRate, src: 'Bybit perpetual' }; } catch (e) {}
  return null;
}

async function gecko(sym) {
  let id = GECKO[sym];
  if (!id) {
    const s = await j(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(sym)}`);
    const hit = (s.coins || []).filter((c) => c.symbol?.toUpperCase() === sym).sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9))[0];
    if (!hit) return null;
    id = hit.id;
  }
  const c = await j(`https://api.coingecko.com/api/v3/coins/${id}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=true&sparkline=false`);
  const m = c.market_data || {};
  return {
    id, name: c.name, rank: c.market_cap_rank ?? null, categories: (c.categories || []).filter(Boolean).slice(0, 6),
    price: m.current_price?.usd ?? null, marketCap: m.market_cap?.usd ?? null, fdv: m.fully_diluted_valuation?.usd ?? null,
    circulating: m.circulating_supply ?? null, total: m.total_supply ?? null, max: m.max_supply ?? null,
    commits4w: c.developer_data?.commit_count_4_weeks ?? null, genesis: c.genesis_date ?? null,
    platforms: Object.keys(c.platforms || {}).filter(Boolean).slice(0, 4), hashing: c.hashing_algorithm ?? null,
  };
}

// ---- news scan: public RSS feeds, no keys, no AI ----
const FEEDS = [
  ['CoinDesk', 'https://www.coindesk.com/arc/outboundfeeds/rss/'],
  ['Cointelegraph', 'https://cointelegraph.com/rss'],
  ['Decrypt', 'https://decrypt.co/feed'],
  ['The Block', 'https://www.theblock.co/rss.xml'],
  ['CryptoSlate', 'https://cryptoslate.com/feed/'],
];
const NAMES = { BTC: ['Bitcoin', 'BTC'], ETH: ['Ethereum', 'ETH', 'Ether'], SOL: ['Solana', 'SOL'], BNB: ['BNB', 'Binance Coin', 'BNB Chain'], XRP: ['XRP', 'Ripple'] };
const strip = (x) => (x || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;|&#8217;/g, "'").replace(/&quot;|&#8220;|&#8221;/g, '"').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
async function feed(name, url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; market-intelligence/2.0)', accept: 'application/rss+xml, application/xml, text/xml' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const xml = await r.text();
    return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map((m) => {
      const g = (tag) => strip((m[0].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\/${tag}>`)) || [])[1]);
      return { src: name, title: g('title'), link: g('link'), ts: Date.parse(g('pubDate')) || null, text: g('description').slice(0, 400) };
    });
  } finally { clearTimeout(t); }
}
async function news(sym, coinName) {
  const esc = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const words = [...new Set([...(NAMES[sym] || []), ...(coinName ? [coinName] : [])])].filter((x) => x.length >= 4);
  const tickers = [...new Set([sym, ...(NAMES[sym] || []).filter((x) => x.length < 4)])];
  const reName = words.length ? new RegExp(`(^|[^A-Za-z0-9])(${words.map(esc).join('|')})(?![A-Za-z0-9])`, 'i') : null;
  const reTick = new RegExp(`(^|[^A-Za-z0-9])\\$?(${tickers.map(esc).join('|')})(?![A-Za-z0-9])`);
  const re = { test: (t) => (reName && reName.test(t)) || reTick.test(t) };
  const results = await Promise.allSettled(FEEDS.map(([n, u]) => feed(n, u)));
  const ok = results.filter((r) => r.status === 'fulfilled').length;
  const items = results.flatMap((r) => r.status === 'fulfilled' ? r.value : [])
    .filter((x) => x.title && x.ts && Date.now() - x.ts < 7 * 864e5 && re.test(x.title + ' ' + x.text))
    .sort((a, b) => b.ts - a.ts);
  const seen = new Set();
  return { feedsOk: ok, feedsTotal: FEEDS.length, items: items.filter((x) => { const k = x.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 20) };
}

async function global() {
  const g = (await j('https://api.coingecko.com/api/v3/global')).data;
  return { btcDominance: g.market_cap_percentage?.btc ?? null, totalCap: g.total_market_cap?.usd ?? null, capChange24h: g.market_cap_change_percentage_24h_usd ?? null };
}

const safe = (p, errors, label) => p.catch((e) => { errors.push(`${label}: ${e.message}`); return null; });

export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'http://x');
  const sym = (url.searchParams.get('sym') || 'BTC').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
  const errors = [];
  const out = { at: Date.now(), sym, errors, tf: {}, src: {} };
  const tfJobs = Object.entries(TFS).map(([tf, n]) => safe(candles(sym, tf, n), errors, `${sym} ${tf} candles`).then((r) => { if (r) { out.tf[tf] = r.rows; out.src[tf] = r.src; } }));
  const btcJobs = sym === 'BTC' ? [] : ['1d', '1w'].map((tf) => safe(candles('BTC', tf, TFS[tf]), errors, `BTC ${tf} candles`).then((r) => { if (r) (out.btc ||= {})[tf] = r.rows; }));
  const [ticker, book, fund, fng, glob, coin] = await Promise.all([
    safe(spot(`/api/v3/ticker/24hr?symbol=${sym}USDT`), errors, 'ticker'),
    safe(spot(`/api/v3/depth?symbol=${sym}USDT&limit=500`), errors, 'order book'),
    funding(sym),
    safe(j('https://api.alternative.me/fng/?limit=30'), errors, 'Fear & Greed'),
    safe(global(), errors, 'global market (CoinGecko)'),
    safe(gecko(sym), errors, 'fundamentals (CoinGecko)'),
    ...tfJobs, ...btcJobs,
  ]);
  if (ticker) out.ticker = { last: +ticker.lastPrice, quoteVolume24h: +ticker.quoteVolume, change24h: +ticker.priceChangePercent, closeTime: ticker.closeTime };
  if (book) out.book = { bids: book.bids.map((x) => [+x[0], +x[1]]), asks: book.asks.map((x) => [+x[0], +x[1]]) };
  out.funding = fund;
  out.fng = fng?.data?.map((x) => ({ value: +x.value, label: x.value_classification, ts: +x.timestamp * 1000 })) ?? null;
  out.global = glob;
  out.coin = coin;
  out.news = await safe(news(sym, coin?.name), errors, 'news feeds');
  if (out.news && !out.news.feedsOk) { errors.push('news feeds: none reachable'); out.news = null; }
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  res.status(200).json(out);
}
