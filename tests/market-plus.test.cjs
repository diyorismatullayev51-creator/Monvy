const test = require('node:test');
const assert = require('node:assert/strict');
const {missing,stats,session,major,warning,closed,aggregate,analyze}=require('../site/market-plus.js');
const now=Date.UTC(2026,11,24,12);
function sample(minutes) {
  return Array.from({length:301},(_,i)=>[now+(i-300)*minutes*60000,100+i,100.5+i,99+i,100+i]);
}
test('Peak-to-trough drawdown in closing order, breakeven resets streak',()=>{
  const rows=[-2,10,-4,-5,0,-1].map((pnl,end)=>({pnl,end})).reverse();
  assert.deepEqual(stats(rows),{n:6,net:-2,dd:10,run:1,longest:2,wins:1});
  assert.equal(stats([]).dd,0);
});
test('UTC session boundaries',()=>{
  assert.deepEqual([0,7,13,21].map(h=>session(h*3600000)),['Азия 00–07','Лондон 07–13','Нью-Йорк 13–21','Поздняя 21–24']);
});
test('USD releases and stale calendar',()=>{
  for (const title of ['Core CPI m/m','Non-Farm Employment Change','FOMC Statement','NFP']) assert.ok(major({cur:'USD',title}));
  assert.ok(!major({cur:'EUR',title:'CPI'}));
  const j={at:new Date(now).toISOString(),items:[{cur:'USD',title:'NFP',t:now+1800000}]};
  assert.match(warning(j,now),/NFP/);
  assert.equal(warning(j,now+46*60000),'');
  assert.match(warning(j,now+86400000),/устарел/);
  assert.match(warning(null,now),/недоступен/);
});
test('Only complete aligned groups and closed candles',()=>{
  const m=sample(5);
  assert.equal(closed(m,5,now).length,300);
  m.splice(1,1);
  assert.equal(aggregate(closed(m,5,now),5,3).length,99);
});
test('Scanner ignores unfinished breakout reversal, stale bars and short history',()=>{
  const m=sample(5), h=sample(60);
  m[300]=[now,1,1,1,1];
  assert.match(analyze(m,h,now),/Пробой вверх/);
  assert.match(analyze(m,h,now+600000),/Нет свежих/);
  assert.match(analyze([],h,now),/Мало истории/);
  m.splice(297,1);
  assert.doesNotMatch(analyze(m,h,now),/Пробой вверх/);
});
test('Daily market break keeps the last complete H4 candle usable',()=>{
  const m=sample(5), h=sample(60).filter(x=>x[0]!==now-7*3600000 && x[0]!==now-3*3600000);
  assert.match(analyze(m,h,now),/H4↑/);
});
test('strategies without closed trades are still listed',()=>{
  assert.deepEqual(missing(['EMA 1h','BANK ENTRY 1h'],new Map([['EMA 1h',[]]])),['BANK ENTRY 1h']);
  assert.deepEqual(missing([],new Map()),[]);
});
