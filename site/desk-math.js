// Pure computations for the web UI. No dependency on order, agent or strategy code.
((root) => {
  'use strict';
  const hour = 3600000, day = 24 * hour;
  const tashDay = t => new Date(t + 5 * hour).toISOString().slice(0,10);
  const midnight = s => Date.parse(s + 'T00:00:00+05:00');
  const pad = n => String(n).padStart(2,'0');
  function duration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '—';
    const n = Math.ceil(ms / 1000);
    return (n>=86400 ? Math.floor(n/86400)+' д ' : '') +
      (n>=3600 ? pad(Math.floor(n/3600)%24)+':' : '')+pad(Math.floor(n/60)%60)+':'+pad(n%60);
  }
  function timeframe(t, size, now) {
    return t <= now && now < t+size ? duration(t+size-now) : '—';
  }
  // Exactly 24 closed H1 bars ending at the last hour boundary.
  // Skip instruments with a weekend, a market break or missing history.
  function heat(rows, now, breaks=false) {
    if (breaks) return tradedHeat(rows,now);
    const end = Math.floor(now/hour)*hour, bars = new Map();
    for (const [t,o,h,l,c] of rows) {
      if (t>=end || t<end-day || t%hour || ![o,h,l,c].every(x=>Number.isFinite(+x) && +x>0)
          || +h<Math.max(+c,+o) || +l>Math.min(+c,+o)) continue;
      bars.set(+t,{o:+o,c:+c});
    }
    if (bars.size !== 24) return null;
    const start=bars.get(end-day).o, returns=[];
    let last=start;
    for(let i=end-day;i<end;i+=hour) {
      const c=bars.get(i).c;
      returns.push(100*Math.log(c/last)); last=c;
    }
    const mean=returns.reduce((a,x)=>a+x,0)/24;
    return {change:100*(last/start-1),vol:Math.sqrt(returns.reduce((a,x)=>a+(x-mean)**2,0)/24),end,start:end-day,gap:0};
  }
  // For markets with a daily break: the last 24 closed H1 candles that actually traded.
  // Nothing is filled in: `gap` reports the hours without candles inside start–end.
  function tradedHeat(rows, now) {
    const closed=new Map();
    for (const r of rows) if (+r[0]+hour<=now) closed.set(+r[0],r);
    const bars=[...closed.values()].sort((a,b)=>a[0]-b[0]).slice(-24);
    if (bars.length!==24 || now-bars[0][0]>10*day) return null;
    const returns=[], first=+bars[0][1];
    let last=first;
    for (const [t,o,h,l,c] of bars) {
      if (t%hour || ![o,h,l,c].every(x=>Number.isFinite(+x) && +x>0) || +h<Math.max(+c,+o) || +l>Math.min(+c,+o)) return null;
      returns.push(100*Math.log(c/last)); last=+c;
    }
    const start=+bars[0][0], end=+bars[23][0]+hour, mean=returns.reduce((a,x)=>a+x,0)/24;
    return {change:100*(last/first-1),vol:Math.sqrt(returns.reduce((a,x)=>a+(x-mean)**2,0)/24),end,start,gap:(end-start)/hour-24};
  }
  function relative(change, inverse) {
    return inverse ? 100*(1/(1+change/100)-1) : change;
  }
  // Sessions are approximate local clock windows. Re-evaluate DST for each city and date.
  const windows = [
    ['Сидней','Australia/Sydney',8,17], ['Токио','Asia/Tokyo',9,18],
    ['Лондон','Europe/London',8,17], ['Нью-Йорк','America/New_York',8,17]
  ];
  function sessions(now) {
    const zero=midnight(tashDay(now));
    return windows.map(([name,tz,open,close])=>{
      const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',hourCycle:'h23',weekday:'short'});
      for(let t=zero-(close-open)*hour;t<zero+day;t+=hour) {
        const parts=Object.fromEntries(fmt.formatToParts(t).map(p=>[p.type,p.value]));
        if (+parts.hour!==open) continue;
        const end=t+(close-open)*hour;
        const weekend=['Sat','Sun'].includes(parts.weekday);
        if(t<zero && (weekend || end<=now)) continue;
        return {name,start:t,end,weekend,active:!weekend && t<=now && now<end};
      }
      return {name,weekend:true};
    });
  }
  function sessionLeft(x,now) {
    if(x.weekend) return 'Выходной';
    if(now>=x.end)return 'закрыта';
    const mins=Math.ceil(((x.active?x.end:x.start)-now)/60000);
    return (x.active?'до закрытия ':'откроется через ')+Math.floor(mins/60)+'ч '+pad(mins%60)+'м';
  }
  // User supplies the P&L currency conversion as value per tick for 1 lot, in USD.
  function sizeLot({balance,risk,entry,stop,tick,value,step,min,max}) {
    if (![balance,risk,entry,stop,tick,value,step,min,max].every(n=>Number.isFinite(n)&&n>0)
      || risk>100 || entry===stop || min>max) return null;
    const cap=balance*risk/100, loss=Math.abs(entry-stop)/tick*value, limit=Math.min(max,cap/loss);
    const steps=Math.floor((limit-min)/step+1e-9);
    const lots=steps<0 ? 0 : +(min+steps*step).toFixed(8);
    if (![cap,loss,lots].every(Number.isFinite) || loss<=0 || lots>max+1e-9 || lots*loss>cap+1e-7) return null;
    return {cap,lots,loss:lots*loss};
  }
  function quote(q,now) {
    if (!q || q.source!=='mt5' || q.broker!=='Exness' || !/^XAUUSD[\w.-]{0,12}$/.test(q.symbol)
        || ![q.bid,q.ask].every(Number.isFinite) || !(q.bid>0 && q.ask>=q.bid)
        || !Number.isInteger(q.digits) || q.digits<0 || q.digits>8 ||
        !Number.isSafeInteger(q.tickAt) || q.tickAt<=0 || q.tickAt>now+3000) return null;
    return {symbol:q.symbol, time:q.tickAt, bid:q.bid.toFixed(q.digits),ask:q.ask.toFixed(q.digits),
      spread:(q.ask-q.bid).toFixed(q.digits),fresh:now-q.tickAt<15000};
  }
  function endpoint(value) {
    try {
      const u=new URL(value);
      if (u.username||u.password||u.search||u.hash||u.pathname!=='/') return '';
      if (u.origin==='http://127.0.0.1:8765' || u.origin==='http://localhost:8765' ||
         (u.protocol==='https:' && !u.port && /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(u.hostname))) return u.origin;
    } catch {}
    return '';
  }
  function hit(rule,p,at,now) {
    return Number.isFinite(p) && p>0 && Number.isFinite(at) && at>=rule.since && now-at<15000 && at<=now+3000 &&
      (rule.direction==='up' ? p>=rule.level : rule.direction==='down' && p<=rule.level);
  }
  // Пересечение уровня: оба тика свежие и из одного подключения. Первое значение, пауза и новое подключение только задают точку отсчёта.
  function cross(rule,prev,next,now) {
    if (!prev || !next || prev.gen!==next.gen || next.at-prev.at>15000 || next.at<prev.at || prev.at<rule.since) return false;
    return hit(rule,next.p,next.at,now) && (rule.direction==='up' ? prev.p<rule.level : prev.p>rule.level);
  }
  function periodKey(t,kind) {
    const key=tashDay(t);
    if (kind==='month') return key.slice(0,7);
    if (kind==='week') return tashDay(midnight(key)-((new Date(t+5*hour).getUTCDay()+6)%7)*day);
    return key;
  }
  function history(input,pair,period,initial) {
    const list=input.filter(x=>(!pair||x.pair===pair) && ['tp','sl','be'].includes(x.outcome)
      && Number.isFinite(x.pnl) && Number.isFinite(x.end) && x.end>0 && x.end<8640000000000000-day)
      .sort((a,b)=>a.end-b.end);
    const points=[initial],days=new Map(),groups=new Map();
    let net=0;
    for (const x of list) {
      net+=x.pnl; points.push(initial+net);
      for (const [map,key] of [[days,tashDay(x.end)],[groups,periodKey(x.end,period)]]) {
        const row=map.get(key)||{net:0,n:0,tp:0,sl:0};
        row.net+=x.pnl; row.n++; if(x.outcome!=='be') row[x.outcome]++;
        map.set(key,row);
      }
    }
    return {points,days,groups,net,n:list.length,estimated:list.filter(x=>x.estimated).length};
  }
  function calendar(j) {
    if (!Array.isArray(j)) throw Error('JSON');
    const items=j.slice(0,2000).filter(x=>x && typeof x.date==='string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(x.date)).map(x=>({t:Date.parse(x.date),cur:x.country,title:x.title,imp:x.impact,
       fc:String(x.forecast||'').slice(0,40),prev:String(x.previous||'').slice(0,40)}))
       .filter(x=>x.t>0 && /^[A-Z]{3}$/.test(x.cur) && typeof x.title==='string' && x.title.length<=220
         && ['High','Medium','Low','Holiday'].includes(x.imp)).sort((a,b)=>a.t-b.t);
    if(!items.length) throw Error('No events');
    return items;
  }
  const api={day,hour,tashDay,midnight,duration,timeframe,heat,relative,sessions,sessionLeft,sizeLot,quote,endpoint,hit,cross,periodKey,history,calendar};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else root.DeskMath=api;
})(globalThis);
