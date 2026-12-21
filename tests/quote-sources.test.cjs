const vm=require('vm'),fs=require('fs'),assert=require('assert/strict');
async function run(bot,age){
 const now=1800000030000, noop=()=>{}, timers=[];
 let socket;
 const window={addEventListener:noop};
 vm.runInNewContext(fs.readFileSync('site/mt5-quote.js','utf8'),{window,Date:class extends Date{static now(){return now}},document:{addEventListener:noop},navigator:{},localStorage:{getItem:()=>bot?'{"url":"https://example.com","key":"demo"}':null},setTimeout:(f,t)=>timers.push([f,t]),clearTimeout:noop,AbortController,AbortSignal,URL,WebSocket:class{constructor(){socket=this}},fetch:async()=>({ok:true,json:async()=>bot?{source:'mt5',bid:3500.123,ask:3501.123,symbol:'XAUUSDm',tickAt:now-age}:{price:3500.123,updatedAt:new Date(now-age).toISOString()}})});
 const q=window.MonvyQuote;q.active(true);await new Promise(setImmediate);
 if(age>30000){assert.equal(q.state.value,'—');return}
 assert.equal(q.state.value,'3500.123');assert.equal(q.state.src,bot?'MT5 Bid':'Gold API');
 const bar=()=>q.bar(Math.floor(now/60000)*60000,60000);
 assert.equal(bar().close,3500.123);
 if(!bot){
 for(const price of [3501,3504,3498,3502])socket.onmessage({data:JSON.stringify({tick:{epoch:now/1000,quote:price}})});
 const b=bar();assert.deepEqual([b.open,b.high,b.low,b.close],[3501,3504,3498,3502]);
 }
 timers.findLast(x=>x[1]===10000)[0]();assert.equal(q.state.value,'—');assert.equal(bar(),null)
}
(async()=>{for(const bot of [false,true])for(const age of [0,45000])await run(bot,age);console.log('OK')})();
