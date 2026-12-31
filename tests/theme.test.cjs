'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const src=fs.readFileSync(require.resolve('../site/theme.js'),'utf8');
function theme(saved,sysDark) {
  const window={};
  window.matchMedia=()=>({matches:!!sysDark});
  vm.runInNewContext(src,{window,localStorage:{getItem:()=>saved},document:{addEventListener(){},querySelector:()=>null,createElement:()=>({}),
    head:{querySelectorAll:()=>[],append(){}},documentElement:{classList:{add(){}}}}});
  return window.MonvyTheme;
}
test('light is the default, system follows the phone, a saved choice wins',()=>{
  assert.equal(theme(null).light,true);assert.equal(theme('light',true).light,true);assert.equal(theme('dark').light,false);
  assert.equal(theme('system',true).light,false);assert.equal(theme('system',false).light,true);
});
test('dark theme changes no colour',()=>{
  const t=theme('dark'), ctx={};
  assert.equal(t.light,false);assert.equal(t.color('#000000'),'#000000');assert.equal(t.canvas(ctx),ctx);
});
test('white theme: black becomes white, text dark, accents stay readable, buttons keep white labels',()=>{
  const t=theme('light');
  assert.equal(t.color('#000000'),'rgb(255,255,255)');assert.equal(t.color('#fff'),'rgb(0,0,0)');
  assert.equal(t.color('rgba(0,0,0,.6)'),'rgba(0,0,0,.6)');
  const [r,g,b]=t.color('#34d399').match(/\d+/g).map(Number);assert.ok(g>r&&g>b&&g<211);
  assert.match(t.css('.a{background:#6445d7;color:white}'),/background:#6445d7;color:white/);
  assert.match(t.css('.a{background:#101014;color:white}'),/color:rgb\(0,0,0\)/);
  assert.match(t.css('#fade{color-scheme:dark}'),/#fade\{color-scheme:light\}/);
});
test('manual drawing tools are gone from both charts',()=>{
  for (const f of ['index.html','chart.js','volume.html','volume.js','desk.css'])
    assert.doesNotMatch(fs.readFileSync(require.resolve('../site/'+f),'utf8'),/dtools|md-pencil|data-pen|setTool|drawPens|drawDrawings/,f);
});
