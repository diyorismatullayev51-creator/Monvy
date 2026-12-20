// Цена золота у брокера (Exness, счёт в MetaApi) — только чтение котировки, без сделок.
// Нужны MONVY_ACCOUNT (id счёта MetaApi), METAAPI_TOKEN (секрет GitHub), символ MONVY_QUOTE_SYMBOL или MONVY_SYMBOL.
// Без них ничего не делает. Токен в код и в git не попадает.
'use strict';
async function fxQuote(refPrice) {
  const env = process.env, acct = env.MONVY_ACCOUNT, token = env.METAAPI_TOKEN || (env.NODE_USE_ENV_PROXY ? 'set-by-proxy' : '');
  if (!acct || !token || !(refPrice > 0)) return null;
  const host = env.MONVY_METAAPI_HOST || 'mt-client-api-v1.london.agiliumtrade.ai';
  // Separate read-only selection. Do not guess a suffix or change the order symbol.
  const sym = (env.MONVY_QUOTE_SYMBOL || env.MONVY_SYMBOL || '').trim();
  if (!/^XAUUSD[\w.-]{0,12}$/.test(sym)) return null;
  const r = await fetch(`https://${host}/users/current/accounts/${acct}/symbols/${encodeURIComponent(sym)}/current-price`,
    { headers: { 'auth-token': token }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('MetaApi quote HTTP ' + r.status);
  const q = await r.json();
  const bid = +q.bid, ask = +q.ask;
  const tickAt = typeof q.time === 'string' ? Date.parse(q.time) : NaN;
  if (q.symbol !== sym || !(bid > 0 && ask >= bid && Number.isFinite(ask)) ||
      !(tickAt > 0 && tickAt <= Date.now() + 5000)) return null;
  const mid = (bid + ask) / 2;
  return { source: 'mt5', symbol: sym, bid, ask, tickAt, mid: +mid.toFixed(2),
    offset: +(mid - refPrice).toFixed(2), ref: +(+refPrice).toFixed(2), at: tickAt };
}
module.exports = { fxQuote };
