// Read-only gold feed. Timestamps inside this adapter are UTC seconds.
window.GoldFeed = (() => {
  'use strict';
  const symbol = 'frxXAUUSD', url = 'wss://api.derivws.com/trading/v1/options/ws/public';
  const ticks = new Map(), listeners = new Set();
  let socket, timer, generation = 0, last = 0, closed = false, live = false, pages = 0;
  const price = p => Number.isFinite(p) && p > 0;
  const valid = t => Number.isSafeInteger(t) && t > 0 && t <= Date.now()/1000 + 5;
  const state = () => {
    const stamp = last ? new Date(last*1000).toISOString().slice(5,19).replace('T',' ') + ' UTC' : '';
    const kind = closed ? 'closed' : live && Date.now()-last*1000 < 15000 ? 'live' : last ? 'stale' : 'waiting';
    const status = ({closed:'Рынок закрыт',live:'',stale:'Устарело',waiting:'Нет данных'})[kind];
    return {kind, symbol:'XAUUSD', src:'Deriv', value:last ? ticks.get(last).toFixed(2) : '—',
      status:[status,stamp].filter(Boolean).join(' · '), title:'Deriv XAUUSD ' + stamp, last, generation};
  };
  function notify() {
    const q = state();
    for (const f of listeners) try { f(q); } catch(e) { console.error(e); }
  }
  function stop() {
    clearTimeout(timer);
    if (socket) { socket.onclose = socket.onmessage = null; socket.close(); socket = null; }
    live = false;
  }
  function start() {
    stop();
    if (!listeners.size) return;
    if (document.hidden || navigator.onLine === false) { closed = false; notify(); return; }
    closed = false; notify();
    const retry = () => {
      stop(); notify();
      if (listeners.size && !document.hidden) timer = setTimeout(start, closed ? 60000 : 8000);
    };
    try { socket = new WebSocket(url); } catch { retry(); return; }
    const ws = socket;
    const history = end => ws.send(JSON.stringify({ticks_history:symbol,style:'ticks',count:2000,
      end,adjust_start_time:1,req_id:++pages}));
    const watch = ms => { clearTimeout(timer); timer = setTimeout(retry,ms); };
    watch(16000);
    ws.onclose = retry;
    ws.onopen = () => {
      if (socket !== ws) return;
      pages = 0;
      history('latest');
      ws.send(JSON.stringify({ticks:symbol,subscribe:1}));
    };
    ws.onmessage = e => {
      if (socket !== ws) return;
      let j;
      try { j = JSON.parse(e.data); } catch { return; }
      if (j.error) {
        if (j.error.code === 'MarketIsClosed') { closed = true; live = false; watch(60000); }
        else if (!j.req_id || j.req_id === 1) return retry();
        notify(); return;
      }
      if (j.history && j.echo_req?.ticks_history === symbol) {
        const {times,prices} = j.history;
        if (!times?.length || times.length !== prices?.length) return;
        if (j.req_id === 1) {
          generation++;
          if (times[0]>last && last && times[0]-last>60 && valid(times[0])) { ticks.clear(); last=0; }
        }
        for (let i=0;i<times.length;i++) {
          const t=times[i], p=prices[i];
          if (valid(t) && price(p) && !(live && t===last)) { ticks.set(t,p); last=Math.max(t,last); }
        }
        if (listeners.size && pages < 4 && times.length >= 1000 && valid(times[0]) && ticks.size < 7900)
          history(times[0]-1);
      } else if (j.tick) {
        const {epoch:t,quote:p,symbol:s} = j.tick;
        if ((s ?? j.echo_req?.ticks) !== symbol || !valid(t) || t < last || !price(p) || Date.now()-t*1000 >= 15000) return;
        ticks.set(t,p); last=t; closed=false; live=true; watch(15000);
      } else return;
      if (ticks.size > 9000) {
        const cutoff = [...ticks.keys()].sort((a,b)=>b-a)[7999];
        for (const t of ticks.keys()) if (t < cutoff) ticks.delete(t);
      }
      notify();
    };
  }
  document.addEventListener('visibilitychange',start);
  window.addEventListener('online',start);
  window.addEventListener('offline',start);
  window.addEventListener('pageshow',e=>{ if(e.persisted) start(); });
  window.addEventListener('pagehide',stop);
  function subscribe(f) {
    listeners.add(f);
    if (listeners.size === 1) start();
    f(state());
    return () => { listeners.delete(f); if (!listeners.size) stop(); };
  }
  function minutes() {
    const rows=[];
    for (const epoch of [...ticks.keys()].sort((a,b)=>a-b)) {
      const p=ticks.get(epoch), t=Math.floor(epoch/60)*60000, b=rows.at(-1);
      if (!b || b.t!==t) rows.push({t,o:p,h:p,l:p,c:p,v:1,b:0});
      else { b.h=Math.max(b.h,p); b.l=Math.min(b.l,p); b.c=p; b.v++; }
    }
    // The oldest minute may be truncated at the provider's page boundary.
    return rows.length>1 ? rows.slice(1) : rows;
  }
  // range = {start,end} в секундах: кусок истории вместо последних свечей
  function candles(tf,count,symbol='frxXAUUSD',range) {
    const week=tf==='1w', granularity=({ '1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400,'1w':86400 })[tf];
    return new Promise((resolve,reject)=>{
      const ws=new WebSocket(url);
      const timeout=setTimeout(()=>finish(null),15000);
      function finish(rows) {
        clearTimeout(timeout); ws.onclose=ws.onmessage=null; ws.close();
        if(rows?.length) resolve(rows); else reject(new Error('Deriv history unavailable'));
      }
      ws.onclose=()=>finish(null);
      ws.onopen=()=>ws.send(JSON.stringify({ticks_history:symbol,style:'candles',end:range?range.end:'latest',...(range?{start:range.start}:{}),
        adjust_start_time:1,count:week?2000:count,granularity}));
      ws.onmessage=e=>{
        try {
          const j=JSON.parse(e.data);
          if(j.echo_req?.ticks_history!==symbol || !Array.isArray(j.candles)) return finish(null);
          const rows=[];
          for(const {epoch,open,high,low,close} of j.candles) {
            if(!valid(epoch)||![open,high,low,close].every(price)||low>Math.min(open,close)||high<Math.max(open,close)) continue;
            const t=week ? Math.floor((epoch+259200)/604800)*604800-259200 : epoch;
            const b=rows.at(-1);
            if(b && b[0]===t*1000) { b[2]=Math.max(b[2],high); b[3]=Math.min(b[3],low); b[4]=close; }
            else if(!b || b[0]<t*1000) rows.push([t*1000,open,high,low,close,0,0,0,0,0]);
          }
          finish(rows.slice(-count));
        } catch { finish(null); }
      };
    });
  }
  // Deriv даёт ровно тик в секунду, число тиков объёмом не является. Оценка объёма — путь цены внутри свечи:
  // за 15 дней совпадает с объёмом золота на COMEX с корреляцией 0.71 (5m) и 0.74 (15m, 1h).
  const path = b => 2*(b.h-b.l)-Math.abs(b.c-b.o);
  // Поглощение: объём от 1.5 среднего за 20 свечей, а тело не больше четверти свечи. Сторона — по длинной тени. Последняя свеча ещё не закрыта.
  function absorbed(rows) {
    const out=[];
    for (let i=10;i<rows.length-1;i++) {
      const b=rows[i], q=rows.slice(Math.max(0,i-20),i), avg=q.reduce((s,x)=>s+x.v,0)/q.length;
      if (b.v>0 && b.v>=1.5*avg && Math.abs(b.c-b.o)<=.25*(b.h-b.l))
        out.push({i,buy:Math.min(b.o,b.c)-b.l>b.h-Math.max(b.o,b.c)});
    }
    return out;
  }
  return {subscribe,minutes,candles,path,absorbed,get state(){return state();}};
})();
