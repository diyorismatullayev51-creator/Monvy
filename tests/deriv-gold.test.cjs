const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function setup(){
  const sockets=[], window={addEventListener(){}};
  class WebSocket {
    constructor(){sockets.push(this)}
    send(data){this.request=JSON.parse(data)}
    close(){this.closed=true}
    receive(data){this.onmessage?.({data:JSON.stringify(data)})}
  }
  vm.runInNewContext(fs.readFileSync('site/deriv-gold.js','utf8'),{
    window,navigator:{onLine:true},document:{addEventListener(){}},WebSocket,setTimeout(){},clearTimeout(){},console
  });
  return {feed:window.GoldFeed,sockets};
}
test('closed gold market, overlapping history and invalid ticks',()=>{
  const {feed,sockets}=setup();
  const off=feed.subscribe(()=>{}), ws=sockets[0];
  ws.onopen();
  const t=Math.floor(Date.now()/60000)*60-120;
  const frame={echo_req:{ticks_history:'frxXAUUSD'},req_id:1,
    history:{times:[t,t+60,t+61,t+62],prices:[3000,3001,2998,3002]}};
  ws.receive(frame); ws.receive(frame); ws.receive({error:{code:'MarketIsClosed'}});
  assert.equal(feed.state.kind,'closed');
  assert.equal(feed.state.value,'3002.00');
  assert.deepEqual({...feed.minutes().at(-1)},{t:(t+60)*1000,o:3001,h:3002,l:2998,c:3002,v:3,b:0});
  const tick={epoch:Math.floor(Date.now()/1000),quote:3004,symbol:'frxXAUUSD'};
  ws.receive({tick:{...tick,symbol:'frxEURUSD'}});
  assert.equal(feed.state.value,'3002.00');
  ws.receive({tick}); ws.receive({tick:{...tick,epoch:t,quote:1}});
  assert.equal(feed.state.kind,'live'); assert.equal(feed.state.value,'3004.00');
  off(); assert.ok(ws.closed);
});
test('Deriv OHLC accepts valid candles only and leaves missing minutes empty',async()=>{
  const {feed,sockets}=setup(), result=feed.candles('1m',50), ws=sockets[0];
  ws.onopen(); assert.equal(ws.request.granularity,60);
  const row={epoch:1700000040,open:10,high:12,low:9,close:11};
  ws.receive({echo_req:ws.request,candles:[row,{...row,epoch:row.epoch+60,high:3},{...row,epoch:row.epoch+120}]});
  const bars=await result;
  assert.equal(bars.length,2); assert.equal(bars[1][0]-bars[0][0],120000);
});

test('same-second history cannot roll back a live price',()=>{
  const {feed,sockets}=setup();
  const off=feed.subscribe(()=>{}), ws=sockets[0];
  ws.onopen();
  const t=Math.floor(Date.now()/1000);
  ws.receive({tick:{epoch:t,quote:3004,symbol:'frxXAUUSD'}});
  ws.receive({echo_req:{ticks_history:'frxXAUUSD'},req_id:1,history:{times:[t],prices:[2999]}});
  assert.equal(feed.state.value,'3004.00');
  assert.equal(feed.minutes().at(-1).v,1);
  ws.onclose();
  assert.equal(feed.state.kind,'stale');
  off();
});
test('gold volume estimate and absorption: big path, small body, closed candle only',()=>{
  const {feed}=setup();
  assert.equal(feed.path({o:10,h:14,l:8,c:11}),11);
  const calm=Array.from({length:12},()=>({o:10,h:11,l:9.5,c:10.8,v:2}));
  const low={o:10,h:10.4,l:6,c:10.2,v:3}, high={o:10,h:14,l:9.8,c:10.1,v:4};
  const got=JSON.parse(JSON.stringify(feed.absorbed([...calm,low,high,{...low}])));
  assert.deepEqual(got,[{i:12,buy:true},{i:13,buy:false}]);          // последняя свеча не закрыта
  assert.equal(feed.absorbed([...calm,{...low,v:2.5},calm[0]]).length,0);   // объём меньше 1.5 среднего
  assert.equal(feed.absorbed([...calm,{...low,c:6.5},calm[0]]).length,0);   // свеча с большим телом
});
