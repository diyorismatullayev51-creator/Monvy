/* ios-haptics 3.4.0, только hapticDrag: https://github.com/tijnjh/ios-haptics
   Наше изменение одно: hapticDrag(el, true) — короткое касание не гасится, переключатель щёлкает сам.

MIT License Copyright (c) 2025 tijn

Permission is hereby granted, free of
charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use, copy, modify, merge,
publish, distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to the
following conditions:

The above copyright notice and this permission notice
(including the next paragraph) shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF
ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
(()=>{function e(){return typeof navigator>`u`?!1:/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform===`MacIntel`&&navigator.maxTouchPoints>1}function t(t){return!!t&&typeof window<`u`&&e()}function n(){let e=document.createElement(`input`);return e.type=`checkbox`,e.setAttribute(`switch`,``),e.style.position=`absolute`,e.style.margin=`0`,e.addEventListener(`click`,e=>e.stopPropagation()),e}function r(e,t,n){let r=e.style.position,i=getComputedStyle(e).position===`static`;return i&&(e.style.position=`relative`),t.setAttribute(`aria-hidden`,`true`),t.style.position=`absolute`,t.style.inset=`0`,t.append(n),e.append(t),()=>{t.remove(),i&&e.style.position===`relative`&&(e.style.position=r)}}const i=new WeakMap;function a(){}function o(e,T){if(!t(e))return{trigger:a,destroy:a};let o=i.get(e);if(o)return o;let s=n();if(!(`switch`in s)||s.switch!==!0)return{trigger:a,destroy:a};let c=document.createElement(`div`);c.setAttribute(`data-haptic-drag`,``),Object.assign(c.style,{overflow:`clip`,pointerEvents:`none`,opacity:`0.01`}),s.tabIndex=-1,Object.assign(s.style,{top:`0`,left:`-14%`,width:`400%`,height:`100%`,direction:`ltr`,pointerEvents:`auto`,touchAction:`none`});let l=r(e,c,s),u=new AbortController,{signal:d}=u,f,p=0,m=!1,h=!1,g,_=0;function v(e){m=e,s.style.left=e?`-286%`:`-14%`}function y(){f?.abort(),f=void 0,window.clearTimeout(g),g=void 0}function b(e){if(!e.isTrusted||e.touches.length!==1)return;y(),cancelAnimationFrame(_),s.removeAttribute(`switch`),s.setAttribute(`switch`,``),v(s.checked),p=performance.now(),h=!1,f=new AbortController;let t={signal:f.signal,capture:!0,passive:!0};document.addEventListener(`touchstart`,y,t),document.addEventListener(`visibilitychange`,y,t),window.addEventListener(`blur`,y,t)}function x(){g=void 0,f&&(v(!m),s.getBoundingClientRect(),h=!0)}function S(){if(!f||g!==void 0)return;let e=225-(performance.now()-p);e>0?g=window.setTimeout(x,e):x()}function C(e){(!f||!h&&!(T&&performance.now()-p<225)||e.type===`touchcancel`||e.touches.length)&&(e.cancelable&&e.preventDefault(),s.removeAttribute(`switch`)),y(),cancelAnimationFrame(_),_=requestAnimationFrame(()=>{s.setAttribute(`switch`,``),v(s.checked)})}s.addEventListener(`touchstart`,b,{passive:!0,signal:d}),s.addEventListener(`touchend`,C,{passive:!1,signal:d}),s.addEventListener(`touchcancel`,C,{passive:!1,signal:d});let w={trigger:S,destroy(){d.aborted||(u.abort(),y(),cancelAnimationFrame(_),l(),i.delete(e))}};return i.set(e,w),w}window.hapticDrag=o;})();
