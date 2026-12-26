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
