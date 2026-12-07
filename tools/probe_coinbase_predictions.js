// Read-only: list Coinbase's public products and print any prediction-market products (to find the 15-minute crypto up/down markets).
'use strict';
(async () => {
  const types = new Map(), hits = [];
  for (const q of ['', '&product_type=PREDICTION', '&product_type=PREDICTION_MARKET', '&product_type=FUTURE', '&product_type=SPOT']) {
    let r; try { r = await fetch('https://api.coinbase.com/api/v3/brokerage/market/products?limit=5000' + q); } catch (e) { console.log('fetch failed', q, e.message); continue; }
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    console.log('query', q || '(none)', 'status', r.status, j ? `products ${(j.products || []).length}` : t.slice(0, 200));
    for (const p of (j && j.products) || []) { types.set(p.product_type, (types.get(p.product_type) || 0) + 1);
      const s = JSON.stringify(p); if (/predict|yes|no_|15m|15 min|up or down/i.test(p.product_type + ' ' + (p.product_id || '') + ' ' + (p.display_name || '')) || p.prediction_details || p.prediction_market_details) hits.push(s.slice(0, 600)); }
  }
  console.log('product types:', JSON.stringify([...types]));
  console.log('prediction-looking products:', hits.length); for (const h of [...new Set(hits)].slice(0, 15)) console.log(h);
})();
