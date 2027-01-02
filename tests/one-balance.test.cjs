'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../site/index.html'),'utf8');
const block=html.slice(html.indexOf('  const ekey = e =>'),html.indexOf('  function sigCard2(ev)'));
const at='2026-12-28T02:00:00.000Z', K=at+'|XAUUSD', T=Date.parse(at)+36e5;
const ev=res=>({at,trade:{side:'SELL',entry:3595.19,stop:3617.3,lot:.01},result:{res}});
function page(saved={}) {
  const store={v:JSON.stringify(saved)};
  const c={btoa,atob,journal:{events:[ev('open')]},localStorage:{getItem:()=>store.v,setItem:(k,v)=>{store.v=v;}},symOf:()=>'XAUUSD',safeTrade:t=>t,escH:v=>v,Date};
  return {store,...vm.runInNewContext(block+';({withManual,manClosed})',c)};
}
const mine=[['h4-ema-1798423200000',3595.19],['h4-cvd-1798459200000',3577.71],['h4-brk-1798560000000',3546.01]].map(([id,entry])=>({...ev('open'),id,trade:{side:'SELL',entry,stop:entry+40,lot:.01}}));
test('three owner closes are built in: an empty browser shows the same +207.06 $',()=>{
  const p=page(), L=mine.map(e=>p.withManual(e).result);
  assert.ok(L.every(r=>r.res==='tp'&&r.manual));assert.equal(+L.reduce((a,r)=>a+r.move,0).toFixed(2),207.06);
  assert.equal(p.withManual(ev('open')).result.res,'open','чужие сделки не закрываются');
});
test('a close saved on the phone wins over the built-in one and new closes still work',()=>{
  const p=page({[mine[0].id]:{at:T,px:3500},[K]:{at:T,px:3504}});
  assert.equal(p.withManual(mine[0]).result.px,3500);assert.equal(p.withManual(mine[1]).result.px,3503.95);
  assert.equal(+p.withManual(ev('open')).result.move.toFixed(2),91.19);
});
