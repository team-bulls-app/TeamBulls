// Medidas por revisão. Nenhuma ação nem identificador deve ser persistido.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('modules/student-offline-health-v10_10_73.js','utf8');
let elapsed=200,active='screen-auth',activate,blocked=false;
const frames=[],events={},storage=new Map(),key='team-bulls-app-health-v1';
storage.set(key,JSON.stringify([{build:1,openings:2,totalMs:1000}]));
const document={
  hidden:false,createElement:()=>({}),head:{append(){}},
  getElementById:id=>id.startsWith('screen-')?{classList:{contains:()=>active===id}}:null,
  addEventListener:(name,fn)=>events[name]=fn
};
const window={addEventListener(){},performance:{now:()=>elapsed},TeamBullsUpdater:{build:2},
  requestAnimationFrame:fn=>frames.push(fn)};
const storageApi={getItem:k=>storage.get(k),setItem(k,v){if(blocked)throw Error('quota');storage.set(k,v);}};
vm.runInNewContext(src,{document,window,localStorage:storageApi,
  MutationObserver:class {constructor(fn){activate=fn;}observe(){}}
});
const paint=duration=>{elapsed+=duration;while(frames.length)frames.shift()();};
const tap=(login,trusted=true)=>events.click({isTrusted:trusted,target:{closest:selector=>
  (selector==='#btn-login')===login?{textContent:'sensitive-user-content'}:null}});
const visibility=hidden=>{document.hidden=hidden;events.visibilitychange();};
const stats=()=>JSON.parse(storage.get(key))[0];
const lines=()=>window.TeamBullsStudentOfflineHealth.metricLines();
assert.match(lines()[1],/0,50 s/);
tap(true);elapsed+=500;active='screen-home';activate();activate();paint(30);
assert.equal(stats().loginCount,1);
assert.equal(stats().loginMs,530);
tap(false,false);paint(5);assert.equal(stats().actionCount,0);
tap(false);tap(false);paint(40);
assert.equal(stats().actionCount,1);
assert.equal(stats().actionMs,40);
visibility(true);elapsed+=300000;visibility(false);visibility(false);paint(32);
assert.equal(stats().resumeMs,32);
assert.equal(stats().resumeCount,1);
visibility(true);visibility(false);visibility(true);paint(200);
assert.equal(stats().resumeCount,1);
blocked=true;visibility(false);paint(48);
assert.match(lines()[0],/Retomada visual: 40 ms em média \(2\)/);
assert.equal(storage.size,1);
assert.doesNotMatch(storage.get(key),/sensitive|screen-|loginStart|userId/);
console.log('PASS login, primeira ação, retomada, descarte em segundo plano, revisões antigas e armazenamento indisponível.');
