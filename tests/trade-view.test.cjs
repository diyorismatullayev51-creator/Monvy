'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const window={};vm.runInNewContext(fs.readFileSync(require.resolve('../site/trade-view.js'),'utf8'),{window});
const V=window.TradeView, bar=(time,low,high)=>({time,low,high});
test('timeframe grows with trade length',()=>{
  assert.deepEqual([300,35*60,11*3600,3*86400,30*86400].map(V.pickTf),['1m','1m','15m','1h','4h']);
});
test('entry and exit land on a candle that really traded the price, within five minutes',()=>{
  const b=[bar(0,10,12),bar(60,11,13),bar(120,14,16),bar(900,20,21)];
  assert.equal(V.snap(b,60,15),120);assert.equal(V.snap(b,60,12),60);
  assert.equal(V.snap(b,60,20.5),60);   // цена есть только далеко: остаёмся на своём времени
});
test('best price ignores entry and exit candles and respects direction',()=>{
  const b=[bar(0,1,99),bar(1,8,12),bar(2,7,11),bar(3,1,99)];
  assert.equal(V.best(b,0,3,-1).price,7);assert.equal(V.best(b,0,3,1).price,12);assert.equal(V.best(b,0,1,1),null);
});
