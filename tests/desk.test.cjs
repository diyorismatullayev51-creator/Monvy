'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const M=require('../site/desk-math.js');
const h=M.hour, zero=Date.UTC(2026,11,30), end=zero+24*h, now=end+18000;
const bars=Array.from({length:24},(_,i)=>[zero+i*h,100+i,102+i,99+i,101+i]);

test('heat uses 24 closed H1 candles only and rejects a partial series',()=>{
  const r=M.heat([...bars,[end,124,999,99,900]],now);
  assert.equal(r.change,24);
  assert.equal(r.end,end);assert.ok(r.vol>0);
  assert.deepEqual(M.heat([...bars].reverse(),now),r);
  assert.equal(M.heat(bars.slice(1),now),null);
  assert.equal(M.heat([...bars.slice(1),bars[1]],now),null);
  assert.equal(M.heat([[zero,1,3,2,4],...bars.slice(1)],now),null);
  assert.equal(M.heat(bars,now+h),null);
  assert.equal(M.relative(5,false),5);
  assert.ok(Math.abs(M.relative(25,true)+20)<1e-8);
});

test('no countdown on a missing, future or already closed candle',()=>{
  assert.equal(M.timeframe(end,60000,now),'00:42');
  assert.equal(M.timeframe(end,300000,now),'04:42');
  assert.equal(M.timeframe(end,900000,now),'14:42');
  assert.equal(M.timeframe(end,60000,end+60000),'—');
  assert.equal(M.timeframe(undefined,60000,now),'—');
  assert.equal(M.timeframe(now+1,h,now),'—');
});

test('Tashkent boundaries are UTC+5 and weeks start on Monday',()=>{
  const a=Date.UTC(2026,11,31,19);
  assert.equal(M.periodKey(a-1,'day'),'2026-12-31');
  assert.equal(M.periodKey(a,'day'),'2027-01-01');
  assert.equal(M.periodKey(a,'month'),'2027-01');
  assert.equal(M.periodKey(a,'week'),'2026-12-28');
  assert.equal(M.periodKey(a+3*M.day,'week'),'2027-01-04');
  assert.equal(M.midnight('2027-01-01'),a);
});

test('session hours observe London & NY daylight saving, including the Friday tail',()=>{
  const winter=M.sessions(Date.UTC(2026,0,12,14)),summer=M.sessions(Date.UTC(2026,5,8,14));
  assert.equal(new Date(winter[2].start).getUTCHours(),8);
  assert.equal(new Date(summer[2].start).getUTCHours(),7);
  assert.equal(new Date(winter[3].start).getUTCHours(),13);
  assert.equal(new Date(summer[3].start).getUTCHours(),12);
  assert.equal(M.sessions(Date.UTC(2026,5,12,20))[3].active,true);
  assert.equal(M.sessions(Date.UTC(2026,5,13,20))[3].active,false);
});

test('PnL is sorted by close time and filtered before aggregating; input stays unchanged',()=>{
  const rows=Object.freeze([
    {pair:'XAUUSD',pnl:-2,end:now,outcome:'sl',estimated:true},
    {pair:'BTCUSD',pnl:9,end:now-8,outcome:'tp'},
    {pair:'XAUUSD',pnl:4,end:now-4,outcome:'tp'},
    {pair:'XAUUSD',pnl:0,end:now-2,outcome:'be'},
    {pair:'XAUUSD',pnl:100,end:now,outcome:'open'},
    {pair:'XAUUSD',pnl:Infinity,end:now,outcome:'sl'},
    {pair:'BTCUSD',pnl:90,end:null,outcome:'tp'}
  ].map(Object.freeze));
  const r=M.history(rows,'XAUUSD','month',0);
  assert.deepEqual(r.points,[0,4,4,2]);
  assert.equal(r.estimated,1);
  assert.deepEqual(r.groups.get('2026-12'),{net:2,n:3,tp:1,sl:1});
  assert.deepEqual(M.history(rows,'','week',100).points,[100,109,113,113,111]);
  assert.equal(M.history(rows,'ETHUSD','day',0).n,0);
});

test('lot calculator uses manual tick value, floors to lot step and respects bounds',()=>{
  const x={balance:1000,risk:1,entry:3000,stop:2990,tick:.01,value:1,step:.01,min:.01,max:10};
  assert.deepEqual(M.sizeLot(x),{cap:10,lots:.01,loss:10});
  assert.equal(M.sizeLot({...x,stop:3010,balance:999}).lots,0);
  assert.equal(M.sizeLot({...x,stop:3010,balance:4990}).lots,.04);
  assert.equal(M.sizeLot({...x,stop:3010,balance:4990,max:.03}).lots,.03);
  assert.equal(M.sizeLot({...x,stop:3000}),null);
  assert.equal(M.sizeLot({...x,step:0}),null);
  assert.equal(M.sizeLot({...x,value:NaN}),null);
  assert.equal(M.sizeLot({...x,risk:101}),null);
});

test('MT5 quote enforces source, instrument, precision, time and spread',()=>{
  const q={source:'mt5',broker:'Exness',symbol:'XAUUSDm',bid:3000.123,ask:3000.213,digits:3,tickAt:now};
  assert.deepEqual(M.quote(q,now),{symbol:q.symbol,time:now,bid:'3000.123',ask:'3000.213',spread:'0.090',fresh:true});
  assert.equal(M.quote(q,now+15000).fresh,false);
  for(const extra of [{broker:'Other'},{source:'agent'},{symbol:'BTCUSD'},{ask:0},{bid:Infinity},
                       {ask:2999},{digits:9},{tickAt:now+3001},{tickAt:0}])
    assert.equal(M.quote({...q,...extra},now),null);
});

test('viewer accepts only loopback and a private HTTPS device hostname',()=>{
  for (const x of ['http://127.0.0.1:8765','http://localhost:8765','https://pc.tn.ts.net'])
    assert.equal(M.endpoint(x+'/'),x);
  for(const x of ['http://evil.net','https://pc.tn.ts.net/user','http://localhost:8765/api',
      'https://pc.tn.ts.net.evil.net','http://pc.tn.ts.net','https://a:b@pc.tn.ts.net','https://pc.tn.ts.net/?key=x'])
    assert.equal(M.endpoint(x),'');
});

test('alerts require a fresh tick after creation and matching direction',()=>{
  const up={since:now-1000,level:200,direction:'up'};
  assert.equal(M.hit(up,200,now,now),true);
  assert.equal(M.hit(up,201,now-1001,now),false);
  assert.equal(M.hit(up,201,now,now+15000),false);
  assert.equal(M.hit(up,201,now+5000,now),false);
  assert.equal(M.hit({...up,direction:'down'},199,now,now),true);
  assert.equal(M.hit(up,190,now,now),false);
});

test('calendar accepts explicit times, sorts by UTC, ignores malformed items',()=>{
  const a={country:'USD',date:'2026-12-31T13:00:00+05:00',title:'A',impact:'High'};
  const b={...a,title:'B',date:'2026-12-31T07:59:59Z'};
  assert.deepEqual(M.calendar([null,a,{...b,country:'?'},b]).map(x=>x.title),['B','A']);
  assert.throws(()=>M.calendar([{...a,date:'2026-12-31T13:00:00'}]));
  assert.throws(()=>M.calendar({}));
});

test('new UI files do not call trading APIs, read bot keys, or write to remote storage',()=>{
  for(const file of ['desk.js','desk-math.js']) {
    const text=fs.readFileSync(require.resolve('../site/'+file),'utf8');
    assert.doesNotMatch(text,/X-Key|monvy\.bot|\/api\/quote|\/api\/trade|\/order|agent-data|\/telegram|sendBeacon|XMLHttpRequest|(?<!\.)\b(POST|PUT|PATCH|DELETE)\b/i);
  }
});
