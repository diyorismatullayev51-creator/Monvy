// Presentation only. No imports from the order or strategy engines.
(() => {
  'use strict';
  const minute = 60000;
  const markets = {
    xau:['XAUUSD','frxXAUUSD'], btc:['BTCUSDT'], eth:['ETHUSDT'],
    eur:['EURUSD','frxEURUSD'], gbp:['GBPUSD','frxGBPUSD'], jpy:['USDJPY','frxUSDJPY'],
    nas:['NAS100','OTC_NDX'], dxy:['DXY',null]
  };
  const major = e => e.cur === 'USD' && /\b(CPI|NFP|FOMC|non[ -]?farm\w*|consumer price index|federal funds rate)\b/i.test(e.title);
  const warning = (j,now) => {
    const age = now - Date.parse(j?.at);
    const event = j?.items?.find(e => major(e) && e.t-now <= 30*minute && e.t-now >= -15*minute);
    const stale = !(age >= -minute && age < 24*60*minute);
    return [event && '⚠ USD · '+event.title+' · '+clock(event.t),
      stale && (j ? 'Календарь устарел' : 'Календарь недоступен')].filter(Boolean).join(' · ');
  };
  const clock = t => new Date(t).toLocaleTimeString('ru-RU',{timeZone:'Asia/Tashkent',hour:'2-digit',minute:'2-digit'});
  function stats(list) {
    let net=0, peak=0, dd=0, run=0, longest=0, wins=0;
    const rows = list.filter(x=>Number.isFinite(x.pnl) && Number.isFinite(x.end)).sort((a,b)=>a.end-b.end);
    for (const x of rows) {
      net += x.pnl;
      peak = Math.max(peak,net);
      dd = Math.max(dd,peak-net);
      run = x.pnl < 0 ? run+1 : 0;
      longest = Math.max(longest,run);
      if (x.pnl>0) wins++;
    }
    return {n:rows.length,net,dd,run,longest,wins};
  }
  function session(t) {
    const h = new Date(t).getUTCHours();
    return h<7?'Азия 00–07':h<13?'Лондон 07–13':h<21?'Нью-Йорк 13–21':h<24?'Поздняя 21–24':'Без времени';
  }
  function closed(rows,mins,now) {
    const step = mins*minute, bars=[];
    for (const row of rows) {
      const [t,o,h,l,c] = row.slice(0,5).map(Number);
      if (![t,o,h,l,c].every(Number.isFinite) || t%step || t+step>now || l<=0 ||
          l>Math.min(o,c) || h<Math.max(o,c) || t<=bars.at(-1)?.[0]) continue;
      bars.push([t,o,h,l,c]);
    }
    return bars;
  }
  function aggregate(rows,mins,n) {
    const step = mins*minute, bars=[];
    for (let i=0;i+n<=rows.length;i++) {
      const [t,o]=rows[i];
      if (t%(step*n) || rows[i+n-1][0]!==t+step*(n-1)) continue;
      const group=rows.slice(i,i+n);
      bars.push([t,o,Math.max(...group.map(x=>x[2])),Math.min(...group.map(x=>x[3])),group.at(-1)[4]]);
    }
    return bars;
  }
  function trend(bars) {
    const ema = n => bars.reduce((p,b)=>p+(b[4]-p)*2/(n+1),bars[0][4]);
    const f=ema(9), s=ema(21), c=bars.at(-1)[4];
    return c>f && f>s ? '↑' : c<f && f<s ? '↓' : '→';
  }
  function analyze(m,h,now) {
    const a=closed(m,5,now), b=closed(h,60,now);
    const frames=[a,aggregate(a,5,3),b,aggregate(b,60,4)];
    if (frames.some(bars=>bars.length<21)) return 'Мало истории';
    const end=a.at(-1)[0]+5*minute;
    // H4 is the last complete candle: after the daily break of gold and NAS100 it is legitimately older, M5–H1 prove freshness.
    if (frames.slice(0,3).some((bars,i)=> now-bars.at(-1)[0] >= 2*[5,15,60][i]*minute))
      return 'Нет свежих свечей · '+new Date(end).toLocaleString('ru-RU');
    const dirs=frames.map(trend), prev=a.slice(-11,-1), c=a.at(-1)[4];
    const complete=end-prev[0][0]===55*minute;
    let label='Без пробоя по тренду';
    if (complete && dirs.every(x=>x==='↑') && c>Math.max(...prev.map(x=>x[2]))) label='Пробой вверх';
    if (complete && dirs.every(x=>x==='↓') && c<Math.min(...prev.map(x=>x[3]))) label='Пробой вниз';
    return ['M5','M15','H1','H4'].map((tf,i)=>tf+dirs[i]).join('  ')+' · '+clock(end)+'\n'+label;
  }
  // Стратегии без закрытых сделок: их строка тоже нужна, иначе кажется, что стратегии нет
  const missing=(names,groups)=>names.filter(k=>!groups.has(k));
  if (typeof module !== 'undefined' && module.exports) {
    module.exports={missing,stats,session,major,warning,closed,aggregate,analyze}; return;
  }
  const $=id=>document.getElementById(id);
  function node(tag,text,action) {
    const el=document.createElement(tag);
    el.textContent=text;
    if (action) el.onclick=action;
    return el;
  }
  function read(k) {
    try { const a=JSON.parse(localStorage.getItem('mp.'+k)); return Array.isArray(a)?a:[]; } catch { return []; }
  }
  function persist(k,a) {
    try { localStorage.setItem('mp.'+k,JSON.stringify(a)); return true; }
    catch { alert('Браузер не смог сохранить данные'); return false; }
  }
  let navigate, favorites=read('stars').filter(k=>Object.hasOwn(markets,k));
  const results=new Map();
  function drawMarkets() {
    $('mp-stars').replaceChildren(...favorites.map(id=>node('button','★ '+markets[id][0],()=>navigate(id))));
    $('mp-rows').replaceChildren();
    for (const [id,[title,symbol]] of Object.entries(markets)) {
      const row=node('div',''), on=favorites.includes(id);
      const star=node('button',on?'★':'☆',()=>{
        const next=on?favorites.filter(k=>k!==id):[...favorites,id];
        if (persist('stars',next)) { favorites=next; drawMarkets(); }
      });
      star.setAttribute('aria-label','Избранное '+title);
      star.setAttribute('aria-pressed',String(on));
      row.append(star,node('button',title,()=>navigate(id)),node('small',symbol===null?'TradingView':symbol?'Deriv':'Binance'),
        node('div',symbol===null?'Только график':results.get(id)||'Ожидание…'));
      $('mp-rows').append(row);
    }
  }
  let scanning=false, lastScan=0;
  async function scan() {
    if (scanning || !visible() || !$('mp-scan').open) return;
    scanning=true;
    $('mp-refresh').disabled=true;
    results.clear(); drawMarkets();
    try {
      for (const [id,[title,symbol]] of Object.entries(markets)) {
        if (!visible() || !$('mp-scan').open) { lastScan=0; return; }
        if (symbol===null) continue;
        const fetchBars=async tf=>{
          if (symbol) return window.GoldFeed.candles(tf,300,symbol);
          const url='https://data-api.binance.vision/api/v3/klines?symbol='+title+'&interval='+tf+'&limit=300';
          const r=await fetch(url,{signal:AbortSignal.timeout(12000)});
          if (!r.ok) throw Error();
          return r.json();
        };
        try {
          const [m,h]=await Promise.all([fetchBars('5m'),fetchBars('1h')]);
          results.set(id,analyze(m,h,Date.now()));
        } catch { results.set(id,'Источник недоступен'); }
        drawMarkets();
      }
      lastScan=Date.now();
    } finally { scanning=false; $('mp-refresh').disabled=false; }
  }
  let events=[], loaded=false, always=[];
  function summary(list) {
    const x=stats(list);
    const demo=list.some(e=>e.outcome);
    const decided=demo?list.filter(e=>['tp','sl'].includes(e.outcome)).length:x.n;
    const wins=demo?list.filter(e=>e.outcome==='tp').length:x.wins;
    const rate=decided?(100*wins/decided).toFixed(1)+'%':'—';
    return x.n ? x.n+' сд. · выигрыш '+rate+' · итог $'+x.net.toFixed(2)+
      ' · макс. просадка $'+x.dd.toFixed(2)+' · убытков подряд '+x.run+' (макс. '+x.longest+')':'Нет закрытых сделок';
  }
  function report(rows,names) {
    if (rows) { events=rows; loaded=true; always=names||[]; }
    if (!loaded) return;
    const key=$('mp-group').value, groups=new Map();
    for (const e of events) {
      const k=key==='session'?session(e.start):e[key];
      if (!groups.has(k)) groups.set(k,[]);
      groups.get(k).push(e);
    }
    const box=$('mp-report');
    box.replaceChildren(node('p',summary(events)),node('small','Винрейт = TP / (TP + SL). Просадка по накопленному P&L.'));
    for (const [k,v] of groups) box.append(node('h4',k),node('p',summary(v)));
    if (key==='strategy') for (const k of missing(always,groups)) box.append(node('h4',k),node('p','Закрытых сделок пока нет'));
  }
  function notes() {
    const items=read('notes').filter(x=>x && Number.isFinite(x.pnl));
    const box=$('mp-notes');
    box.replaceChildren(node('p',summary(items.map(x=>({...x,end:Date.parse(x.when)})))));
    items.forEach((x,i)=>{
      const p=node('p',x.when.replace('T',' ')+' · '+x.pair+' · '+x.strategy+' · $'+x.pnl.toFixed(2)+'\nВход — '+x.reason+'\nОшибки — '+(x.mistake||'—'));
      p.append(node('button','Удалить',()=>{
        if (confirm('Удалить запись?') && persist('notes',items.filter((_,j)=>j!==i))) notes();
      }));
      box.append(p);
    });
  }
  let at, calendar;
  let broken=[];
  function status(value,bad=broken) {
    at=value; broken=bad;
    const age=Math.floor((Date.now()-Date.parse(at))/minute);
    const fresh=age>=0 && age<15, ok=fresh && !bad.length;
    const msg=age>=0 ? (!fresh?'Данные устарели · '+age+' мин назад':bad.length?'Сбой: '+bad.join(', '):'Проверка '+age+' мин назад'):'Нет данных агента';
    for (const id of ['sg-online','mp-status']) {
      $(id).textContent=msg; $(id).style.color=ok?'var(--up)':fresh?'var(--down)':'var(--mute)'; $(id).style.background=fresh && !ok?'rgba(239,68,68,.14)':'';
    }
    document.querySelector('.tabbar .gdot')?.classList.toggle('md-stale',!ok);
    const pill=document.querySelector('.botpill');
    pill.title=msg; pill.setAttribute('aria-label',msg);
    pill.querySelector('i').style.background=ok?'var(--up)':'var(--mute)';
  }
  function news(j) {
    calendar=j;
    const text=warning(j,Date.now());
    document.querySelectorAll('.mp-news').forEach(el=>{el.textContent=text;});
    if (text.includes('Календарь')) $('nw-next').textContent='Проверьте календарь';
  }
  let active=false, socket, retry, delay=1000, since=0;
  const quotes=new Map(), visible=()=>active && !document.hidden;
  // Карточки рисует app.js; отсюда идут только цена, изменение и признак живого потока
  function paint() {
    for (const id of ['btc','eth']) {
      const q=quotes.get(markets[id][0]);
      if (q) window.MonvyApp?.quote(id,{p:+q.c,ch:+q.P,at:q.E,live:Date.now()-q.E<15000});
    }
  }
  function stop() {
    clearTimeout(retry);
    const old=socket; socket=null; old?.close();
  }
  function reconnect() {
    stop();
    if (visible()) { retry=setTimeout(connect,delay); delay=Math.min(30000,delay*2); }
  }
  function connect() {
    if (!visible() || socket) return;
    since=Date.now();
    let ws;
    try { socket=ws=new WebSocket('wss://data-stream.binance.vision/stream?streams=btcusdt@ticker/ethusdt@ticker'); }
    catch { reconnect(); return; }
    ws.onmessage=e=>{
      if (ws!==socket) return;
      let q;
      try { q=JSON.parse(e.data).data; } catch { return; }
      if (!['BTCUSDT','ETHUSDT'].includes(q?.s) || !Number.isFinite(q.E) || q.E<=(quotes.get(q.s)?.E||0) ||
          q.E>Date.now()+3000 || Date.now()-q.E>=15000 || !(+q.c>0) || !Number.isFinite(+q.c) || !Number.isFinite(+q.P)) return;
      delay=1000; quotes.set(q.s,q); window.MonvyDesk?.tick(q.s==='BTCUSDT'?'btc':'eth',+q.c,q.E); paint();
    };
    ws.onclose=ws.onerror=()=>{if (ws===socket) reconnect();};
  }
  function home(on) {
    active=on; stop();
    if (visible()) { connect(); paint(); if (Date.now()-lastScan>=300000) scan(); }
  }
  function init(go) {
    navigate=go; drawMarkets(); notes();
    $('mp-form').onsubmit=e=>{
      e.preventDefault();
      const f=e.currentTarget, x=Object.fromEntries(new FormData(f));
      x.pnl=Number(x.pnl);
      if (!Number.isFinite(x.pnl) || !Number.isFinite(Date.parse(x.when)) || ![x.pair,x.reason,x.strategy].every(v=>v.trim())) return alert('Проверьте поля');
      if (persist('notes',[x,...read('notes')])) { f.reset(); notes(); }
    };
    $('mp-help-open').onclick=()=>$('mp-help').showModal();
    $('mp-close').onclick=()=>$('mp-help').close();
    $('mp-group').onchange=()=>report();
    $('mp-scan').ontoggle=()=>{if (Date.now()-lastScan>=300000) scan();};
    $('mp-refresh').onclick=scan;
    document.addEventListener('visibilitychange',()=>home(active));
    setInterval(()=>{
      if (!visible()) return;
      paint();
      if (socket && Date.now()-since>20000 && ['BTCUSDT','ETHUSDT'].some(k=>Date.now()-(quotes.get(k)?.E||0)>20000)) reconnect();
      if (Date.now()-lastScan>=300000) scan();
    },5000);
    setInterval(()=>{status(at); news(calendar);},30000);
  }
  window.MarketPlus={init,home,paint,news,status,report,major};
})();
