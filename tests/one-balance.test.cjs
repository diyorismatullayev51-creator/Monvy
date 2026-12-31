'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../site/index.html'),'utf8');
const block=html.slice(html.indexOf('  const ekey = e =>'),html.indexOf('  function sigCard2(ev)'));
const ev=res=>({at:'t1',trade:{side:'SELL',entry:3595.19,stop:3617.3,lot:.01},result:{res}});
function page(saved) {
  const c={localStorage:{getItem:()=>saved,setItem(){}},symOf:()=>'XAUUSD',SYMS:{XAUUSD:{c:100}},safeTrade:t=>t,lotE:e=>e.trade.lot,fmt:v=>v.toFixed(2),usdS:v=>v.toFixed(2)+' $',escH:v=>v};
  return vm.runInNewContext(block+';({closeBtn,myLine})',c);
}
test('a personal exit mark is only a note: the bot trade stays open and the mark can be removed',()=>{
  const e=ev('open'), was=JSON.stringify(e), p=page(JSON.stringify({'t1|XAUUSD':{at:1,px:3500}}));
  assert.match(p.myLine(e),/3500\.00 · 95\.19 \$/);assert.match(p.closeBtn(e),/Убрать отметку/);
  assert.equal(JSON.stringify(e),was);
  assert.match(page('{}').closeBtn(e),/Отметить мой выход/);assert.equal(page('{}').myLine(e),'');
  assert.equal(page('{}').closeBtn(ev('tp')),'');
});
test('account totals use only the bot journal, never per-browser data',()=>{
  const render=html.slice(html.indexOf('  function renderSignals()'),html.indexOf('  const TVI ='));
  assert.doesNotMatch(render,/manClosed|myExit|sets\.lot|withManual/);
  assert.match(html,/const vLot = \(\) => 0\.04;/);
});
