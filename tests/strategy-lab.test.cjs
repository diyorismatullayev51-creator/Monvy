const {test}=require('node:test'),assert=require('node:assert/strict'),lab=require('../site/strategy-lab.js');
const t=1700000100-1700000100%900;
const row=(i,o=100,h=100,l=100,c=100)=>[t+i*900,o,h,l,c];
const run=(a,cost=0)=>lab.run(a,[[0,1,1]],0,a.length,[1,2],cost);
test('entry is next open, both stop and TP touched gives stop, costs once',()=>{
 const r=run([row(0,95,130,50,95),row(1,100,105,95,100)],.25);
 assert.equal(r.total,-1.25);assert.equal(r.dd,1.25);
 assert.equal(run([row(0),row(1,100,103,100,102)],.25).total,1.75);
});
test('no entry across gap, gap through stop fills worse, never cross test boundary',()=>{
 assert.equal(run([row(0),row(3)]).n,0);
 const a=[row(0),row(1),row(2,96,97,95,96)];
 assert.equal(run(a).total,-4);
 assert.equal(lab.run(a,[[0,1,1]],0,2,[1,2],0).total,0);
});
test('reject malformed input and missing time zone',()=>{
 const a=Array.from({length:3000},(_,i)=>row(i));
 a[120]=a[119];
 assert.throws(()=>lab.evaluate(a));
 assert.throws(()=>lab.evaluate(a,-1));
 assert.ok(Number.isNaN(lab.parse('2025-10-02 12:00,1,1,1,1')[0][0]));
});
test('holdout prices cannot change parameters or validation',()=>{
 const a=Array.from({length:3400},(_,i)=>{
 const p=100+Math.sin(i/9)*2+i*.01;return row(i,p,p+1,p-1,p+.3);
 });
 const b=a.map((x,i)=>i<2720?x:row(i,90,92,80,85));
 const choices=x=>lab.evaluate(x).result.map(r=>[r.params,r.valid,r.accept]);
 assert.deepEqual(choices(a),choices(b));
});
test('four stored scenarios cover five strategies and matching time spans',()=>{
 const saved=require('../site/strategy-results.json');
 for(const key of ['0.20','0.40','0.80','1.20']){
  const s=saved[key];assert.equal(s.cost,+key);assert.equal(s.result.length,5);
  assert.ok(s.start<s.validation&&s.validation<s.check&&s.check<s.end);
  for(const r of s.result){
   assert.equal(r.stress.n,r.final.n);assert.ok(r.stress.total<=r.final.total);
   if(!r.accept)assert.deepEqual(r.final,r.baseline);
  }
 }
});
