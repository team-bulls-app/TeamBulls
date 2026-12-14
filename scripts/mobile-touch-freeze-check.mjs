import assertModule from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const boot=fs.readFileSync('boot_v10.js','utf8');
const interaction=fs.readFileSync('interaction_v10_10_9.js','utf8');
const styles=fs.readFileSync('styles_v10_10_9.css','utf8');
const index=fs.readFileSync('index.html','utf8');

function assert(condition,message){
  if(!condition){
    console.error('❌ '+message);
    process.exitCode=1;
  }
}

assert(boot.includes("window.__TEAM_BULLS_INTERACTION_V10101__=true"),'boot deve desativar o IIFE legado de pull-to-refresh em mobile/coarse');
assert(boot.includes("classList.remove('pull-refresh-running')"),'boot deve remover a trava pull-refresh-running de sessões presas');
assert(boot.includes('window.__TEAM_BULLS_REFRESHING__=false'),'boot deve liberar a flag global de refresh ao restaurar interação');
assert(boot.includes("window.addEventListener('pageshow',()=>{releaseInteraction();scan();}"),'pageshow deve restaurar a interação após BFCache/reabertura');
assert(boot.includes("document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){releaseInteraction();scan();}}"),'retorno ao app deve restaurar a interação');

const bootIndex=index.indexOf('boot_v10.js');
const interactionIndex=index.indexOf('interaction_v10_10_9.js');
assert(bootIndex>=0&&interactionIndex>bootIndex,'boot precisa executar antes do script legado de interação');

assert(interaction.includes('refreshStudentScreen()'),'O gesto deve recuperar o conteúdo da tela atual.');
assert(interaction.includes('bindPullToRefresh();\r\n    if(legacyInteractionBlocked)return;')||interaction.includes('bindPullToRefresh();\n    if(legacyInteractionBlocked)return;'),'O gesto novo precisa funcionar com o bloqueio da interação antiga.');
assert(!/location\.reload|prepareLatest|classList\.add\('pull-refresh-running'/.test(interaction),'Atualizar a tela não deve recarregar o app, trocar a versão nem travar toques.');

if(!process.exitCode)console.log('✅ Mobile touch freeze guard validado');

const core=fs.readFileSync('app_v10_10_9_core.js','utf8');
const reorder=core.slice(core.indexOf('let ACTIVE_REORDER_DRAG='),core.indexOf('async function persistDayOrder('));
const callbacks=new Map(),windowEvents=new Map(),items=[];
let writes=0,under=null;
const container={dataset:{},addEventListener:(name,fn)=>callbacks.set(name,fn),setPointerCapture(){},
  insertBefore(card,before){items.splice(items.indexOf(card),1);const i=before?items.indexOf(before):items.length;items.splice(i,0,card);},
  querySelectorAll(){return items;}};
function card(name){
  const classes=new Set();
  const element={name,parentElement:container,dataset:{reorderDay:name},classList:{add:cls=>classes.add(cls),remove:cls=>classes.delete(cls),contains:cls=>classes.has(cls)},closest(){return this;},getBoundingClientRect:()=>({top:0,height:100}),
    get nextSibling(){return items[items.indexOf(this)+1]||null;},get nextElementSibling(){return this.nextSibling;}};
  return element;
}
const first=card('A'),second=card('B');items.push(first,second);
const context=vm.createContext({
  container,window:{addEventListener:(name,fn)=>windowEvents.set(name,fn)},
  document:{addEventListener(){},elementFromPoint:()=>under},
  persistDayOrder:async()=>{writes++;},
});
vm.runInContext(reorder+"\nbindReorderContainer(container,'day','self');",context);
function dragToSecond(){
  callbacks.get('pointerdown')({target:first,pointerId:3,button:0,preventDefault(){},stopPropagation(){}});
  under=second;callbacks.get('pointermove')({pointerId:3,clientY:80,preventDefault(){}});
  assertModule.deepEqual(items.map(item=>item.name),['B','A']);
}
for(const interrupt of [()=>callbacks.get('pointercancel')({pointerId:3}),()=>callbacks.get('lostpointercapture')({pointerId:3}),()=>windowEvents.get('blur')()]){
  dragToSecond();interrupt();assertModule.deepEqual(items.map(item=>item.name),['A','B']);assertModule.equal(first.classList.contains('is-dragging'),false);assertModule.equal(writes,0);
}
dragToSecond();
await callbacks.get('pointerup')({pointerId:3,preventDefault(){},stopPropagation(){}});
assertModule.equal(writes,1,'A completed drag still saves the new order');
assertModule(!styles.includes('body.reorder-active #app'),'Dragging cannot disable tab scroll');
for(const [file,id,renderName] of [['modules/diet-scroll-fix-v10_10_9.js','screen-diet-detail','renderMealsList'],['modules/workout-ux-fix-v10_10_9.js','screen-workout','renderWorkout']]){
  const screen={id,classList:{contains:()=>true},scrollTop:0};
  const app={scrollTop:160,scrollHeight:1600,clientHeight:400};
  const pending=[];
  const browser={scrollY:0,innerWidth:390,[renderName]:()=>{app.scrollTop=0;}};
  const model=vm.createContext({window:browser,NAVIGATION_SEQ:0,requestAnimationFrame:fn=>pending.push(fn),setTimeout:fn=>pending.push(fn),
    document:{readyState:'complete',querySelector:()=>screen,getElementById:id=>id==='app'?app:screen,scrollingElement:{scrollTop:0,scrollHeight:400,clientHeight:400}}});
  vm.runInContext(fs.readFileSync(file,'utf8'),model);
  browser[renderName]();
  assertModule.equal(app.scrollTop,160,'Redrawing an open tab must preserve the scroll position');
  app.scrollTop=370;
  for(const callback of pending)callback();
  assertModule.equal(app.scrollTop,370,'A redraw must not undo a subsequent swipe');
}
console.log('PASS native scroll: interrupted reorder rolls back and redraws leave later gestures intact.');
