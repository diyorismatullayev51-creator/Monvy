import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{context} from '../private-ai/worker.mjs';
const site='https://monvy-private.example.workers.dev',key='a'.repeat(64);
const req=(path,token=key,question='Новости',origin=site)=>new Request(site+path,{
  method:'POST',headers:{origin,authorization:'Bearer '+token},body:JSON.stringify({question})});
function fixture(){
  let saved=[],calls=0;
  return {OWNER_KEY:key,BRIEFS:{get:async()=>saved,put:async(k,v)=>{saved=JSON.parse(v)}},
    get calls(){return calls},AI:{run:async(model,{messages})=>{
      calls++;assert.ok(model.startsWith('@cf/google/'));assert.ok(!JSON.stringify(messages).includes(key));
      return {choices:[{message:{content:'Ответ'}}]};
    }}};
}
test('No personal access without matching key, service configuration and origin',async()=>{
  const env=fixture();
  for(const [request,code] of [[req('/chat','b'.repeat(64)),401],[req('/reports',''),401],[req('/chat',key,'x','https://example.org'),403],[req('/trade'),404],[req('/chat',key,'a'.repeat(601)),400]]){
    assert.equal((await worker.fetch(request,env)).status,code);
  }
  assert.equal((await worker.fetch(req('/chat'),{})).status,403);
  assert.equal(env.calls,0);
});
test('Stale sources, PAXG and simulation cannot substitute for live trades and gold',()=>{
  const n=Date.now(),at=new Date(n).toISOString();
  const j=context([{at,symbol:'PAXGUSDT',price:89},{events:[{at,trade:{side:'BUY'},action:{done:false},result:{res:'tp'}}]},
    {at:new Date(n-86400000).toISOString(),items:[{}]},null,{p:45,t:n-60000},{p:55,t:n+10},{p:65,t:n-1000}],n);
  assert.equal(j.prices['XAUUSD Deriv'],null);assert.equal(j.bot.symbol,'PAXGUSDT');
  assert.equal(j.prices['BTCUSDT Binance'],null);assert.equal(j.prices['ETHUSDT Binance'].price,65);
  assert.equal(j.journal7d[0].executionConfirmed,false);assert.equal(j.highImpact48h,null);
});
test('Only upcoming important releases in the next 48 hours',()=>{
  const n=Date.now(),at=new Date(n).toISOString(),items=[-1,10000,49*3600000].map(dt=>({imp:'High',cur:'USD',title:'Test',t:n+dt}));
  assert.equal(context([null,null,null,{at,items}],n).highImpact48h.length,1);
});
test('Chat never writes reports. Cron keeps three. Missing data cannot replace an archive',async t=>{
  const env=fixture();
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('last.json'))return Response.json({at:new Date().toISOString(),symbol:'PAXGUSDT',price:50});
    throw Error('offline');
  });
  const reports=async()=> (await (await worker.fetch(req('/reports'),env)).json()).reports;
  assert.equal((await (await worker.fetch(req('/chat'),env)).json()).text,'Ответ');
  assert.equal((await reports()).length,0);
  for(let i=0;i<4;i++)await worker.scheduled({},env);
  assert.equal((await reports()).length,3);
  globalThis.fetch.mock.mockImplementation(async()=>{throw Error('offline')});
  await assert.rejects(worker.scheduled({},env));
  assert.equal((await worker.fetch(req('/chat'),env)).status,503);
  assert.equal(env.calls,5);assert.equal((await reports()).length,3);
});
test('Public page contains no key or model output and cannot be embedded anywhere',async()=>{
  const r=await worker.fetch(new Request(site),fixture());
  assert.match(r.headers.get('content-security-policy'),/frame-ancestors https:\/\/diyorismatullayev51-creator.github.io/);
  const html=await r.text();assert.ok(!html.includes(key));assert.ok(!html.includes('innerHTML'));
});
test('Fetch options work on Cloudflare, redirects are rejected and model thinking is off',async t=>{
  const env=fixture(),run=env.AI.run;let options;
  env.AI.run=async(model,o)=>{options=o;return run(model,o)};
  const f=t.mock.method(globalThis,'fetch',async url=>url.includes('last.json')?
    Response.json({at:new Date().toISOString(),symbol:'PAXGUSDT',price:50}):new Response(null,{status:302,headers:{location:'https://example.org'}}));
  const j=await (await worker.fetch(req('/chat'),env)).json();
  assert.equal(options.chat_template_kwargs.enable_thinking,false);
  assert.ok(f.mock.calls.length>5);
  for(const c of f.mock.calls)assert.equal(c.arguments[1].redirect,'manual');
  assert.equal(j.data.highImpact48h,null);assert.ok(Object.values(j.data.prices).every(x=>x===null));
});
test('Owner key is created on the device in the format the service accepts',async()=>{
  const html=await (await worker.fetch(new Request(site),{})).text();
  assert.match(html,/crypto\.getRandomValues\(new Uint8Array\(32\)\)/);assert.ok(!/fetch\([^)]*made/.test(html));
});
test('Remembered key stays on the service address and logout deletes it',async()=>{
  const html=await (await worker.fetch(new Request(site),{})).text();
  assert.match(html,/function forget\(\)\{keep\(''\);tell\('monvy:pass',''\);lock\(\);\}/);assert.match(html,/parent!==window&&e\.source===parent&&e\.data==='monvy:forget'/);
  const {readFile}=await import('node:fs/promises');
  assert.ok(!(await readFile(new URL('../site/index.html',import.meta.url),'utf8')).includes('monvy.owner.v1'));
});
test('Phone quotes fill only missing prices, stale and broken ones are ignored, reasons are reported',async t=>{
  const env=fixture(),run=env.AI.run;let sent;env.AI.run=async(m,o)=>{sent=o.messages;return run(m,o)};
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('last.json'))return Response.json({at:new Date().toISOString(),symbol:'PAXGUSDT',price:51.5,head:'тест'});
    if(url.includes('ETHUSDT'))return Response.json([{T:Date.now(),p:'77'}]);
    return new Response('',{status:451});
  });
  const n=Date.now(),chat=async quotes=>(await (await worker.fetch(new Request(site+'/chat',{method:'POST',headers:{origin:site,authorization:'Bearer '+key},
    body:JSON.stringify({question:'2+2?',previous:'Привет',reply:'Привет!',quotes})}),env)).json()).data;
  let d=await chat({XAUUSD:{p:3580,t:n},BTCUSDT:{p:49000,t:n-90000},ETHUSDT:{p:1,t:n}});
  assert.equal(d.prices['XAUUSD Deriv'].price,3580);assert.equal(d.prices['BTCUSDT Binance'],null);assert.equal(d.prices['ETHUSDT Binance'].price,77);
  assert.ok(d.missing.some(x=>x.startsWith('BTCUSDT: HTTP 451')));assert.ok(!d.missing.some(x=>x.startsWith('ETHUSDT')));
  assert.deepEqual(sent.at(-1),{role:'user',content:'2+2?'});assert.equal(sent.at(-2).content,'Привет!');
  assert.ok(!JSON.stringify(sent).includes('PAXG'));assert.ok(!JSON.stringify(sent).includes('51.5'));
  d=await chat({XAUUSD:{p:-5,t:n},BTCUSDT:'x'});assert.equal(d.prices['XAUUSD Deriv'],null);
  assert.equal((await chat(null)).prices['BTCUSDT Binance'],null);
});
test('NAS100 is a separate Deriv quote: own symbol, own age, one failed source does not block the rest',async t=>{
  const n=Date.now(),j=context([null,null,null,null,null,{p:9,t:n},null,{p:30123.4,t:n-1000}],n);
  assert.equal(j.prices['NAS100 Deriv OTC_NDX'].price,30123.4);assert.match(j.prices['NAS100 Deriv OTC_NDX'].at,/^\d{4}-/);
  assert.equal(j.prices['XAUUSD Deriv'],null);assert.equal(j.prices['BTCUSDT Binance'].price,9);
  assert.equal(context([null,null,null,null,{p:3560,t:n},null,null,{p:1,t:n-60000}],n).prices['NAS100 Deriv OTC_NDX'],null);
  // Поток Deriv: на запрос OTC_NDX приходит чужой тик, затем верный. Золото при этом недоступно.
  const env=fixture(),run=env.AI.run,asked=[];let sent;env.AI.run=async(m,o)=>{sent=o.messages;return run(m,o)};
  t.mock.method(globalThis,'fetch',async url=>{
    if(!url.includes('derivws'))return new Response('',{status:451});
    const on={},ws={accept(){},close(){},addEventListener(k,f){on[k]=f},send(d){
      const s=JSON.parse(d).ticks;asked.push(s);
      if(s==='frxXAUUSD')return on.error();
      for(const [symbol,quote] of [['frxXAUUSD',3560],['OTC_NDX',30111]])on.message({data:JSON.stringify({tick:{symbol,quote,epoch:Math.floor(Date.now()/1000)}})});
    }};
    return {status:101,webSocket:ws};
  });
  const d=(await (await worker.fetch(req('/chat',key,'Что по NASDAQ?'),env)).json()).data;
  assert.deepEqual(asked.sort(),['OTC_NDX','frxXAUUSD']);
  assert.equal(d.prices['NAS100 Deriv OTC_NDX'].price,30111);assert.equal(d.prices['XAUUSD Deriv'],null);
  assert.ok(d.missing.some(x=>x.startsWith('XAUUSD')));assert.ok(!d.missing.some(x=>x.startsWith('NAS100')));
  assert.equal(sent.at(-1).content,'Что по NASDAQ?');
  await worker.scheduled({},env);assert.match(sent.at(-1).content,/NAS100/);
});
test('Closed market: the last Deriv price is kept and labelled, only for Deriv pairs and only for a few days',async t=>{
  const n=Date.now(),h=3600000,env=fixture(),run=env.AI.run;let sent;env.AI.run=async(m,o)=>{sent=o.messages;return run(m,o)};
  const ws=()=>{const on={};return {accept(){},close(){},addEventListener(k,f){on[k]=f},send(d){const q=JSON.parse(d);
    if(q.ticks)return on.message({data:JSON.stringify({echo_req:q,error:{code:'MarketIsClosed'}})});
    on.message({data:JSON.stringify({echo_req:q,history:{times:[Math.floor((n-5*h)/1000)],prices:[q.ticks_history==='OTC_NDX'?27260:3577.5]}})});}}};
  let open=true;t.mock.method(globalThis,'fetch',async url=>url.includes('derivws')&&open?{status:101,webSocket:ws()}:new Response('',{status:429}));
  const chat=async quotes=>(await (await worker.fetch(new Request(site+'/chat',{method:'POST',headers:{origin:site,authorization:'Bearer '+key},body:JSON.stringify({question:'Что по золоту?',quotes})}),env)).json()).data;
  let d=await chat(null);assert.equal(d.prices['XAUUSD Deriv'].price,3577.5);assert.equal(d.prices['XAUUSD Deriv'].market,'закрыт');assert.equal(d.prices['NAS100 Deriv OTC_NDX'].price,27260);
  open=false;d=await chat({XAUUSD:{p:3577,t:n-5*h,closed:true},NAS100:{p:27000,t:n-7*24*h,closed:true},BTCUSDT:{p:49000,t:n-5*h,closed:true}});
  assert.equal(d.prices['XAUUSD Deriv'].market,'закрыт');assert.equal(d.prices['NAS100 Deriv OTC_NDX'],null);assert.equal(d.prices['BTCUSDT Binance'],null);
  assert.ok(d.missing.includes('XAUUSD: HTTP 429, взято с телефона'));assert.match(JSON.stringify(sent),/закрыт/);
  d=await chat({XAUUSD:{p:3577,t:n-5*h},ETHUSDT:{p:1600,t:n}});assert.equal(d.prices['XAUUSD Deriv'],null);
});
test('The page script is valid and shows a readable summary instead of raw data',async()=>{
  const html=await (await worker.fetch(new Request(site+'/'),fixture())).text(),js=html.match(/<script>([\s\S]*)<\/script>/)[1];
  new Function(js);const facts=new Function(js.match(/function facts\(d\)\{[\s\S]*?\n\}/)[0]+';return facts')();
  const s=facts({prices:{'XAUUSD Deriv':{price:3577.76,at:'2027-01-01 08:59',market:'закрыт'}},bot:null,highImpact48h:[],journal7d:[{}],missing:['XAUUSD: HTTP 429, взято с телефона','NAS100: HTTP 429']});
  assert.match(s,/Золото: 3577.76 · рынок закрыт · 2027-01-01 08:59\n/);assert.match(s,/NAS100: нет цены/);assert.match(s,/Цена с телефона: XAUUSD/);assert.match(s,/Не ответили: NAS100/);assert.doesNotMatch(s,/[{}]|null|undefined/);
});
test('Pass signs in without the key, expires, and dies with the key',async t=>{
  const env=fixture(),use=(p,path='/reports')=>{const r=req(path);r.headers.set('authorization','Pass '+p);return r;};
  const code=async(p,e=env,path)=>(await worker.fetch(use(p,path),e)).status;
  const {pass}=await (await worker.fetch(req('/reports'),env)).json();
  assert.match(pass,/^\d{13}\.[a-f0-9]{64}$/);assert.ok(!pass.includes(key));
  assert.equal(await code(pass),200);assert.equal(await code(pass,env,'/trade'),404);
  const [until,mac]=pass.split('.');
  assert.equal(await code((+until+1)+'.'+mac),401);assert.equal(await code(until+'.'+'0'.repeat(64)),401);
  assert.equal(await code(pass,{...env,OWNER_KEY:'b'.repeat(64)}),401);
  const far=new Request(use(pass));far.headers.set('origin','https://example.org');assert.equal((await worker.fetch(far,env)).status,403);
  const now=Date.now();t.mock.method(Date,'now',()=>now+61*864e5);assert.equal(await code(pass),401);
});
