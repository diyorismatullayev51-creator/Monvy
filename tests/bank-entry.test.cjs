'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const R=require('../site/bank-rule.js'), {bankRun,judge,load,fine}=require('../agent/banksig.js'), W=require('../site/why.js');
const H=36e5, D=864e5, M15=9e5, DAY=Date.UTC(2026,8,9);                       // среда
const hr=(t,o,h,l,c)=>({t,open:o,high:h,low:l,close:c});
// Два дня роста, в 09:00 — прокол минимума прошлого часа и возврат; вход в 10:00
function up(mut={}) {
  const b=[];let p=3500;
  for (let t=DAY-D*2;t<DAY+9*H;t+=H) { b.push(hr(t,p,p+2,p-1,p+1));p+=1; }
  const q=b.at(-1);
  b.push({...hr(DAY+9*H,q.close-.5,q.high-.2,q.low-2,q.close+.5),...mut.sig}, hr(DAY+10*H,q.close+.6,q.close+1,q.close,q.close+.7));
  return b;
}
const flip=b=>b.map(x=>hr(x.t,8000-x.open,8000-x.low,8000-x.high,8000-x.close));
const m15=b=>b.flatMap(x=>[hr(x.t,x.open,x.high,x.low,x.open),hr(x.t+M15,x.open,x.open,x.open,x.open),hr(x.t+2*M15,x.open,x.open,x.open,x.open),hr(x.t+3*M15,x.open,Math.max(x.open,x.close),Math.min(x.open,x.close),x.close)]);

test('BANK ENTRY: BUY and mirrored SELL with a 45 pip stop and 2R target',()=>{
  const b=up(), i=b.length-2, s=R.signal(b,i), z=R.signal(flip(b),i);
  assert.equal(s.d,1);assert.equal(s.at,DAY+10*H);assert.equal(s.entry,b[i+1].open);
  assert.ok(Math.abs(s.entry-s.stop-4.5)<1e-9&&Math.abs(s.target-s.entry-9)<1e-9);
  assert.equal(z.d,-1);assert.ok(Math.abs(z.stop-z.entry-4.5)<1e-9);
});
test('BANK ENTRY: every condition is required',()=>{
  const b=up(), i=b.length-2, q=b[i-1];
  for (const sig of [{low:q.low},{high:q.high+1},{close:q.low-.5},{open:b[i].close+.1}]) assert.equal(R.signal(up({sig}),i),null,JSON.stringify(sig));
  const gap=b.filter((_,k)=>k!==i-1);assert.equal(R.signal(gap,gap.length-2),null,'пропуск часа');
  assert.equal(R.signal(b.slice(0,-1),i),null,'нет следующего часа');
  const bear=b.map(x=>x.t<DAY&&x.t>=DAY-D?{...x,open:8000-x.open,close:8000-x.close}:x);
  assert.equal(R.bias(bear,i).d1.d,-1);assert.equal(R.signal(bear,i),null,'день против');
});
test('BANK ENTRY: no lookahead — later candles do not change a signal',()=>{
  const b=up(), i=b.length-2, a=R.signal(b,i), c=b.map(x=>({...x}));
  Object.assign(c.at(-1),{high:9999,low:1,close:5000});c.push(hr(DAY+11*H,5000,5001,4999,5000));
  assert.deepEqual(R.signal(c,i),a);assert.equal(R.bias(b,i).h4.t,DAY+4*H,'4h 08–12 ещё не закрыта');
});
const src=b=>async(ms,from,now)=>m15(b).filter(x=>x.t>=from&&x.t<=now);
test('BANK ENTRY: one demo trade per signal, also after a restart',async()=>{
  const j={events:[]}, now=DAY+10*H+15e3, a=await bankRun(j,now,src(up()));
  assert.equal(a.length,1);const e=j.events[0];
  assert.deepEqual([e.origin,e.src,e.h4,e.sym,e.trade.lot,e.trade.stopPips,e.trade.targetPips,e.action.done],['bank','deriv',true,'XAUUSD',.01,45,90,false]);
  await bankRun(j,now+3e5,src(up()));delete j.bank;e.result={res:'sl',closedAt:now-H,move:-4.5};await bankRun(j,now+6e5,src(up()));
  assert.equal(j.events.length,1);
});
test('BANK ENTRY: skips when a trade is open, was still open at signal time, late, or market is closed',async()=>{
  const old=result=>({events:[{id:'x',at:new Date(DAY+5*H).toISOString(),origin:'bank',h4:true,trade:{side:'BUY',entry:3550,stop:3000,target:9000},result}]}), now=DAY+10*H+15e3;
  for (const j of [old({res:'open'}),old({res:'tp',closedAt:DAY+10*H})]) { assert.equal((await bankRun(j,now,src(up()))).length,0);assert.equal(j.events.length,1); }
  assert.equal((await bankRun({events:[]},now+40*6e4,src(up()))).length,0,'поздно');
  assert.equal((await bankRun({events:[]},Date.UTC(2026,8,12,10),()=>{throw Error('не должен спрашивать');})).length,0,'суббота');
});
test('BANK ENTRY: source failure changes nothing and the hour is checked again',async()=>{
  const j={events:[]}, now=DAY+10*H+15e3;
  await assert.rejects(bankRun(j,now,async()=>{throw Error('429');}));assert.deepEqual(j,{events:[]});
  assert.equal((await bankRun(j,now,src(up().slice(0,-1)))).length,0);assert.equal(j.bank,undefined);
  assert.equal((await bankRun(j,now+3e5,src(up()))).length,1);
});
test('BANK ENTRY: stop goes before target, gaps use the open price',()=>{
  const at=DAY, e={at:new Date(at).toISOString(),trade:{side:'BUY',entry:100,stop:95.5,target:109}};
  assert.deepEqual([judge(e,[hr(at,100,110,95,100)])].map(r=>[r.res,r.move,r.r])[0],['sl',-4.5,-1]);
  assert.equal(judge(e,[hr(at,100,101,99,100),hr(at+6e4,94,94,93,94)]).move,-6);
  const tp=judge(e,[hr(at-6e4,1,1,1,1),hr(at,100,109.5,99,109)]);assert.deepEqual([tp.res,tp.move,tp.r,tp.pips],['tp',9,2,90]);
  assert.equal(judge(e,[hr(at,100,101,99,100)]).res,'open');
  for (const age of [H,3*D,10*D]) assert.ok(age/fine(age)<=1400);
});
test('BANK ENTRY: loader rejects another symbol, errors and broken candles',async()=>{
  const fake=reply=>class { constructor(){setTimeout(()=>this.onopen());} send(q){this.q=JSON.parse(q);setTimeout(()=>this.onmessage({data:JSON.stringify(reply(this.q))}));} close(){} };
  const now=DAY+H, opt=reply=>({WS:fake(reply),retry:1});
  const good={epoch:DAY/1000,open:'1',high:'2',low:'1',close:'2'};
  const r=await load(6e4,DAY,now,opt(q=>{assert.equal(q.ticks_history,'frxXAUUSD');assert.equal(q.adjust_start_time,1);return{echo_req:q,candles:[good,{...good,epoch:DAY/1000+60,high:'0.5'},{...good,epoch:DAY/1000+61}]};}));
  assert.equal(r.length,1);
  await assert.rejects(load(6e4,DAY,now,opt(()=>({echo_req:{ticks_history:'frxEURUSD'},candles:[good]}))),/символу/);
  await assert.rejects(load(6e4,DAY,now,opt(()=>({error:{code:'X',message:'rate limit'}}))),/rate limit/);
});
test('site BANK idea uses closed hours and never invents an entry',()=>{
  const b=up(), i=b.length-2, now=DAY+10*H+18e5, w=W.bankWait(b,now), s=R.signal(b,i);
  assert.equal(w.plan,null);assert.equal(w.src,'deriv');assert.deepEqual(w.levels,w.d>0?[b[i].low]:[]);
  assert.ok(W.bankWhy(b,i,s).filter(x=>x.ok).length===2);
});
