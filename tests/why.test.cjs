'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const W=require('../site/why.js'), H=require('../agent/h4sig.js'), C=require('../agent/cvdsig.js');
// Псевдослучайный рынок: будни, часовые свечи
function market(seed,n) {
  let x=seed, p=3000; const rnd=()=>(x=(x*16807)%2147483647)/2147483647, out=[];
  for (let i=0,t=Date.UTC(2026,0,5);out.length<n;i++,t+=36e5) {
    const o=p, c=o+(rnd()-.5)*18+Math.sin(i/150)*1.2, vol=100+rnd()*900; p=c;
    out.push({t,open:o,close:c,high:Math.max(o,c)+rnd()*6,low:Math.min(o,c)-rnd()*6,vol,buy:vol*rnd()});
  }
  return out;
}
test('site rules give exactly the same 4h and EMA signals as the bot',()=>{
  const seen={brk:0,cvd:0,ema:0};
  for (const seed of [11,222,3333]) {
    const h1=market(seed,6000);assert.deepEqual(W.toH4(h1),H.toH4(h1));
    for (const [b,kinds] of [[W.toH4(h1),['brk','cvd']],[W.toH1(h1),['ema']]]) {
      const a=W.prep(b), q=H.prep(b);
      for (const k of kinds) for (let i=210;i<b.length-1;i++) {
        const s=W.signal(k,b,a,i), t=H.signal(k,b,q,i);
        assert.equal(!!s,!!t,`${k} ${i}`);
        if (s) { seen[k]++;assert.deepEqual([s.d,s.entry,s.stop,s.at],[t.d,t.entry,t.stop,t.at]); }
      }
    }
  }
  for (const k in seen) assert.ok(seen[k]>3,k+' '+seen[k]);
});
test('site CVD divergences cover every CVD signal of the bot',()=>{
  const b=market(77,3000), div=W.swings(b).div, S=C.find(b);
  assert.ok(S.length>5);
  for (const s of S) { assert.equal(div[s.i].d,s.side);assert.ok(Math.abs(div[s.i].stop-s.stop)<1e-9); }
});
test('waiting ideas use closed candles only and never invent a CVD or EMA entry',()=>{
  const h1=market(5,5000), now=h1.at(-1).t+18e5, h4=W.toH4(h1);
  const brk=W.wait('brk',h4,'4h',now), ema=W.wait('ema',W.toH1(h1),'1h',now), cvd=W.wait('cvd',h1.slice(-400),'1h',now);
  assert.equal(ema.plan,null);assert.equal(cvd.plan,null);assert.ok(brk.lines.length>=2);
  const closed=h4.filter(x=>x.t+144e5<=now).slice(-20);
  if (brk.plan) assert.equal(brk.plan.entry,brk.plan.side==='BUY'?Math.max(...closed.map(x=>x.high)):Math.min(...closed.map(x=>x.low)));
});
