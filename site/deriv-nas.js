// NAS100: отдельный поток котировок Deriv OTC_NDX (US Tech 100). Только чтение, с потоком золота (GoldFeed) не связан:
// свои подписки, таймеры и кэш. Другими инструментами (QQQ, NQ, золото, OANDA, Exness) недоступные данные не заменяются.
window.NasFeed = (() => {
  'use strict';
  const symbol = 'OTC_NDX', url = 'wss://api.derivws.com/trading/v1/options/ws/public', FRESH = 15000;
  const listeners = new Map(), cache = new Map();
  let socket, timer, generation = 0, last = 0, value = 0, live = false, closed = false, down = false, bars = [];
  const price = p => Number.isFinite(p) && p > 0;
  const valid = t => Number.isSafeInteger(t) && t > 0 && t <= Date.now()/1000 + 5;
  const online = () => navigator.onLine !== false;

  // live — свежий тик этой пары; closed — Deriv прямо ответил, что рынок закрыт; offline — нет связи;
  // stale — связь есть, но новых тиков нет 15 секунд; waiting — тиков ещё не было
  function state() {
    const fresh = live && Date.now() - last*1000 < FRESH;
    const kind = !online() || down ? 'offline' : closed ? 'closed' : fresh ? 'live' : last ? 'stale' : 'waiting';
    const stamp = last ? new Date(last*1000 + 5*36e5).toISOString().slice(5,19).replace('T',' ') + ' UZT' : '';
    const status = ({closed:'Рынок закрыт',live:'',stale:'Устарело',waiting:'Ожидание',offline:'Нет связи'})[kind];
    return {kind, symbol:'NAS100', src:'Deriv', value:last ? value.toFixed(2) : '—', last, generation,
      status:[status,stamp].filter(Boolean).join(' · '), title:'Deriv OTC_NDX ' + stamp};
  }
  function notify() {
    const q = state();
    for (const f of [...listeners.keys()]) try { f(q); } catch (e) { console.error(e); }
  }
  function stop() {
    clearTimeout(timer);
    if (socket) { socket.onopen = socket.onclose = socket.onmessage = null; socket.close(); socket = null; }
    live = false;
  }
  function start() {
    stop();
    if (!listeners.size) return;
    if (document.hidden || !online()) { notify(); return; }
    const again = lost => {
      stop(); down = lost; notify();
      if (listeners.size && !document.hidden) timer = setTimeout(start, closed && !lost ? 60000 : 8000);
    };
    const watch = ms => { clearTimeout(timer); timer = setTimeout(() => again(socket?.readyState === 0), ms); };
    let ws;
    try { ws = socket = new WebSocket(url); } catch { again(true); return; }
    watch(16000); notify();
    ws.onclose = () => { if (ws === socket) again(true); };
    ws.onopen = () => {
      if (ws !== socket) return;
      down = false; generation++;
      ws.send(JSON.stringify({ticks_history:symbol,style:'ticks',end:'latest',count:1,adjust_start_time:1,req_id:1}));
      if ([...listeners.values()].some(Boolean)) askMinutes(ws);
      ws.send(JSON.stringify({ticks:symbol,subscribe:1,req_id:3}));
      watch(FRESH); notify();
    };
    ws.onmessage = e => {
      if (ws !== socket) return;
      let j; try { j = JSON.parse(e.data); } catch { return; }
      if (j.error) {
        if (j.error.code === 'MarketIsClosed') { closed = true; live = false; watch(60000); notify(); }
        else if (j.req_id === 3) again(false);
        return;
      }
      if (j.tick) {
        const {epoch:t,quote:p,symbol:s} = j.tick;
        if (s !== symbol || !valid(t) || t < last || !price(p) || Date.now() - t*1000 >= FRESH) return;
        last = t; value = p; live = true; closed = false; watch(FRESH);
        const m = Math.floor(t/60)*60000, b = bars.at(-1);
        if (b && b[0] === m) { b[2] = Math.max(b[2],p); b[3] = Math.min(b[3],p); b[4] = p; }
        else if (!b || b[0] < m) bars.push([m,p,p,p,p]);
      } else if (j.echo_req?.ticks_history !== symbol) return;
      else if (Array.isArray(j.candles)) bars = merge(bars, rows(j.candles)).slice(-5000);
      else if (j.history) {
        const t = j.history.times?.at(-1), p = j.history.prices?.at(-1);
        if (!valid(t) || !price(p) || t <= last) return;
        last = t; value = p;                          // последняя известная цена: зелёный статус даёт только живой тик
      } else return;
      notify();
    };
  }
  const askMinutes = ws => ws.send(JSON.stringify({ticks_history:symbol,style:'candles',end:'latest',count:5000,granularity:60,adjust_start_time:1,req_id:2}));
  document.addEventListener('visibilitychange',start);
  window.addEventListener('online',start);
  window.addEventListener('offline',start);
  window.addEventListener('pageshow',e => { if (e.persisted) start(); });
  window.addEventListener('pagehide',stop);
  // minutes=true — подписчику нужны минутные свечи (страница Volume)
  function subscribe(f, minutes = false) {
    const first = !listeners.size, more = minutes && ![...listeners.values()].some(Boolean);
    listeners.set(f, minutes);
    if (first) start(); else if (more && socket?.readyState === 1) askMinutes(socket);
    f(state());
    return () => { listeners.delete(f); if (!listeners.size) stop(); };
  }

  // Проверенные свечи: верное время и OHLC, по возрастанию, без повторов. Перерывы остаются пустыми.
  function rows(list, week = false) {
    const out = new Map();
    for (const c of list) {
      const {epoch,open,high,low,close} = c || {};
      if (!valid(epoch) || ![open,high,low,close].every(price) || low > Math.min(open,close) || high < Math.max(open,close)) continue;
      out.set(epoch,[epoch*1000,open,high,low,close,0,0,0,0,0]);
    }
    const sorted = [...out.values()].sort((a,b) => a[0]-b[0]);
    if (!week) return sorted;
    const weeks = [];
    for (const r of sorted) {
      const t = (Math.floor((r[0]/1000 + 259200)/604800)*604800 - 259200)*1000, b = weeks.at(-1);
      if (b && b[0] === t) { b[2] = Math.max(b[2],r[2]); b[3] = Math.min(b[3],r[3]); b[4] = r[4]; }
      else weeks.push([t,...r.slice(1)]);
    }
    return weeks;
  }
  // Свечи сервера важнее собранных из тиков. У последней, ещё не закрытой, объединяем крайние цены.
  function merge(have, got) {
    const out = new Map(have.map(r => [r[0],r])), end = have.at(-1)?.[0];
    for (const r of got) {
      const old = out.get(r[0]);
      out.set(r[0], old && r[0] === end ? [r[0],r[1],Math.max(old[2],r[2]),Math.min(old[3],r[3]),...r.slice(4)] : r);
    }
    return [...out.values()].sort((a,b) => a[0]-b[0]);
  }
  const STEP = {'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400,'1w':86400};
  function candles(tf, count, fresh = false) {
    const key = tf + '|' + count, hit = cache.get(key);
    if (hit && !fresh && Date.now() - hit.at < 10000) return hit.data;
    const data = new Promise((resolve,reject) => {
      if (!STEP[tf]) return reject(new Error('Deriv OTC_NDX: нет интервала ' + tf));
      const ws = new WebSocket(url), week = tf === '1w', limit = setTimeout(() => done(null,'время ожидания истекло'),15000);
      function done(list, why) {
        clearTimeout(limit); ws.onopen = ws.onclose = ws.onmessage = null; ws.close();
        if (list?.length) resolve(list.slice(-count)); else reject(new Error('Deriv OTC_NDX ' + tf + ': ' + (why || 'пустая история')));
      }
      ws.onclose = () => done(null,'нет связи');
      ws.onopen = () => ws.send(JSON.stringify({ticks_history:symbol,style:'candles',end:'latest',adjust_start_time:1,
        count:week ? 2000 : count,granularity:STEP[tf]}));
      ws.onmessage = e => {
        let j; try { j = JSON.parse(e.data); } catch { return done(null,'неверный ответ'); }
        if (j.error) return done(null,String(j.error.code));
        if (j.echo_req?.ticks_history !== symbol || j.echo_req.granularity !== STEP[tf] || !Array.isArray(j.candles)) return done(null,'ответ не по этому инструменту');
        done(rows(j.candles,week));
      };
    });
    cache.set(key,{at:Date.now(),data});
    data.catch(() => { if (cache.get(key)?.data === data) cache.delete(key); });
    return data;
  }
  // Расчётная активность: путь цены внутри свечи в пунктах. Это не биржевой объём и не число сделок.
  const path = b => 2*(b.h-b.l) - Math.abs(b.c-b.o);
  const minutes = () => bars.map(([t,o,h,l,c]) => ({t,o,h,l,c}));
  return {subscribe,minutes,candles,merge,path,get state(){return state();}};
})();
