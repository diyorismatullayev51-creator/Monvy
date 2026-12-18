// Цена золота у брокера (Exness, счёт в MetaApi) — только чтение котировки, без сделок.
// Нужны MONVY_ACCOUNT (id счёта MetaApi), METAAPI_TOKEN (секрет GitHub), символ MONVY_SYMBOL (XAUUSDm на Exness Standard).
// Без них ничего не делает. Токен в код и в git не попадает.
'use strict';
async function fxQuote(refPrice) {
  const env = process.env, acct = env.MONVY_ACCOUNT, token = env.METAAPI_TOKEN || (env.NODE_USE_ENV_PROXY ? 'set-by-proxy' : '');
  if (!acct || !token || !(refPrice > 0)) return null;
  const host = env.MONVY_METAAPI_HOST || 'mt-client-api-v1.london.agiliumtrade.ai', sym = env.MONVY_SYMBOL || 'XAUUSDm';
  const r = await fetch(`https://${host}/users/current/accounts/${acct}/symbols/${encodeURIComponent(sym)}/current-price`,
    { headers: { 'auth-token': token }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('MetaApi quote HTTP ' + r.status);
  const q = await r.json();
  const bid = +q.bid, ask = +q.ask;
  if (!(bid > 0 && ask > 0)) throw new Error('MetaApi quote: пустая цена');
  const mid = (bid + ask) / 2;
  return { symbol: sym, bid, ask, mid: +mid.toFixed(2), offset: +(mid - refPrice).toFixed(2), ref: +(+refPrice).toFixed(2), at: Date.now() };
}
module.exports = { fxQuote };
