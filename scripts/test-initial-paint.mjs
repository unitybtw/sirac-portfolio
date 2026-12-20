import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile('index.html','utf8');
const source=html.match(/<script>\s*(\(\(\) => \{[\s\S]*?)<\/script>/)[1];
function boot({type='navigate',hash='',seen=false,reduced=false,storageBlocked=false}={}) {
  const preloads=[];const classes=new Set();const timers=[];const root={dataset:{},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)}};
  const storage=value=>({getItem(){if(storageBlocked)throw Error('blocked');return value}});
  vm.runInNewContext(source,{document:{documentElement:root,createElement:()=>({}),head:{append:link=>preloads.push(link)}},sessionStorage:storage(seen?'1':null),localStorage:storage('dark'),performance:{getEntriesByType:()=>[{type}]},location:{hash},matchMedia:()=>({matches:reduced}),setTimeout:callback=>timers.push(callback)});
  return {root,classes,timers,preloads};
}
let result=boot();assert.equal(result.root.dataset.enterMotion,'on');assert(result.classes.has('dark'));assert.equal(result.preloads.length,0,'Nothing heavy is fetched before the app mounts');
for (const options of [{type:'reload'},{type:'back_forward'},{hash:'#contact'}]) {
 result=boot(options);assert.equal(result.root.dataset.enterMotion,'off');
}
result=boot({storageBlocked:true});assert.equal(result.root.dataset.enterMotion,'on');assert.equal(result.timers.length,0);
assert(!html.includes('mini-crew-pending'),'No leftover intro can hide the page');
const app=await readFile('src/App.jsx','utf8');assert(!app.includes('window.scrollTo(0, 0)'));assert(!app.includes('immediate: true'));
const css=await readFile('src/index.css','utf8');assert(!/section:not\(#hero\)\s*\{[^}]*content-visibility:\s*auto/.test(css));
console.log('Initial paint: first visit, reload, history, anchors, blocked storage, no hidden root and no eager atlases passed.');

// The no-JS document must never paint as a competing layout before React mounts.
assert.match(html, /<div id="root">\s*<noscript>/);
assert(!html.includes('fonts.googleapis.com'));
assert(!html.includes('Early Theme Init'));
const fontCSS=await readFile('public/fonts/fonts.css','utf8');
const faces=[...fontCSS.matchAll(/@font-face\s*\{([^}]+)\}/g)];
assert.equal(faces.length,4);
for(const [,face] of faces) {
 assert.match(face,/font-display:\s*optional/);
 const name=face.match(/url\(\.\/([^)]+)\)/)[1];
 // the page is set in Inter; Outfit is only for the arcade, which loads it when it opens
 if(name.startsWith('inter')) assert(html.includes(`href="/fonts/${name}" as="font"`));
 else assert(!html.includes(`href="/fonts/${name}" as="font"`));
 const bytes=await readFile(`public/fonts/${name}`);
 assert.equal(bytes.subarray(0,4).toString(),'wOF2');
}
console.log('Typography: local variable fonts, early preloads, no late swaps, no competing static layout or theme bootstrap passed.');

