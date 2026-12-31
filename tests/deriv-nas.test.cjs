const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const M = require('../site/desk-math.js');
const plain = x => JSON.parse(JSON.stringify(x));
function setup(){
  const sockets=[], timers=new Map(), on={}, window={addEventListener(k,f){on[k]=f}}, navigator={onLine:true};
  const document={hidden:false,addEventListener(k,f){on[k]=f}};
  let id=0, clock=0;
  class Clock extends Date { static now(){return Date.now()+clock} constructor(...a){super(...(a.length?a:[Date.now()+clock]))} }
  class WebSocket {
    constructor(){this.readyState=0;this.sent=[];sockets.push(this)}
    send(d){this.sent.push(JSON.parse(d))}
    close(){this.closed=true;this.readyState=3}
    open(){this.readyState=1;this.onopen?.()}
    get(d){this.onmessage?.({data:JSON.stringify(d)})}
  }
  vm.runInNewContext(fs.readFileSync('site/deriv-nas.js','utf8'),{window,navigator,document,WebSocket,Date:Clock,console,
    setTimeout(f,ms){timers.set(++id,{f,ms});return id},clearTimeout(i){timers.delete(i)}});
  return {feed:window.NasFeed,sockets,on,navigator,document,skip(ms){clock+=ms},
    fire(){const list=[...timers];timers.clear();for(const [,t] of list){clock+=t.ms;t.f()}},now:()=>Math.floor((Date.now()+clock)/1000)};
}
const tick=(epoch,quote,symbol='OTC_NDX')=>({tick:{epoch,quote,symbol},req_id:3});

test('NAS100 asks Deriv for OTC_NDX only and never touches the gold feed',()=>{
  const x=setup(), off=x.feed.subscribe(()=>{}); x.sockets[0].open();
  for (const q of x.sockets[0].sent) assert.equal(q.ticks??q.ticks_history,'OTC_NDX');
  const src=fs.readFileSync('site/deriv-nas.js','utf8').replace(/^\s*\/\/.*$/gm,'');
  assert.ok(!/frxXAUUSD|GoldFeed|binance|QQQ|OANDA/i.test(src));
  assert.ok(!fs.readFileSync('site/deriv-gold.js','utf8').includes('OTC_NDX'));
  off(); assert.ok(x.sockets[0].closed);
});
test('statuses: waiting, live, stale after 15 s, offline, confirmed closed, recovery',()=>{
  const x=setup(), seen=[]; x.feed.subscribe(q=>seen.push(q.kind));
  assert.equal(x.feed.state.kind,'waiting');
  x.sockets[0].open(); assert.equal(x.feed.state.kind,'waiting');
  // Последняя известная цена из истории не даёт зелёный статус
  x.sockets[0].get({req_id:1,echo_req:{ticks_history:'OTC_NDX'},history:{times:[x.now()-2],prices:[30000]}});
  assert.equal(x.feed.state.kind,'stale'); assert.equal(x.feed.state.value,'30000.00');
  x.sockets[0].get(tick(x.now(),30001)); assert.equal(x.feed.state.kind,'live');
  x.skip(15001); assert.equal(x.feed.state.kind,'stale');
  x.navigator.onLine=false; x.on.offline(); assert.equal(x.feed.state.kind,'offline');
  x.navigator.onLine=true; x.on.online(); x.sockets.at(-1).open();
  x.sockets.at(-1).get({req_id:3,error:{code:'MarketIsClosed'}}); assert.equal(x.feed.state.kind,'closed');
  x.sockets.at(-1).get(tick(x.now(),30050)); assert.equal(x.feed.state.kind,'live');
  x.sockets.at(-1).onclose(); assert.equal(x.feed.state.kind,'offline');
  const n=x.sockets.length, gen=x.feed.state.generation; x.fire(); assert.equal(x.sockets.length,n+1);
  x.sockets.at(-1).open(); assert.equal(x.feed.state.generation,gen+1); assert.equal(x.feed.state.kind,'stale');
  assert.ok(seen.includes('live'));
});
test('silence is stale, a socket that never opened is offline, hidden tab opens nothing',()=>{
  const x=setup(); x.feed.subscribe(()=>{}); x.fire(); assert.equal(x.feed.state.kind,'offline');
  x.fire(); x.sockets.at(-1).open(); x.sockets.at(-1).get(tick(x.now(),30000));
  x.fire(); assert.equal(x.feed.state.kind,'stale');
  const n=x.sockets.length; x.document.hidden=true; x.on.visibilitychange(); assert.equal(x.sockets.length,n);
});
test('foreign, late, old and broken ticks are rejected',()=>{
  const x=setup(); x.feed.subscribe(()=>{}); const ws=x.sockets[0]; ws.open(); const t=x.now();
  ws.get(tick(t,3560,'frxXAUUSD')); ws.get({tick:{epoch:t,quote:3560},echo_req:{ticks:'OTC_NDX'}});
  assert.equal(x.feed.state.kind,'waiting');
  ws.get(tick(t,30000)); ws.get(tick(t-5,1)); ws.get(tick(t+60,2)); ws.get(tick(t,-3)); ws.get(tick(t,'x'));
  assert.equal(x.feed.state.value,'30000.00');
  const old=ws.onmessage; x.document.hidden=true; x.on.visibilitychange(); x.document.hidden=false; x.on.visibilitychange();
  old({data:JSON.stringify(tick(t,5))}); assert.equal(x.feed.state.value,'30000.00');
});
test('candles: order, duplicates, bad OHLC, empty history, wrong symbol, unknown interval, no filled breaks',async()=>{
  const x=setup(), row=(epoch,o=10)=>({epoch,open:o,high:o+2,low:o-1,close:o+1}), t=1700000100;
  let p=x.feed.candles('5m',50), ws=x.sockets.at(-1); ws.open(); assert.equal(ws.sent[0].granularity,300);
  ws.get({echo_req:ws.sent[0],candles:[row(t+3000),row(t),row(t,11),{...row(t+300),high:1},row(t+300,12)]});
  assert.deepEqual(plain(await p).map(r=>[r[0]/1000-t,r[1]]),[[0,11],[300,12],[3000,10]]);
  assert.equal(x.feed.candles('5m',50),p); assert.notEqual(x.feed.candles('5m',50,true),p);
  p=x.feed.candles('1h',50); ws=x.sockets.at(-1); ws.open(); ws.get({echo_req:ws.sent[0],candles:[]}); await assert.rejects(p,/пустая/);
  p=x.feed.candles('4h',50); ws=x.sockets.at(-1); ws.open(); ws.get({echo_req:{ticks_history:'frxXAUUSD',granularity:14400},candles:[row(t)]}); await assert.rejects(p);
  p=x.feed.candles('15m',50); ws=x.sockets.at(-1); ws.open(); ws.get({error:{code:'InvalidGranularity'}}); await assert.rejects(p,/InvalidGranularity/);
  await assert.rejects(x.feed.candles('3m',50),/нет интервала/);
});
test('gap recovery: server candles win, the forming bar keeps both extremes, minutes stay in order',()=>{
  const x=setup();
  assert.deepEqual(plain(x.feed.merge([[1,10,11,9,10],[2,10,15,9,12]],[[1,10,12,8,11],[2,10,13,7,11],[4,11,12,10,12]])),
    [[1,10,12,8,11],[2,10,15,7,11],[4,11,12,10,12]]);
  x.feed.subscribe(()=>{},true); const ws=x.sockets[0]; ws.open(); assert.ok(ws.sent.some(q=>q.granularity===60));
  const m=Math.floor(x.now()/60)*60;
  ws.get(tick(x.now(),30010));
  ws.get({req_id:2,echo_req:{ticks_history:'OTC_NDX'},candles:[{epoch:m-120,open:1,high:2,low:1,close:2},{epoch:m,open:30000,high:30005,low:29990,close:30001}]});
  const b=plain(x.feed.minutes()); assert.equal(b.length,2);           // пропущенная минута не нарисована
  assert.deepEqual(b[1],{t:m*1000,o:30000,h:30010,l:29990,c:30001});
});
test('price alert fires only on a real crossing by fresh ticks of one connection',()=>{
  const n=Date.now(), up={direction:'up',level:100,since:n-60000}, down={...up,direction:'down'};
  const q=(p,ago=0,gen=1)=>({p,at:n-ago,gen});
  assert.equal(M.cross(up,undefined,q(101),n),false);                   // первое значение
  assert.equal(M.cross(up,q(99,1000),q(100),n),true);
  assert.equal(M.cross(up,q(101,1000),q(102),n),false);                 // уже выше уровня
  assert.equal(M.cross(up,q(99,16000),q(101),n),false);                 // пауза
  assert.equal(M.cross(up,q(99,1000,1),q(101,0,2),n),false);            // новое подключение
  assert.equal(M.cross(up,q(99,70000),q(101,60000),n),false);           // старые тики
  assert.equal(M.cross(down,q(101,1000),q(100),n),true);
  assert.equal(M.cross(down,q(99,1000),q(98),n),false);
});
test('site: NAS100 has its own chart, no OANDA widget, gold trades stay on gold',()=>{
  const html=fs.readFileSync('site/index.html','utf8'), chart=fs.readFileSync('site/chart.js','utf8');
  assert.match(html,/id: 'nas', label: 'NAS100',[^}]*dv: 'NAS100' \}/); assert.ok(!html.includes('NAS100USD'));
  assert.match(chart,/if \(isGold\(\)\) trMarks/); assert.match(chart,/isGold = \(\) => \/\^\(XAU\|PAXG\)\//);
  for (const f of ['index.html','volume.html']) assert.match(fs.readFileSync('site/'+f,'utf8'),/deriv-nas\.js/);
});
