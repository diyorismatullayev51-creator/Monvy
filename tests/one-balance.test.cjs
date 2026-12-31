'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../site/index.html'),'utf8');
const block=html.slice(html.indexOf('  const ekey = e =>'),html.indexOf('  function sigCard2(ev)'));
const at='2026-12-28T02:00:00.000Z', K=at+'|XAUUSD', T=Date.parse(at)+36e5;
const ev=res=>({at,trade:{side:'SELL',entry:3595.19,stop:3617.3,lot:.01},result:{res}});
function page(saved={}) {
  const store={v:JSON.stringify(saved)};
  const c={btoa,atob,journal:{events:[ev('open')]},localStorage:{getItem:()=>store.v,setItem:(k,v)=>{store.v=v;}},symOf:()=>'XAUUSD',safeTrade:t=>t,escH:v=>v,Date};
  return {store,...vm.runInNewContext(block+';({withManual,packClosed,unpackClosed})',c)};
}
test('manual closes move to another browser by code and count the same there',()=>{
  const a=page({[K]:{at:T,px:3504}}), b=page();
  assert.equal(b.withManual(ev('open')).result.res,'open');
  assert.equal(b.unpackClosed(' '+a.packClosed()+'\n'),1);
  assert.deepEqual(JSON.parse(b.store.v),JSON.parse(a.store.v));
  const r=b.withManual(ev('open')).result;
  assert.equal(r.res,'tp');assert.equal(+r.move.toFixed(2),91.19);
  assert.equal(b.unpackClosed(a.packClosed()),0);
});
test('broken codes, unknown trades and impossible values are refused',()=>{
  const p=page(), code=x=>'MONVY1.'+btoa(JSON.stringify(x));
  for (const x of ['','abc','MONVY1.%%',code({a:1})]) assert.equal(p.unpackClosed(x),null,x);
  for (const x of [[['__proto__',T,3504]],[['x|XAUUSD',T,3504]],[[K,T,1]],[[K,T,-5]],[[K,1,3504]],[[K,T,'<b>']],[null]]) assert.equal(p.unpackClosed(code(x)),0,JSON.stringify(x));
});
