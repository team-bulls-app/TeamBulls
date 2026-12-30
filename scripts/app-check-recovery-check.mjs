import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const core=readFileSync('app_v10_10_9_core.js','utf8');
const block=core.slice(core.indexOf('async function initOptionalAppCheck('),core.indexOf('function initFirebase(){'));
const next=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
  let time=100000,activations=0,loads=0,observer;
  const calls=[];
  const service={
    activate(provider,refresh){assert.equal(provider.key,'configured');assert.equal(refresh,true);++activations;},
    onTokenChanged(o){observer=o;},
    async getToken(force){calls.push(force);return service.answer();}
  };
  const appCheck=Object.assign(()=>service,{ReCaptchaEnterpriseProvider:class {constructor(key){this.key=key;}}});
  const ctx=vm.createContext({
    CFG:{appCheckSiteKey:'configured'},navigator:{onLine:true},firebase:{appCheck},
    Date:class extends Date {static now(){return time;}},
    loadSdkOnce:async()=>{loads++;return true;},withTimeout:async p=>p,
    TeamBulls107:{state:{}},dispatchEvent(){},CustomEvent:class {}
  });
  ctx.window=ctx;
  ctx.TB=ctx.TeamBulls107;
  vm.runInContext(block,ctx);
  const legacy=readFileSync('modules/v107-core.js','utf8');
  vm.runInContext(legacy.slice(legacy.indexOf('/* App Check compatível'),legacy.indexOf('/* Alterações consecutivas')),ctx);
  const config=readFileSync('config_v10_7.js','utf8');
  vm.runInContext(config.split('\n').find(line=>line.includes("if(typeof initOptionalAppCheck==='function'")),ctx);
  return {ctx,service,calls,advance:ms=>time+=ms,counts:()=>[loads,activations],observer:()=>observer};
}
const {ctx,service,calls,advance,counts,observer}=setup();
await Promise.all([ctx.prepareConnectionAttestation(),ctx.initOptionalAppCheck(),ctx.initOptionalAppCheck()]);
assert.deepEqual(counts(),[1,1],'Entrada e cadastro simultâneos precisam compartilhar uma única inicialização Enterprise.');
assert.deepEqual(calls,[],'Entrar não exige um token extra.');
const api=ctx.TeamBullsAppCheck;
assert.equal(api.status().state,'ready');
const valid=()=>({token:'private-synthetic'});
const denied=Object.assign(Error('sensitive-test'),{code:'appCheck/initial-throttle',customData:{httpStatus:403}});
service.answer=()=>{throw denied;};
const isDenied=e=>e.code==='team-bulls/app-check-denied'&&!e.message.includes('sensitive-test');
await Promise.all([false,false,false].map(force=>assert.rejects(api.getToken(force),isDenied)));
assert.deepEqual(calls,[false]);
assert.equal(api.status().state,'denied');
await assert.rejects(api.getToken(true),isDenied);
assert.equal(calls.length,1,'Repetição imediata durante a recusa.');
advance(61000);
service.answer=valid;
assert.deepEqual(await api.getToken(),valid());
assert.equal(api.status().state,'verified');
assert(!JSON.stringify(api.status()).includes('private-synthetic'));
let finish;
service.answer=()=>new Promise(resolve=>{finish=resolve;});
const cached=api.getToken(false),forced=api.getToken(true);
await next();service.answer=valid;finish(valid());
await Promise.all([cached,forced]);
assert.deepEqual(calls,[false,false,false,true],'A renovação explícita não pode reutilizar a consulta comum em andamento.');
observer().error(denied);
await assert.rejects(api.getToken(false),isDenied);
observer().next(valid());
assert.deepEqual(await api.getToken(false),valid());
const timeout=Object.assign(Error('unavailable'),{code:'appCheck/fetch-network-error'});
service.answer=()=>{throw timeout;};
await assert.rejects(api.getToken(),{code:'team-bulls/app-check-unavailable'});
assert.equal(api.status().state,'unavailable');
advance(61000);
service.answer=()=>({token:'   '});
await assert.rejects(api.getToken(),{code:'team-bulls/app-check-unavailable'});
const offline=setup();offline.ctx.navigator.onLine=false;
await assert.rejects(offline.ctx.TeamBullsAppCheck.getToken(),{code:'team-bulls/app-check-unavailable'});
assert.equal(offline.calls.length,0);
offline.ctx.navigator.onLine=true;offline.service.answer=valid;
assert.deepEqual(await offline.ctx.TeamBullsAppCheck.getToken(),valid());
const retry=setup();retry.ctx.loadSdkOnce=async()=>false;
assert.equal(await retry.ctx.initOptionalAppCheck(),false);
retry.ctx.loadSdkOnce=async()=>true;retry.service.answer=valid;
assert.deepEqual(await retry.ctx.TeamBullsAppCheck.getToken(),valid());
const diagnostics=vm.createContext({document:{addEventListener(){},querySelector(){},getElementById(){}},addEventListener(){},
  navigator:{clipboard:{async writeText(value){diagnostics.copied=value;}}}});
diagnostics.window=diagnostics;
for(const script of ['workflow-model','workflow-sync'])vm.runInContext(readFileSync('modules/'+script+'-v10_10_71.js','utf8'),diagnostics);
for(const [code,category] of [['team-bulls/app-check-denied','app-check-denied'],['team-bulls/app-check-unavailable','app-check-unavailable'],
  ['permission-denied','permission'],['unavailable','network']]){
  const sync=diagnostics.TeamBullsWorkflowSync;
  sync.recordError({code,message:'private-synthetic'},'report-confirmation',false,'submitWeeklyCheckin');
  await sync.copyDiagnostic();
  assert(diagnostics.copied.includes('Categoria: '+category+'\n'));
  assert(!diagnostics.copied.includes('private-synthetic'));
}
console.log('App Check OK · ativação única, validação sob demanda, recusa, indisponibilidade e recuperação.');
