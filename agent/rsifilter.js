// Проверка: RSI(2) на 1h как фильтр к сигналам бота (site/backtest.json). Запуск: NODE_USE_ENV_PROXY=1 node agent/rsifilter.js
const {candles}=require('./feed.js');
(async()=>{
const j=require('../site/backtest.json');
const b=(await candles('1h',{from:Date.parse('2022-11-01')},'binance')).bars;
const c=b.map(x=>x.close), rsi=new Array(c.length).fill(50);let g=0,l=0;
for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],u=Math.max(d,0),dn=Math.max(-d,0);if(i<=2){g+=u/2;l+=dn/2}else{g=(g+u)/2;l=(l+dn)/2}rsi[i]=l===0?100:100-100/(1+g/l)}
const idx=new Map(b.map((x,i)=>[x.t,i]));
const SPLIT=Date.parse('2025-01-01T00:00:00Z');
const rows=[];
for(const r of j.rows){const t=Date.parse(r[0]+'Z');const h=Math.floor(t/36e5)*36e5-36e5;const i=idx.get(h);if(i==null)continue;rows.push({t,side:r[1],r:r[4],rsi:rsi[i]})}
const st=a=>{const n=a.length;if(!n)return '—';const s=a.reduce((x,y)=>x+y.r,0),w=a.filter(x=>x.r>0).length;return `${String(n).padStart(3)} сд · ${(100*w/n).toFixed(0)}% · ${s.toFixed(1).padStart(5)}R · ср ${(s/n).toFixed(2)}R`};
const sets={
 'все сигналы':()=>true,
 'A: откат в сторону сделки (BUY RSI2<50 / SELL >50)':x=>x.side>0?x.rsi<50:x.rsi>50,
 'B: сильный откат (BUY RSI2<20 / SELL >80)':x=>x.side>0?x.rsi<20:x.rsi>80,
 'C: против отката (BUY RSI2>50 / SELL <50)':x=>x.side>0?x.rsi>=50:x.rsi<=50,
 'D: в экстремуме против сделки (BUY RSI2>80 / SELL <20)':x=>x.side>0?x.rsi>80:x.rsi<20};
for(const k in sets){const a=rows.filter(sets[k]);console.log(k.padEnd(56),'\n   2023–24:',st(a.filter(x=>x.t<SPLIT)),'\n   2025–26:',st(a.filter(x=>x.t>=SPLIT)),'\n   всего  :',st(a))}
console.log('side значения:',[...new Set(rows.map(x=>x.side))]);
})();
